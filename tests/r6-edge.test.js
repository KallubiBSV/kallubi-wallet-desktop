'use strict'
// r6 (Festung, Fehlersuche): Randfälle beim Senden – Staub, Null, Gebühr zu niedrig, Netz weg, fremde Münzen, sehr viele Münzen
require('./_helpers')
const { test, beforeEach } = require('node:test')
const assert = require('node:assert/strict')
const { PrivateKey, Transaction, P2PKH } = require('@bsv/sdk')
const chain = require('../wallet-chain.cjs')
const core = require('../wallet-core.cjs')
const node = require('../wallet-node.cjs')
const pending = require('../wallet-pending.cjs')
const cfg = require('../wallet-config.cjs')

const TO = '1LqBGSKuX5yYUonjxT5qGfpUsXKYYWeabA'
const rawStore = {}
function funded (values, key) {
  const k = key || PrivateKey.fromRandom()
  const addr = k.toAddress('mainnet')
  const src = new Transaction()
  values.forEach(function (v) { src.addOutput({ satoshis: v, lockingScript: new P2PKH().lock(addr) }) })
  const txid = src.id('hex')
  rawStore[txid] = src.toHex()
  chain.rawTx = async function (id) { if (!rawStore[id]) throw new Error('unbekannt'); return rawStore[id] }
  return { k, addr, txid, sources: [{ address: addr, priv: k, utxos: values.map(function (v, i) { return { tx_hash: txid, tx_pos: i, value: v } }) }] }
}
const prep = (s, amount, rate) => core.prepareSend({ network: 'main', recipients: [{ address: TO, satoshis: amount }], feeRate: rate, sources: s.sources, fromAddr: s.addr, priv: s.k })
beforeEach(function () { pending.clearPending(); node._resetCache() })

test('Betrag: 0, negativ, Text, Bruchteil, unter Staubgrenze abgelehnt; 55/300/500 gehen; riesig abgelehnt', async () => {
  const s = funded([1000000])
  for (const bad of [0, -1, NaN, 'abc', 1.5, 54, 1, Infinity, 1e21, null, undefined]) {
    await assert.rejects(() => prep(s, bad), /Ungültiger Betrag|zu klein|Send: no|Ungültig/, String(bad))
  }
  for (const amt of [55, 300, 500, 546]) {
    const ok = await prep(s, amt)
    assert.equal(ok.summary.amount, amt)
  }
  await assert.rejects(() => prep(s, 2e15), /reicht nicht|INSUFF|Guthaben/)
})

test('Adresse: falsches Netz, Leerzeichen, unsichtbare Zeichen, fast-richtig, leer', async () => {
  const s = funded([1000000])
  const r = (a) => core.prepareSend({ network: 'main', recipients: [{ address: a, satoshis: 10000 }], sources: s.sources, fromAddr: s.addr, priv: s.k })
  for (const bad of ['n1M8ZVQtL7QoFvGMg24D6b2ojWvFXCGpoS', TO.slice(0, -1) + 'x', '\u200b' + TO, TO + '\u200b', '', ' ', TO.toLowerCase(), 'bitcoincash:qq…']) await assert.rejects(() => r(bad), /Ungültige Empfänger-Adresse|no recipients|ADDR_MISSING|ADDR_FOREIGN/, bad) // RC2 (N2/N3): klare Codes
  const ok = await r('  ' + TO + '\n')
  assert.equal(ok.summary.recipients[0].address, TO, 'Leerraum wird entfernt')
})

test('Gebührensatz: 0, negativ, Text, NaN, zu niedrig, zu hoch → Fehler; Namen gehen', async () => {
  const s = funded([1000000])
  for (const bad of [0, -5, 'abc', NaN, 99, 5001, Infinity, {}, []]) await assert.rejects(() => prep(s, 10000, bad), /Gebührensatz/, JSON.stringify(bad))
  for (const good of ['auto', 'low', 'normal', 'high', 100, 5000, '250']) { const p = await prep(s, 10000, good); assert.ok(p.summary.fee >= Math.ceil(p.summary.size * 100 / 1000)) }
})

test('Gebühr: nie unter dem echten Mindestsatz der fertigen TX (alle Beträge rund um „alles senden“)', async () => {
  const s = funded([20000])
  let okN = 0, errN = 0
  for (let amount = 20000 - 120; amount <= 20000 - 20; amount++) {
    try {
      const p = await prep(s, amount, 'low')
      const need = Math.ceil(p.summary.size * 100 / 1000)
      assert.ok(p.summary.fee >= need, 'Gebühr ' + p.summary.fee + ' < nötig ' + need + ' bei ' + amount)
      assert.equal(Transaction.fromHex(p.raw).outputs.reduce((a, o) => a + Number(o.satoshis), 0) + p.summary.fee, 20000)
      okN++
    } catch (e) { assert.match(e.message, /reicht nicht|Gebühr/); errN++ }
  }
  assert.ok(okN > 0 && errN > 0, okN + '/' + errN)
})

test('Staub-Münzen: Wert 0, negativ, Text; doppelt gelistete Münze zählt einmal', async () => {
  const s = funded([100000, 5000])
  const ids = s.sources[0].utxos
  const dup = { address: s.addr, priv: s.k, utxos: [ids[0], ids[0], { tx_hash: s.txid, tx_pos: 9, value: 0 }, { tx_hash: s.txid, tx_pos: 8, value: -50 }, ids[1]] }
  const p = await core.prepareSend({ network: 'main', recipients: [{ address: TO, satoshis: 103000 }], sources: [dup], fromAddr: s.addr, priv: s.k })
  assert.equal(p.summary.inputs, 2, 'beide echten Münzen, keine doppelte, keine mit Wert ≤ 0')
  await assert.rejects(() => core.prepareSend({ network: 'main', recipients: [{ address: TO, satoshis: 105000 }], sources: [dup], fromAddr: s.addr, priv: s.k }), /reicht nicht/)
})

test('Nur Mini-Guthaben (80 sats): klarer Fehler statt kaputter TX', async () => {
  const s = funded([80])
  await assert.rejects(() => prep(s, 55), /reicht nicht/)
  assert.equal(core.maxSendable([80], 'auto', 0).sats, 0)
})

test('Fremde / gefälschte Quell-TX wird abgelehnt (falscher Betrag, falsche Adresse, falsche txid)', async () => {
  const s = funded([100000])
  const lie = { address: s.addr, priv: s.k, utxos: [{ tx_hash: s.txid, tx_pos: 0, value: 999999 }] }
  await assert.rejects(() => core.prepareSend({ network: 'main', recipients: [{ address: TO, satoshis: 10000 }], sources: [lie], fromAddr: s.addr, priv: s.k }), /Betrag passt nicht/)
  const other = PrivateKey.fromRandom()
  const wrongKey = { address: other.toAddress('mainnet'), priv: other, utxos: s.sources[0].utxos }
  await assert.rejects(() => core.prepareSend({ network: 'main', recipients: [{ address: TO, satoshis: 10000 }], sources: [wrongKey], fromAddr: wrongKey.address, priv: other }), /nicht zur eigenen Adresse/)
  chain.rawTx = async () => rawStore[s.txid].replace(/^0100000001/, '0100000001') + '' // gleiche TX unter anderer txid
  await assert.rejects(() => core.prepareSend({ network: 'main', recipients: [{ address: TO, satoshis: 10000 }], sources: [{ address: s.addr, priv: s.k, utxos: [{ tx_hash: 'ab'.repeat(32), tx_pos: 0, value: 100000 }] }], fromAddr: s.addr, priv: s.k }), /passt nicht zur txid/)
})

test('Netz weg beim Bauen: Fehler, es wird nichts signiert oder gesendet', async () => {
  const s = funded([100000])
  chain.rawTx = async () => { throw new Error('Netzwerk nicht erreichbar') }
  let sent = 0
  chain.fetchWithTimeout = async () => { sent++; throw new Error('nope') }
  await assert.rejects(() => prep(s, 10000), /Netzwerk/)
  assert.equal(sent, 0)
})

test('Senden: Node-Fehler → WoC; WoC weg → Fehler (kein Erfolg vorgetäuscht, lokal nichts als „ausgegeben“ gemerkt)', async () => {
  const s = funded([100000])
  const p = await prep(s, 10000)
  chain.getJson = async () => { throw new Error('Node weg') }
  chain.fetchWithTimeout = async () => { throw new Error('timeout') }
  await assert.rejects(() => core.broadcastPrepared(p, { waitMs: 0 }), /^Error: BROADCAST_UNCLEAR [0-9a-f]{64}$/) // Runde 2: Netz weg = unklar, mit txid
  assert.equal(pending.applyPendingToUtxos(s.addr, 'main', s.sources[0].utxos).length, 1, 'Münze noch frei')
  chain.fetchWithTimeout = async () => ({ ok: false, status: 400, text: async () => '64: dust' })
  await assert.rejects(() => core.broadcastPrepared(p), /^Error: Broadcast fehlgeschlagen/)
  chain.fetchWithTimeout = async () => ({ ok: false, status: 400, text: async () => '257: txn-already-known' })
  const r = await core.broadcastPrepared(p)
  assert.equal(r.txid, p.txid, '„schon bekannt“ gilt als Erfolg')
  assert.ok(pending.applyPendingToUtxos(s.addr, 'main', s.sources[0].utxos).every((u) => u.tx_hash !== s.txid || u.tx_pos !== 0), 'Münze lokal als ausgegeben gemerkt')
})

test('Server antwortet mit fremder txid → Fehler, lokal nichts gemerkt', async () => {
  const s = funded([100000])
  const p = await prep(s, 10000)
  chain.getJson = async () => ({ synced: false })
  chain.fetchWithTimeout = async () => ({ ok: true, status: 200, text: async () => '"' + 'cd'.repeat(32) + '"' })
  await assert.rejects(() => core.broadcastPrepared(p), /fremde txid/)
  assert.equal(pending.applyPendingToUtxos(s.addr, 'main', s.sources[0].utxos).length, 1)
})

test('Sehr viele Münzen: „Alles senden“ bleibt unter der Gebühren-Obergrenze und lässt sich signieren', async () => {
  const vals = Array(1500).fill(1000)
  const m = core.maxSendable(vals, 'auto', 0)
  assert.ok(m.sats > 0, 'Teilmenge statt Fehler')
  assert.ok(m.fee <= cfg.MAX_FEE_SATS, 'Gebühr ' + m.fee)
  assert.ok(m.inputs < 1500 && m.partial === true)
  // wirklich signierbar mit genau diesen Münzen
  const s = funded(vals)
  const p = await core.prepareSend({ network: 'main', recipients: [{ address: TO, satoshis: m.sats }], sources: s.sources, fromAddr: s.addr, priv: s.k })
  assert.equal(p.summary.change, 0)
  assert.equal(p.summary.inputs, m.inputs)
  assert.ok(p.summary.fee <= cfg.MAX_FEE_SATS)
  // Münzen unter ihrer eigenen Gebühr werden nicht mitgenommen
  const d = core.maxSendable([100000, 10, 12], 'auto', 0)
  assert.equal(d.inputs, 1); assert.equal(d.partial, true)
})

test('maxSendable: Rundungen – nie mehr als Summe − Gebühr, nie unter Staub, ungültige Werte werden ignoriert', () => {
  const m = core.maxSendable([1000, 'x', -5, 0, NaN, null, 2000.5, 4000], 'auto', 0)
  assert.equal(m.inputs, 2)
  assert.ok(m.sats <= 5000 - 50 && m.sats >= 5000 - 200)
  assert.equal(core.maxSendable(null, 'auto').sats, 0)
  assert.equal(core.maxSendable([100], 'auto').sats, 0, 'Rest unter Staub (100 − Gebühr 50 < 55)')
  assert.ok(core.maxSendable([500], 'auto').sats >= 300, '500-sats-Münze ist sendbar (nicht mehr BTC-Staub 546)')
})
