'use strict'
// r3: Übersetzung der Hauptprozess-Fehlermeldungen (nur Anzeige, i18n-errors.js)
const test = require('node:test')
const assert = require('node:assert')
const fs = require('fs')
const path = require('path')
const vm = require('vm')

function load (lang) {
  const ctx = { lang }
  vm.createContext(ctx)
  vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'i18n-errors.js'), 'utf8'), ctx)
  return (msg) => vm.runInContext('errMsg(new Error(' + JSON.stringify(msg) + '))', ctx)
}

const SAMPLES = [
  'Wrong password', 'Wallet not found', 'Locked', 'Locked 12s', 'Invalid mnemonic', 'Password min. 8',
  'Guthaben reicht nicht (inkl. Gebühr)', 'Zu wenig verfügbar (gesperrt: 5000 sats)',
  'Gebührensatz zu niedrig (min. 1 sat/kB)', 'Gebühr 99999 sats über Obergrenze 50000 sats – Senden abgebrochen',
  'Betrag zu klein (unter 1 sats): mxyz', 'Ableitung fehlt (bip44 oder kallubi)', 'Ungültige txid', 'Kurs unbekannt'
]

test('EN: deutsche Hauptprozess-Meldungen werden übersetzt', () => {
  const en = load('en')
  assert.strictEqual(en('Guthaben reicht nicht (inkl. Gebühr)'), 'Not enough balance (incl. fee)')
  assert.strictEqual(en('Zu wenig verfügbar (gesperrt: 5000 sats)'), 'Not enough available (5000 sats time-locked)')
  assert.strictEqual(en('Gebührensatz zu niedrig (min. 1 sat/kB)'), 'Fee rate too low (min. 1 sat/kB)')
  for (const m of SAMPLES) assert.doesNotMatch(en(m), /[äöüß]|Guthaben|Gebühr|Ungültig/, m)
})

test('DE: englische Hauptprozess-Meldungen werden übersetzt', () => {
  const de = load('de')
  assert.strictEqual(de('Wrong password'), 'Falsches Passwort')
  assert.strictEqual(de('Locked 12s'), 'Gesperrt (zu viele Fehlversuche) – bitte 12 s warten')
  assert.strictEqual(de('Password min. 12'), 'Passwort: mindestens 12 Zeichen')
})

test('IPC-Präfix wird entfernt, Unbekanntes bleibt unverändert', () => {
  const en = load('en')
  assert.strictEqual(en("Error invoking remote method 'wallets:unlock': Error: Wrong password"), 'Wrong password')
  assert.strictEqual(en('Something new 123'), 'Something new 123')
})

test('HTTP 429 bleibt als Limit erkennbar, HTTP 404 bleibt erkennbar', () => {
  for (const l of ['de', 'en']) {
    const f = load(l)
    assert.match(f('HTTP 429 (Anfrage-Limit, bitte kurz warten)'), /429/)
    assert.match(f('HTTP 404'), /\b404\b/)
  }
})

// r6: jede feste Fehlermeldung aus Hauptprozess und Modulen hat eine Übersetzung (keine rohen Codes / kein Deutsch in der EN-Oberfläche)
test('r6: alle festen Fehlermeldungen des Hauptprozesses sind übersetzt', () => {
  const root = path.join(__dirname, '..')
  const en = load('en'), de = load('de')
  const files = ['main.js'].concat(fs.readdirSync(root).filter((f) => /^wallet-.*\.cjs$/.test(f)))
  const SKIP = /^(HTTP |Datenquelle unterstützt |Kallubi API HTTP |Node-Broadcast HTTP |SEED_|Swap: |Locked |Broadcast unklar: |Gebaute Transaktion stimmt nicht mit der Bestätigung überein \(|Signaturprüfung fehlgeschlagen \(|BROADCAST_UNCLEAR |IMPORT_NETWORK: |WIF_NETWORK: |Gebühr(satz zu (niedrig|hoch))? ?\(?$|Gebühr $|Betrag zu klein \(unter |Zu wenig verfügbar \(gesperrt: |Saldo konnte nicht vollständig geladen werden – bitte später erneut versuchen\. \($|Zu viele Nachkommastellen|Swap wartet|Broadcast: .*prüfen: $|Gebührensatz)/
  const missing = []
  files.forEach((f) => {
    const s = fs.readFileSync(path.join(root, f), 'utf8')
    for (const m of s.matchAll(/new Error\((['"`])((?:\\.|(?!\1).)*)\1/g)) {
      const msg = m[2].replace(/\\'/g, "'")
      if (/\$\{/.test(msg) || SKIP.test(msg)) continue
      if (en(msg) === msg && de(msg) === msg) missing.push(f + ': ' + msg)
    }
  })
  assert.deepStrictEqual(missing, [])
})

// Nachtrag 7: Gründe, die der Hauptprozess an die UI hängt (Sweep-Präfix + innere Meldung),
// müssen in der Anzeige vollständig zur Sprache passen – kein „Saldo:“ / „Verlauf unbekannt“ im Englischen.
test('Nachtrag 7: eingehängte Hauptprozess-Gründe sind in EN nur englisch, in DE nur deutsch', () => {
  const en = load('en'), de = load('de')
  const samples = [
    'TL_BALANCE_UNKNOWN: Saldo: HTTP 429 (Anfrage-Limit, bitte kurz warten)',
    'TL_BALANCE_UNKNOWN: Saldo: 429 Too Many Requests',
    'TL_BALANCE_UNKNOWN: Verlauf unbekannt (Antwort unvollständig)',
    'Saldo konnte nicht vollständig geladen werden – bitte später erneut versuchen. (Saldo: HTTP 429 (Anfrage-Limit, bitte kurz warten))',
    'Saldo konnte nicht vollständig geladen werden – bitte später erneut versuchen. (Adress-Suche m/0: HTTP 429 (Anfrage-Limit, bitte kurz warten))',
    'Saldo: HTTP 429 (Anfrage-Limit, bitte kurz warten)',
    'Kallubi-Ableitung: Unbekannter Pfad',
    'Wechselgeld-Ableitung: Path liefert keinen Private Key: m/1/0',
    'Adress-Suche m/0: Zeitüberschreitung bei der Netzwerkanfrage',
    'UTXOs 1NNkttn1…: Unerwartete Antwort vom Server',
    'Netzwerkfehler: Zeitüberschreitung bei der Netzwerkanfrage'
  ]
  const germanInEn = /[äöüß]|Saldo:|Saldo konnte|Grund:|Verlauf unbekannt|Antwort unvollständig|Anfrage-Limit|bitte kurz|Ableitung:|Adress-Suche|Unbekannter Pfad|Zeitüberschreitung|Unerwartete Antwort|Netzwerkfehler/
  const englishInDe = /Balance:|Reason:|History unknown|incomplete response|rate limit|please wait|Too Many Requests|derivation:|Address scan|Unknown path \(template\)|Network request timed out|Unexpected response|Network error:/
  for (const m of samples) {
    assert.doesNotMatch(en(m), germanInEn, 'EN mixed: ' + m + ' → ' + en(m))
    assert.doesNotMatch(de(m), englishInDe, 'DE mixed: ' + m + ' → ' + de(m))
    assert.notEqual(en(m), de(m), 'same text both langs: ' + m)
  }
  assert.equal(en('Saldo: 429 Too Many Requests'), 'Balance: 429 Too Many Requests')
  assert.equal(de('Saldo: 429 Too Many Requests'), 'Saldo: 429 Zu viele Anfragen')
  assert.match(en('UTXOs 1NNkttn1…: Unerwartete Antwort vom Server'), /^UTXOs 1NNkttn1…: Unexpected response from server$/)
  assert.match(de('Adress-Suche m/0: Zeitüberschreitung bei der Netzwerkanfrage'), /^Adress-Suche m\/0: Zeitüberschreitung bei der Netzwerkanfrage$/)
  assert.match(en('Adress-Suche m/0: Zeitüberschreitung bei der Netzwerkanfrage'), /^Address scan m\/0: Network request timed out$/)
})

test('Nachtrag 7: Übersicht zeigt funds.errors über errMsg (kein Roh-Deutsch im EN)', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'renderer.js'), 'utf8')
  assert.match(src, /balanceUnknownUi\(\s*errMsg\(\s*\(f && f\.errors && f\.errors\[0\]\)/)
})
