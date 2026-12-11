'use strict'
const { ABANDON } = require('./_helpers')
const { test, beforeEach } = require('node:test')
const assert = require('node:assert/strict')
const pending = require('../wallet-pending.cjs')
const chain = require('../wallet-chain.cjs')
const sweep = require('../wallet-sweep.cjs')
const derive = require('../wallet-derive.cjs')
const cfg = require('../wallet-config.cjs')

const T1 = 'a'.repeat(64)
const T2 = 'b'.repeat(64)
const NEW = 'c'.repeat(64)
const ADDR = '1LqBGSKuX5yYUonjxT5qGfpUsXKYYWeabA'

beforeEach(function () { pending.clearPending() })

test('UTXOs mit isSpentInMempoolTx zählen nicht', () => {
  const r = pending.applyPendingToUtxos(ADDR, 'main', [
    { tx_hash: T1, tx_pos: 0, value: 1000 },
    { tx_hash: T2, tx_pos: 1, value: 5000, isSpentInMempoolTx: true }
  ])
  assert.deepEqual(r.map(function (u) { return u.value }), [1000])
})

test('Saldo-nach-Senden-Fehler: lokal ausgegebene UTXOs fehlen sofort, eigenes Wechselgeld zählt sofort', () => {
  pending.recordPendingTx({ txid: NEW, rawHex: '00', network: 'main', address: ADDR, spent: [T1 + ':0'], change: { tx_pos: 1, value: 700 } })
  // Server kennt die neue TX noch nicht und listet die alte Münze als frei
  const r = pending.applyPendingToUtxos(ADDR, 'main', [{ tx_hash: T1, tx_pos: 0, value: 1000 }, { tx_hash: T2, tx_pos: 0, value: 300 }])
  const sum = r.reduce(function (s, u) { return s + u.value }, 0)
  assert.equal(sum, 300 + 700)
  assert.ok(r.some(function (u) { return u.tx_hash === NEW && u.status === 'pending-local' }))
  assert.equal(pending.hasPending(ADDR, 'main'), true)
})

test('Server hat aufgeholt → lokaler Eintrag wird vergessen, nichts doppelt', () => {
  pending.recordPendingTx({ txid: NEW, rawHex: '00', network: 'main', address: ADDR, spent: [T1 + ':0'], change: { tx_pos: 1, value: 700 } })
  const r = pending.applyPendingToUtxos(ADDR, 'main', [{ tx_hash: NEW, tx_pos: 1, value: 700 }])
  assert.equal(r.length, 1)
  assert.equal(pending.hasPending(ADDR, 'main'), false)
})

test('Lokale Einträge verfallen nach PENDING_SPENT_TTL_MS', () => {
  pending.recordPendingTx({ txid: NEW, network: 'main', address: ADDR, spent: [T1 + ':0'], createdAt: 0 })
  assert.equal(pending.hasPending(ADDR, 'main', cfg.PENDING_SPENT_TTL_MS + 1), false)
})

test('Testnet und Mainnet werden getrennt', () => {
  pending.recordPendingTx({ txid: NEW, network: 'test', address: ADDR, spent: [T1 + ':0'] })
  const r = pending.applyPendingToUtxos(ADDR, 'main', [{ tx_hash: T1, tx_pos: 0, value: 1000 }])
  assert.equal(r.length, 1)
})

test('UTXO-Antwort wird streng geprüft (kaputte Daten → Fehler statt 0)', () => {
  assert.throws(() => chain.parseUnspentResponse({ error: 'rate limit' }), /rate limit/)
  assert.throws(() => chain.parseUnspentResponse('<html>'), /Unerwartete/)
  assert.throws(() => chain.parseUnspentResponse({ result: [{ tx_hash: 'xyz', tx_pos: 0, value: 1 }] }), /Ungültiger UTXO/)
  assert.throws(() => chain.parseUnspentResponse({ result: [{ tx_hash: T1, tx_pos: 0, value: -5 }] }), /Ungültiger UTXO/)
  const ok = chain.parseUnspentResponse({ result: [{ tx_hash: T1.toUpperCase(), tx_pos: 2, value: 10, isSpentInMempoolTx: true }], nextPageToken: 'p2' })
  assert.equal(ok.utxos[0].tx_hash, T1)
  assert.equal(ok.utxos[0].isSpentInMempoolTx, true)
  assert.equal(ok.next, 'p2')
})

/* ---- fundsForSession mit nachgebauten Server-Antworten (kein Netzwerk) ---- */
function mockChain (opts) {
  const orig = { addressesUsed: chain.addressesUsed, balances: chain.balances, utxosRaw: chain.utxosRaw }
  chain.addressesUsed = async function (addrs) {
    const m = new Map(); addrs.forEach(function (a) { m.set(a, opts.used.has(a) ? 1 : 0) }); return m // r22: wie der echte Dienst – jede Adresse kommt zurück
  }
  chain.balances = async function (addrs) {
    if (opts.balanceError) throw new Error(opts.balanceError)
    const m = new Map(); addrs.forEach(function (a) { m.set(a, (opts.utxos[a] || []).reduce(function (s, u) { return s + u.value }, 0)) }); return m
  }
  chain.utxosRaw = async function (a) { return opts.utxos[a] || [] }
  return function restore () { Object.assign(chain, orig) }
}

function session () {
  const d = derive.deriveBip32(ABANDON, '', "m/44'/0'/0'/0/0", 'main')
  return { id: 'w_test_' + Math.random().toString(36).slice(2), address: d.address, priv: d.priv, network: 'main', mnemonic: ABANDON, passphrase: '', derivationMode: 'bip44', derivationPath: "m/44'/0'/0'/0/0", hd: null }
}

test('Saldo zählt alle benutzten HD-Adressen (Gap-Suche) + Kallubi-Adresse', async () => {
  const a0 = derive.deriveBip32(ABANDON, '', "m/44'/0'/0'/0/0", 'main').address
  const a5 = derive.deriveBip32(ABANDON, '', "m/44'/0'/0'/0/5", 'main').address
  const c1 = derive.deriveBip32(ABANDON, '', "m/44'/0'/0'/1/1", 'main').address
  const k = derive.deriveKallubi(ABANDON, '', 'main').address
  const restore = mockChain({
    used: new Set([a0, a5, c1, k]),
    utxos: { [a5]: [{ tx_hash: T1, tx_pos: 0, value: 1000 }], [c1]: [{ tx_hash: T2, tx_pos: 3, value: 250 }], [k]: [{ tx_hash: T2, tx_pos: 0, value: 50 }] }
  })
  try {
    const f = await sweep.fundsForSession(session())
    assert.equal(f.complete, true)
    assert.equal(f.sats, 1300)
    assert.equal(sweep.publicFunds(f).rows.length, 3)
    assert.ok(!JSON.stringify(sweep.publicFunds(f)).match(/priv|wif/i), 'keine Schlüssel in der UI-Antwort')
  } finally { restore() }
})

test('Fehler beim Laden → complete:false und sats:null (nie 0)', async () => {
  const restore = mockChain({ used: new Set(), utxos: {}, balanceError: 'HTTP 429' })
  try {
    const f = await sweep.fundsForSession(session())
    assert.equal(f.complete, false)
    assert.equal(f.sats, null)
    assert.equal(sweep.publicFunds(f).sats, null)
    assert.match(f.errors.join(' '), /429/)
  } finally { restore() }
})

test('Saldo-nach-Senden-Fehler Ende-zu-Ende: nach dem Senden sofort richtiger Saldo', async () => {
  const s = session()
  const restore = mockChain({ used: new Set([s.address]), utxos: { [s.address]: [{ tx_hash: T1, tx_pos: 0, value: 10000 }] } })
  try {
    // App hat 6000 gesendet: Eingang T1:0 verbraucht, Wechselgeld 3950 an sich selbst (Gebühr 50)
    pending.recordPendingTx({ txid: NEW, rawHex: '00', network: 'main', address: s.address, spent: [T1 + ':0'], change: { tx_pos: 1, value: 3950 } })
    const f = await sweep.fundsForSession(s)
    assert.equal(f.complete, true)
    assert.equal(f.sats, 3950)
  } finally { restore() }
})
