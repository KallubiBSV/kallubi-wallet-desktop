'use strict'
const { ABANDON } = require('./_helpers')
const { test } = require('node:test')
const assert = require('node:assert/strict')
const bip39 = require('bip39')
const { HD, Mnemonic, Hash, PrivateKey } = require('@bsv/sdk')
const derive = require('../wallet-derive.cjs')
const store = require('../wallet-store.cjs')
const scan = require('../wallet-scan.cjs')

test('BIP44-Testvektor (abandon … about) m/44\'/0\'/0\'/0/0', () => {
  assert.equal(derive.deriveBip32(ABANDON, '', "m/44'/0'/0'/0/0", 'main').address, '1LqBGSKuX5yYUonjxT5qGfpUsXKYYWeabA')
  assert.equal(derive.deriveBip32(ABANDON, '', "m/44'/0'/0'/0/0", 'test').address, 'n1M8ZVQtL7QoFvGMg24D6b2ojWvFXCGpoS')
})

test('Kallubi-Modus (sha256 des BIP39-Seeds) bleibt unverändert', () => {
  assert.equal(derive.deriveKallubi(ABANDON, '', 'main').address, '189MEqJABnQTih5L5vdk2pKGmvALBdvgp6')
  assert.equal(derive.deriveBip32(ABANDON, '', 'kallubi', 'main').address, '189MEqJABnQTih5L5vdk2pKGmvALBdvgp6')
})

test('Seed-Wörter werden wie bei Android vereinheitlicht', () => {
  const messy = '  ABANDON abandon\tabandon abandon  abandon abandon abandon abandon abandon abandon abandon   About \n'
  assert.equal(derive.normalizeMnemonic(messy), ABANDON)
  assert.equal(derive.deriveBip32(messy, '', derive.DEFAULT_PATH, 'main').address, '1LqBGSKuX5yYUonjxT5qGfpUsXKYYWeabA')
  assert.equal(derive.deriveKallubi(messy, '', 'main').address, '189MEqJABnQTih5L5vdk2pKGmvALBdvgp6')
})

/**
 * Android benutzt @bsv/sdk (Mnemonic + HD), Desktop bip39 + @scure/bip32.
 * Hier wird die Android-Rechnung 1:1 nachgebaut und mit Desktop verglichen.
 */
function androidAddress (mnemonic, path, passphrase, net) {
  const m = Mnemonic.fromString(derive.normalizeMnemonic(mnemonic))
  const seed = m.toSeed(passphrase || '')
  let priv
  if (path === 'kallubi') priv = PrivateKey.fromHex(Buffer.from(Hash.sha256(seed)).toString('hex'))
  else priv = HD.fromSeed(seed).derive(path).privKey
  return priv.toPublicKey().toAddress(net === 'main' ? [0x00] : [0x6f])
}

test('Adressen identisch zu Android (BIP44, Wechselgeld, andere Vorlagen, Kallubi, Passphrase, Testnet)', () => {
  const seeds = [ABANDON, bip39.generateMnemonic(128), bip39.generateMnemonic(256)]
  const paths = ["m/44'/0'/0'/0/0", "m/44'/0'/0'/0/19", "m/44'/0'/0'/1/5", "m/0'/0/3", "m/44'/236'/0'/0/1", "m/44'/145'/0'/0/0", "m/44'/0/0/2", 'kallubi']
  for (const s of seeds) {
    for (const pp of ['', 'TREZOR']) {
      for (const p of paths) {
        for (const net of ['main', 'test']) {
          assert.equal(derive.deriveBip32(s, pp, p, net).address, androidAddress(s, p, pp, net), p + ' ' + pp + ' ' + net)
        }
      }
    }
  }
})

test('Neue Wallets: Standard ist BIP44 m/44\'/0\'/0\'/0/0', () => {
  const g = store.generateNewSeedWallet('', 'main')
  assert.equal(g.derivationMode, 'bip44')
  assert.equal(g.derivationPath, "m/44'/0'/0'/0/0")
  assert.equal(g.address, derive.deriveBip32(g.mnemonic, '', "m/44'/0'/0'/0/0", 'main').address)
  const k = store.generateNewSeedWallet('', 'main', 'kallubi')
  assert.equal(k.derivationMode, 'kallubi')
})

test('Import ohne festgelegte Ableitung wird abgelehnt (kein stilles Zurückfallen)', () => {
  assert.throws(() => store.restoreFromMnemonic('x', '123456789012', ABANDON, '', 'test'), /Ableitung fehlt/)
  assert.throws(() => store.restoreFromMnemonic('x', '123456789012', ABANDON, '', 'test', 'bip44', "m/44'/x"), /Ungültiger Pfad/)
})

test('Import erkennt Ableitung: Entscheidungslogik', () => {
  assert.equal(scan.chooseDerivation(true, false), 'bip44')
  assert.equal(scan.chooseDerivation(false, true), 'kallubi')
  assert.equal(scan.chooseDerivation(true, true), 'both')
  assert.equal(scan.chooseDerivation(false, false), 'none')
})

test('Basis-Konten je Vorlage (wie Android)', () => {
  assert.equal(scan.accountBaseForPreset('rock'), "m/0'")
  assert.equal(scan.accountBaseForPreset('centbee'), "m/44'/0/0")
  assert.equal(scan.accountBaseForPreset('electrum236'), "m/44'/236'/0'")
  assert.equal(scan.accountBaseForPreset('simply'), "m/44'/145'/0'")
  assert.equal(scan.accountBaseForPreset('bip44'), "m/44'/0'/0'")
  assert.equal(scan.accountBaseForPreset('kallubi'), null)
  assert.equal(scan.accountBaseFromPath("m/44'/0'/0'/1/7"), "m/44'/0'/0'")
  assert.equal(scan.accountBaseFromPath('kallubi'), null)
})
