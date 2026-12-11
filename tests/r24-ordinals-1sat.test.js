'use strict'
/**
 * r24 (Kallubi 12:32 „sicher und gleich“ + Prüfung 13:50): 1-sat-Münzen (mögliche Ordinals, auch ohne sichtbare Inscription) werden
 * NIE ausgegeben – weder bei „Alles senden“ noch beim normalen Senden noch für die Gebühr. Fehlt dann Geld: klare Meldung.
 * Nur Wegwerf-Seeds, kein Netz, nichts wird gesendet.
 */
require('./_helpers')
const { test } = require('node:test')
const assert = require('node:assert/strict')
const crypto = require('crypto')
const bip39 = require('bip39')
const fee = require('../wallet-fee.cjs')
const core = require('../wallet-core.cjs')
const chain = require('../wallet-chain.cjs')
const derive = require('../wallet-derive.cjs')
const { Transaction, P2PKH, LockingScript, Utils } = require('@bsv/sdk')

test('r24 planCoins: 1-sat-Münzen nie für Betrag oder Gebühr; nur mit ihnen reichte es → INSUFFICIENT_SPENDABLE', () => {
  // vorher (1.0.4): 951 sats aus [1000, 1, 1] nahm eine 1-sat-Münze für die Gebühr
  assert.throws(() => fee.planCoins([1000, 1, 1], 951, 1, 'auto'), (e) => e.code === 'INSUFFICIENT_SPENDABLE' && /Ordinals/.test(e.message))
  assert.deepEqual(fee.planCoins([1000, 1, 1], 950, 1, 'auto'), { count: 1, sum: 1000, fee: 50, change: 0 })
  assert.throws(() => fee.planCoins([3000, 2000, 1, 1], 4951, 1, 'auto'), (e) => e.code === 'INSUFFICIENT_SPENDABLE')
  assert.throws(() => fee.planCoins([1, 1, 1, 1], 1, 1, 'auto'), (e) => e.code === 'INSUFFICIENT_SPENDABLE')
  assert.throws(() => fee.planCoins([1000, 900], 5000, 1, 'auto'), (e) => e.code === 'INSUFFICIENT') // ohne 1-sat: alte Meldung
  for (let c = 0; c < 3000; c++) {
    const vals = Array.from({ length: 1 + crypto.randomInt(30) }, () => crypto.randomInt(4) === 0 ? 1 : 2 + crypto.randomInt(20000)).sort((a, b) => b - a)
    const amt = 55 + crypto.randomInt(vals.reduce((a, b) => a + b, 0) + 100)
    try {
      const p = fee.planCoins(vals, amt, 1, 'auto')
      const used = vals.filter(fee.isSpendableValue).slice(0, p.count)
      assert.ok(used.every((v) => v > 1), 'nie eine 1-sat-Münze')
      assert.equal(used.reduce((a, b) => a + b, 0), p.sum)
    } catch (e) { assert.ok(/INSUFFICIENT/.test(e.code), String(e)) }
  }
})

test('r24 prepareSend: normales Senden nimmt keine 1-sat-Münze, klare Meldung wenn es nur mit ihr reichen würde', async () => {
  const m = bip39.generateMnemonic(128)
  const k = derive.deriveBip32(m, '', "m/44'/0'/0'/0/0", 'main')
  const t = new Transaction()
  t.addInput({ sourceTXID: Utils.toHex(Array.from(crypto.randomBytes(32))), sourceOutputIndex: 0, unlockingScript: LockingScript.fromHex('51'), sequence: 0xffffffff })
  ;[1000, 1, 1].forEach((v) => t.addOutput({ satoshis: v, lockingScript: new P2PKH().lock(k.address) }))
  const id = t.id('hex')
  const utxos = [1000, 1, 1].map((v, i) => ({ tx_hash: id, tx_pos: i, value: v, height: 1 }))
  const o = chain.rawTx; chain.rawTx = async () => t.toHex()
  const RCPT = '1BoatSLRHtKNngkdXEeobR76b53LETtpyT'
  const mk = (sats) => core.prepareSend({ priv: k.priv, fromAddr: k.address, network: 'main', recipients: [{ address: RCPT, satoshis: sats }], feeRate: 'auto', sources: [{ priv: k.priv, address: k.address, utxos: utxos.map((u) => Object.assign({}, u)) }] })
  try {
    await assert.rejects(mk(951), (e) => e.code === 'INSUFFICIENT_SPENDABLE')
    const p = await mk(900)
    const tx = Transaction.fromHex(p.raw)
    assert.equal(tx.inputs.length, 1)
    assert.equal(tx.inputs[0].sourceOutputIndex, 0, 'nur die 1000-sat-Münze')
    // nur 1-sat-Münzen
    const only = [{ tx_hash: id, tx_pos: 1, value: 1, height: 1 }, { tx_hash: id, tx_pos: 2, value: 1, height: 1 }]
    await assert.rejects(core.prepareSend({ priv: k.priv, fromAddr: k.address, network: 'main', recipients: [{ address: RCPT, satoshis: 60 }], feeRate: 'auto', sources: [{ priv: k.priv, address: k.address, utxos: only }] }), (e) => e.code === 'INSUFFICIENT_SPENDABLE')
    // Höchstbetrag lässt sie ebenfalls liegen
    assert.deepEqual(core.maxSendable([1000, 1, 1], 'auto', 0), { sats: 950, fee: 50, inputs: 1, partial: true })
  } finally { chain.rawTx = o }
  // Text DE/EN
  const txt = require('fs').readFileSync(require('path').join(__dirname, '..', 'i18n-errors.js'), 'utf8')
  assert.match(txt, /Not enough spendable funds – 1-sat coins \(ordinals\) are never spent/)
})
