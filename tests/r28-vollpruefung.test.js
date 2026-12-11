'use strict'
// Vollprüfung 1.0.4 (30.11.2026): V-01 Zwischenablage bei Seed mit Tippfehler / abgebrochener Wiederherstellung.
// Nur Wegwerf-Seeds, kein Netz, kein Seed in der Ausgabe.
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('fs')
const path = require('path')
const bip39 = require('bip39')
const guard = require('../wallet-guard.cjs')
const seedcheck = require('../wallet-seedcheck.cjs')

test('V-01: Seed mit Tippfehler, falschem Wort, falscher Prüfsumme oder −1 Wort gilt als Geheimnis', () => {
  for (let k = 0; k < 40; k++) {
    const m = bip39.generateMnemonic(k % 2 ? 256 : 128)
    const w = m.split(' ')
    const typo = w.slice(); typo[2] = typo[2].slice(0, -1) + (typo[2].endsWith('x') ? 'y' : 'x')
    const two = w.slice(); two[0] = 'bitcoin'; two[5] = 'wallet'
    const bad = w.slice(); for (const c of bip39.wordlists.english) { bad[bad.length - 1] = c; if (!seedcheck.checkSeed(bad.join(' ')).ok) break }
    for (const t of [m, typo.join(' '), two.join(' '), bad.join(' '), w.slice(0, -1).join(' '), w.map((x, i) => (i + 1) + ') ' + x).join('\n')]) {
      assert.equal(guard.isSecretLike(t), true)
    }
    const three = w.slice(); three[0] = 'bitcoin'; three[5] = 'wallet'; three[7] = 'kallubi'
    if (w.length === 12) assert.equal(guard.isSecretLike(three.join(' ')), false, '3 von 12 falsch = kein Seed-Kandidat mehr')
  }
  for (const h of ['1LqBGSKuX5yYUonjxT5qGfpUsXKYYWeabA', 'bitcoin:1LqBGSKuX5yYUonjxT5qGfpUsXKYYWeabA?amount=0.1',
    'Hallo, das ist eine ganz normale Nachricht an dich.', 'please send the invoice to my office before friday thanks a lot',
    'abandon ability able about above absent']) assert.equal(guard.isSecretLike(h), false, h)
})

test('V-01: Zwischenablage wird schon beim Seed-Prüfen und beim Abbrechen geleert (nicht nur nach Erfolg)', () => {
  const main = fs.readFileSync(path.join(__dirname, '..', 'main.js'), 'utf8')
  assert.match(main, /'wallets:checkSeed'[\s\S]{0,400}if \(r && r\.count >= 11\) clearClipboardIfSecret\(\)/)
  assert.match(main, /'wallets:scanCancel'[\s\S]{0,200}clearClipboardIfSecret\(\)/)
  assert.match(main, /'wallets:restore'[\s\S]{0,3000}await clearClipboardIfSecret\(\)/)
})

// V-05 (Härtung, semgrep gcm-no-tag-length): Entschlüsseln nur mit vollem 16-Byte-Tag – auch ohne Formprüfung davor
test('V-05: AES-GCM-Entschlüsseln verlangt 16-Byte-Tag (authTagLength fest)', () => {
  const fs = require('fs'); const path = require('path')
  for (const f of ['wallet-store.cjs', 'wallet-android-import.cjs', 'wallet-userdata.cjs']) {
    const src = fs.readFileSync(path.join(__dirname, '..', f), 'utf8')
    const calls = src.match(/createDecipheriv\([^\n]*/g) || []
    assert.ok(calls.length >= 1, f)
    for (const c of calls) assert.match(c, /authTagLength: 16/, f)
  }
  const store = require('../wallet-store.cjs')
  const enc = store.encryptJson ? store.encryptJson({ a: 1 }, 'Wegwerf-Passwort-123') : null
  if (enc) {
    const short = Object.assign({}, enc, { tag: enc.tag.slice(0, 8) })
    assert.throws(() => store.decryptJson(short, 'Wegwerf-Passwort-123'))
  }
})
