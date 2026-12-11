'use strict'
require('./_helpers')
const { test, beforeEach } = require('node:test')
const assert = require('node:assert/strict')
const { PrivateKey, Transaction, P2PKH } = require('@bsv/sdk')
const chain = require('../wallet-chain.cjs')
const core = require('../wallet-core.cjs')
const node = require('../wallet-node.cjs')
const pending = require('../wallet-pending.cjs')

const TO = '1LqBGSKuX5yYUonjxT5qGfpUsXKYYWeabA'

function fundedSource (values) {
  const k = PrivateKey.fromRandom()
  const addr = k.toAddress('mainnet')
  const src = new Transaction()
  values.forEach(function (v) { src.addOutput({ satoshis: v, lockingScript: new P2PKH().lock(addr) }) })
  const hex = src.toHex(); const txid = src.id('hex')
  chain.rawTx = async function (id) { if (id !== txid) throw new Error('unbekannt'); return hex }
  return { k, addr, txid, sources: [{ address: addr, priv: k, utxos: values.map(function (v, i) { return { tx_hash: txid, tx_pos: i, value: v } }) }] }
}

beforeEach(function () { pending.clearPending(); node._resetCache() })

test('Adressprüfung: Prüfsumme und Netz', () => {
  assert.equal(core.isValidAddress(TO, 'main'), true)
  assert.equal(core.isValidAddress(TO, 'test'), false)
  assert.equal(core.isValidAddress('n1M8ZVQtL7QoFvGMg24D6b2ojWvFXCGpoS', 'test'), true)
  assert.equal(core.isValidAddress('1LqBGSKuX5yYUonjxT5qGfpUsXKYYWeabB', 'main'), false)
  assert.throws(() => core.normRecipients({ recipients: [{ address: TO, satoshis: 1.5 }] }, 'main'), /Betrag/)
  assert.throws(() => core.normRecipients({ recipients: [{ address: TO, satoshis: 54 }] }, 'main'), /zu klein/)
})

test('prepareSend: Summen stimmen, nichts wird gesendet', async () => {
  const s = fundedSource([100000, 3000])
  chain.fetchWithTimeout = async function () { throw new Error('darf nicht senden') }
  const p = await core.prepareSend({ network: 'main', recipients: [{ address: TO, satoshis: 50000 }], feeRate: 150, sources: s.sources })
  const sm = p.summary
  assert.equal(sm.amount, 50000)
  assert.equal(sm.total, sm.amount + sm.fee)
  assert.ok(sm.fee >= 50 && sm.fee <= 10000)
  assert.equal(sm.change, 100000 - 50000 - sm.fee)
  // signierte TX passt zur Zusammenfassung
  const tx = Transaction.fromHex(p.raw)
  assert.equal(tx.id('hex'), sm.txid)
  assert.equal(tx.outputs[0].satoshis, 50000)
  assert.equal(tx.outputs[1].satoshis, sm.change)
  assert.equal(tx.toBinary().length, sm.size)
  assert.ok(sm.fee >= Math.ceil(sm.size * 150 / 1000))
})

test('Senden geht nur über WoC, solange der eigene Node nicht synchron ist', async () => {
  const s = fundedSource([20000])
  const p = await core.prepareSend({ network: 'main', recipients: [{ address: TO, satoshis: 10000 }], sources: s.sources })
  const calls = []
  chain.getJson = async function (url) { calls.push(url); return { synced: false, blocks: 707637, headers: 973164, chain: 'main' } }
  chain.fetchWithTimeout = async function (url) {
    calls.push(url)
    return { ok: true, status: 200, text: async function () { return '"' + p.txid + '"' } }
  }
  const r = await core.broadcastPrepared(p)
  assert.equal(r.via, 'woc')
  assert.ok(calls[0].endsWith('/status'))
  assert.ok(calls[1].indexOf('api.whatsonchain.com') >= 0)
  // danach: Münze lokal als verbraucht gemerkt, Wechselgeld bekannt
  const left = pending.applyPendingToUtxos(s.addr, 'main', [{ tx_hash: s.txid, tx_pos: 0, value: 20000 }])
  assert.equal(left.length, 1)
  assert.equal(left[0].tx_hash, p.txid)
})

test('Node synchron → eigener Node, fremde txid → Fehler', async () => {
  const s = fundedSource([20000])
  const p = await core.prepareSend({ network: 'main', recipients: [{ address: TO, satoshis: 10000 }], sources: s.sources })
  chain.getJson = async function () { return { synced: true, blocks: 900000, headers: 900000, chain: 'main' } }
  const calls = []
  chain.fetchWithTimeout = async function (url) {
    calls.push(url)
    return { ok: true, status: 200, text: async function () { return JSON.stringify({ txid: p.txid }) } }
  }
  const r = await core.broadcastPrepared(p)
  assert.equal(r.via, 'kallubi-node')
  assert.ok(calls[0].indexOf('kallubi-bsv-explorer.de') >= 0)

  node._resetCache(); pending.clearPending()
  const p2 = await core.prepareSend({ network: 'main', recipients: [{ address: TO, satoshis: 9000 }], sources: s.sources })
  chain.fetchWithTimeout = async function () { return { ok: true, status: 200, text: async function () { return '"' + 'f'.repeat(64) + '"' } } }
  await assert.rejects(core.broadcastPrepared(p2), /fremde txid/)
})

test('isSynced: nur Mainnet, synced:true, blocks ≈ headers', () => {
  assert.equal(node.isSynced({ synced: true, chain: 'main', blocks: 10, headers: 10 }, 'main'), true)
  assert.equal(node.isSynced({ synced: true, chain: 'main', blocks: 10, headers: 10 }, 'test'), false)
  assert.equal(node.isSynced({ synced: false, chain: 'main', blocks: 10, headers: 10 }, 'main'), false)
  assert.equal(node.isSynced({ synced: true, chain: 'main', blocks: 5, headers: 10 }, 'main'), false)
  assert.equal(node.isSynced({ synced: 'true', chain: 'main', blocks: 10, headers: 10 }, 'main'), false)
})

test('Zu wenig Guthaben inkl. Gebühr → Fehler', async () => {
  const s = fundedSource([10000])
  await assert.rejects(core.prepareSend({ network: 'main', recipients: [{ address: TO, satoshis: 9990 }], sources: s.sources }), /reicht nicht/)
})

test('r2: prepareSend mit feeRate "auto" (Standard) nutzt den Auto-Satz, nie unter Minimum', async () => {
  const cfg = require('../wallet-config.cjs')
  const s = fundedSource([200000, 150000, 120000, 90000, 80000])
  chain.fetchWithTimeout = async function () { throw new Error('darf nicht senden') }
  // viele Eingänge → große TX, damit der Satz (nicht nur die 50-sats-Mindestgebühr) greift
  const p = await core.prepareSend({ network: 'main', recipients: [{ address: TO, satoshis: 600000 }], feeRate: 'auto', sources: s.sources })
  const sm = p.summary
  assert.equal(cfg.FEE_RATES.auto, 110)
  assert.ok(sm.feeRate >= cfg.FEE_RATES.auto) // tatsächlicher Satz = Gebühr / Größe
  assert.ok(sm.fee >= Math.ceil(sm.size * cfg.MIN_FEE_RATE / 1000), 'unter Netz-Minimum')
  assert.ok(sm.fee >= Math.ceil(sm.size * cfg.FEE_RATES.auto / 1000))
  // ohne Angabe = Standard = Auto
  const p2 = await core.prepareSend({ network: 'main', recipients: [{ address: TO, satoshis: 600000 }], sources: s.sources })
  assert.equal(p2.summary.fee, sm.fee)
})
