'use strict'
require('./_helpers')
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')
const ROOT = path.join(__dirname, '..')
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8')

function loadStrings () {
  const w = {}
  vm.runInNewContext(read('offline-strings.js'), { window: w })
  return w.OFFLINE_STRINGS
}
function loadUi () {
  // ui-offline.js braucht DOM – nur die reinen Betragsfunktionen werden mit einem Mini-DOM geprüft
  const els = {}
  const mk = () => ({ classList: { add () {}, remove () {}, toggle () {}, contains: () => false }, appendChild () {}, setAttribute () {}, removeAttribute () {}, querySelector: () => ({ setAttribute () {}, textContent: '' }), cloneNode () { return mk() }, addEventListener () {}, parentNode: { insertBefore () {}, classList: { toggle () {} } } })
  const win = { kallubi: {}, OFFLINE_STRINGS: loadStrings() }
  const doc = { getElementById: (id) => els[id] || (id === 'icProto' ? mk() : null), createElement: mk, querySelector: () => null, addEventListener () {}, body: mk() }
  vm.runInNewContext(read('ui-offline.js'), { window: win, document: doc, lang: 'en', network: 'main', setNetwork () {}, applyI18n () {}, BigInt, String, Math, Array, JSON, Date, Object, Promise })
  return win
}

test('Offline-UI: Texte DE/EN vollständig, gleiche Platzhalter, keine Dienstnamen/Links, Haftungshinweis', () => {
  const S = loadStrings()
  const ph = (x) => (x.match(/\{\w+\}/g) || []).sort().join()
  assert.ok(Object.keys(S).length > 90)
  for (const [k, v] of Object.entries(S)) {
    assert.ok(v[0].length > 0 && v[1].length > 0, k)
    assert.equal(ph(v[0]), ph(v[1]), k)
    for (const t of v) assert.doesNotMatch(t, /whatsonchain|https?:\/\/|woc\b/i, k)
  }
  assert.match(S.disclaimerBody[1], /BETA.*security review by a third party.*Test coins only.*"as is".*without warranty.*no liability/s)
  assert.match(S.disclaimerBody[0], /BETA.*Sicherheitsprüfung durch Dritte.*Test-Coins.*ohne jede Gewährleistung.*haften/s)
})

test('Offline-UI: gleiche Texte wie die Android-Wallet (Parität), soweit dort vorhanden', () => {
  // Android-Quelle daneben (KALLUBI_ANDROID oder Nachbarordner) – fehlt sie, entfällt nur diese Prüfung
  const a = [process.env.KALLUBI_ANDROID, path.join(__dirname, '..', '..', 'kallubi-wallet-android'), path.join(__dirname, '..', '..', 'android-redesign', 'r4')].filter(Boolean).map((d) => path.join(d, 'src/features/offline/strings.ts')).find((f) => fs.existsSync(f))
  if (!a) return
  const src = fs.readFileSync(a, 'utf8')
  const S = loadStrings()
  const m = src.match(/export const OFFLINE_STRINGS = (\{[\s\S]*\}) as const/)
  assert.ok(m, 'Android OFFLINE_STRINGS nicht gefunden')
  const android = Function('"use strict"; return (' + m[1] + ')')()
  assert.deepEqual(Object.keys(android).sort(), Object.keys(S).sort())
  // Werte als Zeichenketten vergleichen (vm-Kontext vs. Hauptkontext: deepEqual auf Arrays würde scheitern)
  for (const k of Object.keys(S)) {
    assert.equal(S[k].length, android[k].length, k)
    assert.equal(S[k][0], android[k][0], k + ' DE')
    assert.equal(S[k][1], android[k][1], k + ' EN')
  }
  // Anweisungen in der Wallet müssen die echten Button-Texte des Signers nennen
  assert.match(S.pairBody[0], /„Mit der Wallet koppeln“/)
  assert.match(S.pairBody[1], /“Pair with your wallet”/)
  assert.match(S.showBody[0], /„Unsignierte Anfrage scannen“/)
  assert.match(S.showBody[1], /“Scan unsigned request”/)
  assert.match(S.showBody[0], /„Zum Signieren halten“/)
  assert.match(S.showBody[1], /“Hold to sign”/)
  assert.match(S.answerBody[0], /„Signierte Transaktion“/)
  assert.match(S.answerBody[1], /“Signed transaction”/)
  assert.match(S.payFp[0], /ZAHLUNGS-PRÜFWÖRTER/)
  assert.match(S.payFp[1], /PAYMENT FINGERPRINT/)
  assert.match(S.setFp[0], /PRÜFWÖRTER DES SIGNERS/)
  assert.match(S.setFp[1], /SIGNER FINGERPRINT/)
})

test('Offline-UI: Betragseingabe exakt und streng (wie Android)', () => {
  const w = loadUi(); const A = w.__offlineAmount
  assert.equal(A.parseBsv('0.00025'), 25000n); assert.equal(A.parseBsv('0,00025'), 25000n)
  assert.equal(A.parseBsv('0.29'), 29000000n); assert.equal(A.parseBsv('.5'), 50000000n)
  for (const bad of ['', '0', '0.000000001', '-1', '1e3', '0x10', ' 5 BSV', '1.2.3', 'abc', '99999999999', '.']) assert.equal(A.parseBsv(bad), null, bad)
  assert.equal(A.fmtBsv('25000'), '0.00025000'); assert.equal(A.fmtSats('1234567'), '1,234,567')
})

test('Offline-Verdrahtung: jeder IPC-Kanal hat Validierung, Preload-Eintrag; Kamera nur über die eingegrenzte Ausnahme', () => {
  const main = read('main.js'), pre = read('preload.js')
  for (const ch of ['status', 'acceptDisclaimer', 'scan', 'scanReset', 'pair', 'remove', 'reset', 'funds', 'prepare', 'cancel', 'camera']) {
    assert.ok(main.includes("ipcMain.handle('offline:" + ch + "', wrap("), ch)
    assert.ok(pre.includes("'offline:" + ch + "'"), 'preload ' + ch)
  }
  assert.match(main, /ipcMain\.handle\('offline:reset', wrap\(function \(p\) \{ if \(V\.bool\(p\.confirm\) !== true\)/)
  assert.match(main, /perm !== 'media' \|\| Date\.now\(\) >= cameraUntil/)
  assert.match(main, /types\.every\(function \(t\) \{ return t === 'video' \}\)/)
  assert.equal((main.match(/setPermission(Request|Check)Handler/g) || []).length, 2)
  // beim Sperren: Kamera zu, Sammler leer
  assert.match(main, /cameraUntil = 0\n\s+if \(offlineSvc\)/)
  assert.match(read('renderer.js'), /__offlineOnLock/)
})

test('Offline-UI: kein HTML-Einsetzen, kein Netzwerk, keine Zwischenablage/Links/Speicher, kein Geheimnis-Code', () => {
  const ui = read('ui-offline.js')
  assert.doesNotMatch(ui, /innerHTML|outerHTML|insertAdjacentHTML|eval\(|new Function|https?:\/\/|clipboard|openExternal|localStorage|sessionStorage|mnemonic|seed/i)
  assert.doesNotMatch(read('index.html'), /\sstyle=|\sonclick=/)
})
