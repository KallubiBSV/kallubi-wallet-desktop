'use strict'
/**
 * r13: HD-Zeilen mit Guthaben und Schlüssel müssen ALLE belegbar zum Seed gehören (Folgefund zur Meldung von sirdeggen, SEC-04).
 * Vorher: nur die ersten 5, nur bei einem m/-Pfad. Jetzt: jeder Pfad muss ableitbar sein ('kallubi' oder m/…) und genau diese Adresse ergeben.
 */
const { test } = require('node:test')
const assert = require('node:assert/strict')
const crypto = require('crypto')
const bip39 = require('bip39')
require('./_helpers')
const { PrivateKey } = require('@bsv/sdk')
const store = require('../wallet-store.cjs')
const derive = require('../wallet-derive.cjs')

const PW = 'correct horse battery staple'
const M = (n) => bip39.entropyToMnemonic(crypto.createHash('sha256').update('r13hd-' + n).digest().subarray(0, 16))
const NET = 'test'
const row = (mn, p, total) => {
  const d = p === 'kallubi' ? derive.deriveKallubi(mn, '', NET) : derive.deriveBip32(mn, '', p, NET)
  return { address: d.address, path: p, total: total, wif: d.priv.toWif() }
}
const evil = PrivateKey.fromHex(crypto.createHash('sha256').update('r13hd-evil').digest('hex'))
const evilRow = (p) => ({ address: String(evil.toPublicKey().toAddress('testnet')), path: p, total: 99, wif: evil.toWif() })

test('echte Zeilen (m/-Pfade und kallubi) werden akzeptiert, Entsperren nimmt die erste mit Guthaben', () => {
  const mn = M('ok')
  const w = store.saveNewWallet('ok', PW, mn, '', NET)
  store.attachRockHd(w.id, PW, NET, [row(mn, "m/0'/0/3", 5), row(mn, 'kallubi', 7), row(mn, "m/44'/236'/0'/0/1", 0)])
  const s = store.unlockWallet(w.id, PW, NET)
  assert.equal(s.address, row(mn, "m/0'/0/3", 5).address)
  assert.equal(s.hdAddresses.length, 2)
})

test('Zeile mit Guthaben und nicht ableitbarem Pfadtext wird abgelehnt (früher: ungeprüft)', () => {
  for (const p of ['kallubi-x', 'weird', '', "m/0'/x", 'm/../../1', "m/44'/0'/0'/0/0 "]) {
    const mn = M('p' + p)
    const w = store.saveNewWallet('p', PW, mn, '', NET)
    store.attachRockHd(w.id, PW, NET, [evilRow(p)])
    assert.throws(() => store.unlockWallet(w.id, PW, NET), /RECORD_MISMATCH/, 'Pfad "' + p + '"')
    assert.throws(() => store.verifyPassword(w.id, PW, NET), /RECORD_MISMATCH/)
  }
})

test('auch die 6. und spätere Zeile mit Guthaben wird geprüft (früher nur die ersten 5)', () => {
  const mn = M('six')
  const w = store.saveNewWallet('six', PW, mn, '', NET)
  const rows = []
  for (let i = 0; i < 5; i++) rows.push(row(mn, "m/0'/0/" + i, 1))
  rows.push(evilRow("m/0'/0/9"))
  store.attachRockHd(w.id, PW, NET, rows)
  assert.throws(() => store.unlockWallet(w.id, PW, NET), /RECORD_MISMATCH/)
})

test('Zeile mit passendem Pfadtext, aber fremder Adresse/Schlüssel wird abgelehnt', () => {
  const mn = M('mismatch')
  const w = store.saveNewWallet('mm', PW, mn, '', NET)
  store.attachRockHd(w.id, PW, NET, [evilRow("m/0'/0/0")])
  assert.throws(() => store.unlockWallet(w.id, PW, NET), /RECORD_MISMATCH/)
  const w2 = store.saveNewWallet('mm2', PW, M('mismatch2'), '', NET)
  store.attachRockHd(w2.id, PW, NET, [evilRow('kallubi')])
  assert.throws(() => store.unlockWallet(w2.id, PW, NET), /RECORD_MISMATCH/)
})

test('Schlüssel-Wallet (ohne Seed): HD-Zeilen mit Guthaben dürfen nur denselben Schlüssel tragen', () => {
  const k = PrivateKey.fromHex(crypto.createHash('sha256').update('r13hd-wifwallet').digest('hex'))
  const w = store.importFromWif('wifw', PW, k.toHex(), NET)
  const own = { address: w.address, path: 'wif', total: 5, wif: k.toWif() }
  store.attachRockHd(w.id, PW, NET, [own])
  assert.equal(store.unlockWallet(w.id, PW, NET).address, w.address)
  store.attachRockHd(w.id, PW, NET, [evilRow('m/0')])
  assert.throws(() => store.unlockWallet(w.id, PW, NET), /RECORD_MISMATCH/)
})
