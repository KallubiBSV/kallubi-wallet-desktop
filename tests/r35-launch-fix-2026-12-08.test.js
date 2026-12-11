'use strict'
// Launch-Fix 8.12.2026 – Befunde A (Parität), B, C (Regressionstests, Desktop)
require('./_helpers')
const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { PrivateKey, P2PKH, Transaction, UnlockingScript } = require('@bsv/sdk')
const core = require('../wallet-core.cjs')
const swap = require('../wallet-swap.cjs')
const read = (f) => fs.readFileSync(path.join(__dirname, '..', f), 'utf8')

async function fixture (sats) {
  const key = PrivateKey.fromRandom() // nur im Speicher
  const addr = key.toPublicKey().toAddress('mainnet')
  const src = new Transaction()
  src.addInput({ sourceTXID: '00'.repeat(32), sourceOutputIndex: 0, unlockingScript: new UnlockingScript(), sequence: 0xffffffff })
  src.addOutput({ satoshis: sats, lockingScript: new P2PKH().lock(addr) })
  const tx = new Transaction()
  tx.addInput({ sourceTransaction: src, sourceOutputIndex: 0, unlockingScriptTemplate: new P2PKH().unlock(key), sequence: 0xffffffff })
  tx.addOutput({ satoshis: sats - 100, lockingScript: new P2PKH().lock(addr) })
  await tx.sign()
  return { raw: tx.toHex(), lock: new P2PKH().lock(addr).toHex(), sats, srcId: src.id('hex') }
}

test('Befund A (Parität): Desktop lehnt angehängte/abgeschnittene Bytes bei der Prüfung der eigenen TX ab', async () => {
  const f = await fixture(10000)
  const expect = { inputs: [{ txid: f.srcId, vout: 0 }], outputs: [{ scriptHex: f.lock, sats: f.sats - 100 }] }
  core.verifyBuiltTx(f.raw, expect)
  assert.equal(core.verifySignedInputs(f.raw, [{ satoshis: f.sats, lockingScriptHex: f.lock }]), true)
  for (const h of [f.raw + '00', f.raw + 'ff', f.raw + 'deadbeef', f.raw.slice(0, -2), f.raw.slice(0, 20), f.raw + '0', f.raw + 'zz', '']) {
    assert.throws(() => core.verifyBuiltTx(h, expect), /unlesbar/)
    assert.throws(() => core.verifySignedInputs(h, [{ satoshis: f.sats, lockingScriptHex: f.lock }]), /Signaturprüfung fehlgeschlagen \(unlesbar\)/)
  }
})

test('Befund B: Swap-Prüfung wirft bei __proto__, constructor, toString … keinen TypeError, lehnt sauber ab', () => {
  const ids = ['__proto__', 'constructor', 'toString', 'hasOwnProperty', 'valueOf', 'prototype', '__defineGetter__', 'isPrototypeOf']
  for (const id of ids) {
    assert.equal(swap.COINS[id], undefined, id)
    assert.equal(swap.checkAddress('bc1qar0srrr7xfkvy5l643lydnw9re59gtzzwf5mdq', id), false, id)
    assert.equal(swap.checkAddress('1LqBGSKuX5yYUonjxT5qGfpUsXKYYWeabA', id), false, id)
    assert.throws(() => swap.checkAmount('1', id), (e) => e instanceof Error && !(e instanceof TypeError) && /Ungültiger Betrag/.test(e.message), id)
    for (const p of [{ from: id, to: 'bsv' }, { from: 'bsv', to: id }]) {
      assert.throws(() => swap.buildCreate(Object.assign({ amount: '1', address: 'x', refundAddress: 'x' }, p), '1LqBGSKuX5yYUonjxT5qGfpUsXKYYWeabA', 'main'), (e) => e instanceof Error && !(e instanceof TypeError), id)
    }
  }
  assert.ok(swap.checkAddress('bc1qar0srrr7xfkvy5l643lydnw9re59gtzzwf5mdq', 'btc'))
  assert.equal(swap.checkAmount('1,5', 'btc'), '1.5')
  assert.ok(Object.keys(swap.COINS).includes('bsv') && Object.keys(swap.COINS).includes('btc'))
})

test('Befund C: BSV-Betrag höchstens 21 Mio. (Tausch, Tresor, Senden) – Desktop = Android', () => {
  assert.equal(swap.bsvToSats('21000000'), 2100000000000000)
  assert.equal(swap.bsvToSats('1'), 100000000)
  for (const v of ['21000000.00000001', '21000001', '999999999', '999999999.99999999']) assert.throws(() => swap.bsvToSats(v), /Ungültiger Betrag/, v)
  assert.equal(swap.checkAmount('21000000', 'bsv'), '21000000')
  assert.throws(() => swap.checkAmount('21000000.00000001', 'bsv'), /Ungültiger Betrag/)
  assert.throws(() => swap.checkAmount('999999999', 'bsv'), /Ungültiger Betrag/)
  assert.equal(swap.checkAmount('999999999', 'btc'), '999999999')
  // Tresor-Eingabe (ui-r8.js, läuft im Fenster): gleiche Regel wie Tausch
  const m = /function bsvToSats \(s\) \{[\s\S]*?\n  \}/.exec(read('ui-r8.js'))
  assert.ok(m)
  const vaultSats = new Function(m[0] + '; return bsvToSats')()
  assert.equal(vaultSats('21000000'), 2100000000000000)
  assert.equal(vaultSats('0,5'), 50000000)
  for (const v of ['21000000.00000001', '21000001', '999999999', '0', '']) assert.equal(vaultSats(v), null, v)
  // Senden (ui-helpers) war schon gedeckelt: zur Sicherheit festhalten
  const KH = require('../ui-helpers.js')
  assert.deepEqual(KH.parseSendAmount('21000000', 'bsv'), { ok: true, sats: 2100000000000000 })
  assert.equal(KH.parseSendAmount('21000000,00000001', 'bsv').err, 'tooBig')
  assert.equal(KH.parseSendAmount('2100000000000001', 'sats').err, 'tooBig')
})
