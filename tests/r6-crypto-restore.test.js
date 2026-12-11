'use strict'
/* r6: Sicherungs-Formate (Desktop v1/v2/v3, Android v2/v3/v4), Passwort-Regeln, offizieller BIP39-Testvektor auf dem Exodus-Pfad. Alles im Wegwerf-HOME. */
const { home, ABANDON } = require('./_helpers')
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('fs')
const path = require('path')
const crypto = require('crypto')
const store = require('../wallet-store.cjs')
const deriveMod = require('../wallet-derive.cjs')
const androidImp = require('../wallet-android-import.cjs')

const AV = require('./vectors/android-crypto-vectors.json')
const DV = require('./vectors/desktop-crypto-vectors.json')
const ABANDON_BIP44_MAIN = '1LqBGSKuX5yYUonjxT5qGfpUsXKYYWeabA' // allgemein bekannter BIP44-Testvektor (abandon…about, m/44'/0'/0'/0/0)

function addr(mode, p, pass, net) { return deriveMod.derive(ABANDON, pass || '', net || 'main', mode, p).address }

test('Basis: BIP44-Standardadresse des abandon-Seeds stimmt (unabhängiger Vektor)', () => {
  assert.equal(addr('bip44', "m/44'/0'/0'/0/0"), ABANDON_BIP44_MAIN)
})

test('BIP39-Vektor „abandon … about“ auf dem Exodus-Pfad m/44\'/236\'/0\'/0/0 → 1K6LZdwpKT5XkEZo2T2kW197aMXYbYMc4f', () => {
  const M = 'abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about'
  const d = deriveMod.derive(M, '', 'main', 'bip44', "m/44'/236'/0'/0/0")
  assert.equal(d.address, '1K6LZdwpKT5XkEZo2T2kW197aMXYbYMc4f')
})

test('Android-Vektoren (echter Android-Code erzeugt): v2, v3 und v4 werden entschlüsselt', () => {
  assert.ok(AV.entries.length >= 6)
  AV.entries.forEach(function (e) {
    const plain = androidImp.decryptAndroidSecret(e.encryptedMnemonic, e.password)
    let m = plain, pp = ''
    try { const j = JSON.parse(plain); m = j.mnemonic; pp = j.passphrase || '' } catch (x) { /* roher Seed */ }
    assert.equal(m, e.expect.mnemonic, e.label)
    assert.equal(pp, e.expect.passphrase, e.label)
    assert.throws(() => androidImp.decryptAndroidSecret(e.encryptedMnemonic, e.password + 'x'), /Wrong password/, e.label + ' falsches Passwort')
  })
})

test('Android-Import: alle Vektoren → Wallets mit neu berechneter Adresse, kurzes Passwort erlaubt (Altbestand)', () => {
  const hex = (s) => s
  AV.entries.forEach(function (e, i) {
    const net = 'test'
    const mode = e.path === 'kallubi' ? 'kallubi' : 'bip44'
    const p = mode === 'kallubi' ? undefined : e.path
    const a = addr(mode, p, e.expect.passphrase, net)
    const file = [{ id: 'evil/../id', name: 'Handy ' + i, address: a, path: e.path, encryptedMnemonic: hex(e.encryptedMnemonic), createdAt: 1 }]
    const r = store.importAndroidBackup(file, e.password, 'x', net)
    assert.equal(r.imported.length, 1, e.label)
    assert.equal(r.imported[0].address, a, e.label)
    assert.ok(/^w_[a-z0-9]+_[0-9a-f]{6}$/.test(r.imported[0].id), 'immer neue eigene ID')
    assert.equal(r.weakPassword, [...e.password].length < 12)
    const s = store.unlockWallet(r.imported[0].id, e.password, net)
    assert.equal(s.address, a)
    assert.equal(s.mnemonic, ABANDON)
    // nochmal importieren → Duplikat wird übersprungen, nichts doppelt
    const again = store.importAndroidBackup(file, e.password, 'x', net)
    assert.equal(again.imported.length, 0); assert.equal(again.skipped, 1)
    store.deleteWallet(r.imported[0].id, e.password, net) // nächster Vektor hat dieselbe Adresse
  })
})

test('Android-Import: falsche Adresse / falsches Netz / manipulierte Datei / zu hoher scrypt-Aufwand → abgelehnt, nichts geschrieben', () => {
  const e = AV.entries[4] // v4
  const before = store.listWallets('main').length
  const good = addr('bip44', e.path, '', 'main')
  // Adresse einer anderen Seed → Mismatch
  assert.throws(() => store.importAndroidBackup([{ address: '1BoatSLRHtKNngkdXEeobR76b53LETtpyT', path: e.path, encryptedMnemonic: e.encryptedMnemonic }], e.password, 'x', 'main'), /IMPORT_MISMATCH/)
  // Testnet-Adresse in Mainnet-Import → Hinweis aufs andere Netz
  const t = addr('bip44', e.path, '', 'test')
  assert.throws(() => store.importAndroidBackup([{ address: t, path: e.path, encryptedMnemonic: e.encryptedMnemonic }], e.password, 'x', 'main'), /IMPORT_NETWORK: test/)
  // falsches Passwort
  assert.throws(() => store.importAndroidBackup([{ address: good, path: e.path, encryptedMnemonic: e.encryptedMnemonic }], 'falsch', 'x', 'main'), /Wrong password/)
  // Bit-Flip im Chiffretext
  const parts = e.encryptedMnemonic.split(':'); const last = parts[parts.length - 1]
  parts[parts.length - 1] = (last[0] === '0' ? '1' : '0') + last.slice(1)
  assert.throws(() => store.importAndroidBackup([{ address: good, path: e.path, encryptedMnemonic: parts.join(':') }], e.password, 'x', 'main'), /Wrong password/)
  // scrypt-Speicherbombe: log2N 18 → abgelehnt, ohne zu rechnen
  const bomb = ['v4', '18', '8', '1'].concat(parts.slice(4)).join(':')
  const t0 = Date.now()
  assert.throws(() => store.importAndroidBackup([{ address: good, path: e.path, encryptedMnemonic: bomb }], e.password, 'x', 'main'), /IMPORT_FORMAT/)
  assert.ok(Date.now() - t0 < 1000)
  // Pfad-Tricks, Nicht-Objekte, zu viele Einträge
  assert.throws(() => store.importAndroidBackup([{ address: good, path: "../../etc", encryptedMnemonic: e.encryptedMnemonic }], e.password, 'x', 'main'), /IMPORT_FORMAT/)
  assert.throws(() => store.importAndroidBackup([null], e.password, 'x', 'main'), /IMPORT_FORMAT/)
  assert.throws(() => store.importAndroidBackup(new Array(51).fill({ address: good, path: e.path, encryptedMnemonic: e.encryptedMnemonic }), e.password, 'x', 'main'), /IMPORT_FORMAT/)
  assert.equal(store.listWallets('main').length, before)
})

test('Android-Import: WIF-Wallet (path „wif“) wird als Schlüssel-Wallet angelegt', () => {
  const { PrivateKey } = require('@bsv/sdk')
  const pk = PrivateKey.fromRandom()
  const a = String(pk.toPublicKey().toAddress('testnet'))
  // v3 von Hand nach Android-Spezifikation (PBKDF2 50 000, GCM, Tag hinten) – nur für die WIF-Variante, die Vektoren oben kommen aus dem echten Android-Code
  const pw = 'wif-pw-lang-genug'
  const salt = crypto.randomBytes(16), iv = crypto.randomBytes(12)
  const key = crypto.pbkdf2Sync(Buffer.from(pw), salt, 50000, 32, 'sha256')
  const c = crypto.createCipheriv('aes-256-gcm', key, iv)
  const ct = Buffer.concat([c.update(Buffer.from(pk.toWif())), c.final(), c.getAuthTag()])
  const enc = ['v3', salt.toString('hex'), iv.toString('hex'), ct.toString('hex')].join(':')
  const r = store.importAndroidBackup({ address: a, path: 'wif', encryptedMnemonic: enc, name: 'Schlüssel' }, pw, 'x', 'test')
  assert.equal(r.imported[0].address, a)
  assert.equal(store.unlockWallet(r.imported[0].id, pw, 'test').derivationMode, 'wif')
})

test('Desktop-Vektoren (ausgelieferter Code 1.0.3): v1 und v2 lassen sich entsperren, importieren; v1 wird beim Entsperren auf v2 umgeschlüsselt', () => {
  DV.entries.forEach(function (e, i) {
    const net = 'main'
    assert.equal(store.importEncryptedPayload(e.enc, e.password, 'D' + i, net, {}).address, e.address, e.label)
    const w = store.listWallets(net).find((x) => x.address === e.address)
    assert.ok(w, e.label)
    const f = path.join(home, '.kallubi-bsv-wallet', 'wallets', net, w.id + '.enc.json')
    // Datei wieder im Originalformat hinlegen (Import kopiert 1:1)
    const before = JSON.parse(fs.readFileSync(f, 'utf8'))
    assert.equal(before.v, e.enc.v)
    const s = store.unlockWallet(w.id, e.password, net)
    assert.equal(s.address, e.address); assert.equal(s.mnemonic, ABANDON)
    const after = JSON.parse(fs.readFileSync(f, 'utf8'))
    assert.equal(after.v, store.WRITE_VERSION, 'auf aktuelles Format gebracht')
    assert.equal(store.unlockWallet(w.id, e.password, net).address, e.address, 'nach Umschlüsselung gleiches Passwort')
    assert.throws(() => store.unlockWallet(w.id, 'falsch-falsch-1', net), /Wrong password/)
    assert.equal(fs.statSync(f).mode & 0o777, 0o600)
  })
})

test('Format v3 (Parameter in der Datei): wird gelesen, aber nur in engen Grenzen', () => {
  const key = crypto.scryptSync('v3-passwort-lang', Buffer.alloc(16, 7), 32, { N: 1 << 14, r: 8, p: 1 })
  const iv = Buffer.alloc(12, 3)
  const c = crypto.createCipheriv('aes-256-gcm', key, iv)
  const data = Buffer.concat([c.update(JSON.stringify({ a: 1 })), c.final()])
  const mk = (kdf) => ({ v: 3, kdf: kdf, salt: Buffer.alloc(16, 7).toString('hex'), iv: iv.toString('hex'), tag: c.getAuthTag().toString('hex'), data: data.toString('hex') })
  assert.deepEqual(store.decryptJson(mk({ name: 'scrypt', N: 16384, r: 8, p: 1 }), 'v3-passwort-lang'), { a: 1 })
  assert.throws(() => store.decryptJson(mk({ name: 'scrypt', N: 1 << 18, r: 8, p: 1 }), 'x'), /IMPORT_FORMAT/)
  assert.throws(() => store.decryptJson(mk({ name: 'scrypt', N: 1000, r: 8, p: 1 }), 'x'), /IMPORT_FORMAT/)
  assert.throws(() => store.decryptJson(mk({ name: 'pbkdf2', N: 16384, r: 8, p: 1 }), 'x'), /IMPORT_FORMAT/)
  assert.throws(() => store.decryptJson(Object.assign(mk({ name: 'scrypt', N: 16384, r: 8, p: 1 }), { v: 9 }), 'x'), /IMPORT_FORMAT/)
})

test('Passwort-Regel: neue Wallets mind. 12 Zeichen (auch WIF/Restore), Unicode zählt je Zeichen; Passwort ändern geht nur auf ≥ 12', () => {
  assert.throws(() => store.saveNewWallet('A', 'kurz1234567', ABANDON, '', 'test', 'bip44'), /Password min\. 12/)
  assert.throws(() => store.restoreFromMnemonic('A', '12345678901', ABANDON, '', 'test', 'bip44'), /Password min\. 12/)
  assert.throws(() => store.importFromWif('A', 'kurz', require('@bsv/sdk').PrivateKey.fromRandom().toWif(), 'test'), /Password min\. 12/)
  assert.throws(() => store.saveNewWallet('A', '', ABANDON, '', 'test', 'bip44'), /PASSWORD_MISSING/)
  const w = store.saveNewWallet('Pw', '😀😀😀😀😀😀😀😀😀😀😀😀', require('bip39').generateMnemonic(), '', 'test', 'bip44')
  assert.throws(() => store.changePassword(w.id, '😀😀😀😀😀😀😀😀😀😀😀😀', 'neu-kurz', 'test'), /Password min\. 12/)
  assert.throws(() => store.changePassword(w.id, 'falsches-passwort', 'ein-neues-passwort-2026', 'test'), /Wrong password/)
  assert.equal(store.changePassword(w.id, '😀😀😀😀😀😀😀😀😀😀😀😀', 'ein-neues-passwort-2026', 'test'), true)
  assert.throws(() => store.unlockWallet(w.id, '😀😀😀😀😀😀😀😀😀😀😀😀', 'test'), /Wrong password/)
  assert.equal(store.unlockWallet(w.id, 'ein-neues-passwort-2026', 'test').id, w.id)
  assert.equal(store.verifyPassword(w.id, 'ein-neues-passwort-2026', 'test'), true)
  assert.throws(() => store.verifyPassword(w.id, 'nope-nope-nope-1', 'test'), /Wrong password/)
  assert.throws(() => store.verifyPassword(w.id, '', 'test'), /PASSWORD_MISSING/)
  assert.throws(() => store.verifyPassword('../x', 'x', 'test'), /Wallet not found/)
})
