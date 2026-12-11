'use strict'
// r6 (Festung): Wallet-Dateien werden nie halb geschrieben; Schreibfehler lassen die alte Datei unberührt
const { home, ABANDON } = require('./_helpers')
const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('fs')
const path = require('path')
const store = require('../wallet-store.cjs')
const PW = 'lang-genug-1234'

test('writeSecure: Prüfung schlägt fehl → alte Datei unverändert, keine Temp-Datei übrig', () => {
  const f = path.join(home, 'x-' + Date.now() + '.json')
  fs.writeFileSync(f, 'ALT', { mode: 0o600 })
  assert.throws(() => store._writeSecure(f, 'NEU', () => { throw new Error('WRITE_VERIFY_FAILED') }), /WRITE_VERIFY_FAILED/)
  assert.equal(fs.readFileSync(f, 'utf8'), 'ALT')
  assert.equal(fs.existsSync(f + '.tmp'), false)
  store._writeSecure(f, 'NEU')
  assert.equal(fs.readFileSync(f, 'utf8'), 'NEU')
  assert.equal(fs.statSync(f).mode & 0o777, 0o600)
})

test('Rück-Prüfung erkennt kaputte/falsche Dateien (falsches Passwort, anderer Inhalt)', () => {
  const inner = { mnemonic: ABANDON, wif: 'x' }
  const good = JSON.stringify(store.encryptJson(inner, PW))
  assert.doesNotThrow(() => store._verifierFor(PW, inner)(good))
  assert.throws(() => store._verifierFor('falsch-falsch-1', inner)(good), /WRITE_VERIFY_FAILED/)
  assert.throws(() => store._verifierFor(PW, { mnemonic: 'x' })(good), /WRITE_VERIFY_FAILED/)
  assert.throws(() => store._verifierFor(PW, inner)('{kaputt'), /WRITE_VERIFY_FAILED/)
})

test('Neue Wallet / Passwort ändern: Datei ist 0600, ohne Temp-Rest, entschlüsselbar', () => {
  const g = store.generateNewSeedWallet('', 'test', 'bip44')
  const r = store.saveNewWallet('Sicher', PW, g.mnemonic, '', 'test', 'bip44')
  const f = path.join(home, '.kallubi-bsv-wallet', 'wallets', 'test', r.id + '.enc.json')
  assert.equal(fs.statSync(f).mode & 0o777, 0o600)
  assert.equal(fs.existsSync(f + '.tmp'), false)
  store.changePassword(r.id, PW, 'anderes-passwort-99', 'test')
  assert.throws(() => store.unlockWallet(r.id, PW, 'test'), /Wrong password/)
  assert.equal(store.unlockWallet(r.id, 'anderes-passwort-99', 'test').mnemonic, g.mnemonic)
  assert.equal(fs.existsSync(f + '.tmp'), false)
  assert.throws(() => store.changePassword(r.id, 'anderes-passwort-99', 'kurz', 'test'), /Password min/)
  assert.throws(() => store.changePassword(r.id, 'falsch-falsch-1', 'noch-ein-langes-pw', 'test'), /Wrong password/)
  assert.equal(store.unlockWallet(r.id, 'anderes-passwort-99', 'test').mnemonic, g.mnemonic, 'nach Fehlversuchen unverändert')
})
