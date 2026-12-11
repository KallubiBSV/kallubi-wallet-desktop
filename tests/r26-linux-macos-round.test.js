'use strict'
/** Linux/macOS-Runde 30.11.2026: Kurs-Karte im Testnet darf nach dem Sprachwechsel nicht leer werden. */
const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('fs')
const path = require('path')
const vm = require('vm')

test('Sprachwechsel im Testnet: Kurs-Karte zeigt „Testnet – no price“ / „Testnet – kein Kurs“, nie leer', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'ui-r4.js'), 'utf8')
  const m = src.match(/\/\/ Linux\/macOS-Runde[^\n]*\n(\s*try \{[\s\S]*?\n\s*\} catch \(e\) \{\})/)
  assert.ok(m, 'Hook-Block in ui-r4.js gefunden')
  const box = { textContent: 'Testnet – no price' }
  for (const [lang, want] of [['de', 'Testnet – kein Kurs'], ['en', 'Testnet – no price']]) {
    const ctx = { network: 'test', priceUsd: 41.37, $: () => box, fmtFiat: () => '', t: (k) => (k === 'testNoFiat' ? want : k) }
    vm.runInNewContext(m[1], ctx)
    assert.equal(box.textContent, want, lang)
  }
  // Mainnet: Kurs formatiert; leeres Ergebnis überschreibt nie den alten Wert
  const ctxMain = { network: 'main', priceUsd: 41.37, $: () => box, fmtFiat: () => '41,37 $', t: (k) => k }
  vm.runInNewContext(m[1], ctxMain)
  assert.equal(box.textContent, '41,37 $')
  const ctxEmpty = { network: 'main', priceUsd: 41.37, $: () => box, fmtFiat: () => '', t: (k) => k }
  vm.runInNewContext(m[1], ctxEmpty)
  assert.equal(box.textContent, '41,37 $')
})

function loadErr (lang) {
  const ctx = { lang }
  vm.createContext(ctx)
  vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'i18n-errors.js'), 'utf8'), ctx)
  return (msg) => vm.runInContext('errMsg(new Error(' + JSON.stringify(msg) + '))', ctx)
}

test('Nachtrag 8: „Netzwerkfehler: fetch failed“ ist in DE nur deutsch, in EN nur englisch (gefunden im gepackten Linux-Programm offline)', () => {
  const de = loadErr('de'), en = loadErr('en')
  const samples = [
    'Netzwerkfehler: fetch failed',
    'Netzwerkfehler: getaddrinfo ENOTFOUND api.whatsonchain.com',
    'Netzwerkfehler: connect ECONNREFUSED 127.0.0.1:443',
    'Netzwerkfehler: net::ERR_INTERNET_DISCONNECTED',
    'Adress-Suche m/0: Netzwerkfehler: fetch failed',
    'Saldo: Netzwerkfehler: fetch failed'
  ]
  for (const m of samples) {
    const d = de(m), e = en(m)
    assert.doesNotMatch(d, /fetch failed|ENOTFOUND|ECONNREFUSED|ERR_INTERNET|Network error|no connection/, 'DE: ' + d)
    assert.match(d, /keine Verbindung – bitte Internet prüfen/, 'DE: ' + d)
    assert.doesNotMatch(e, /fetch failed|Netzwerkfehler|keine Verbindung|[äöüß]/, 'EN: ' + e)
    assert.match(e, /no connection – please check your internet/, 'EN: ' + e)
  }
  assert.equal(de('Netzwerkfehler: fetch failed'), 'Netzwerkfehler: keine Verbindung – bitte Internet prüfen und erneut versuchen')
  assert.equal(en('Netzwerkfehler: fetch failed'), 'Network error: no connection – please check your internet and try again')
  // Zertifikatsfehler werden NICHT als „keine Verbindung“ verschleiert
  assert.match(en('Netzwerkfehler: net::ERR_CERT_AUTHORITY_INVALID'), /ERR_CERT_AUTHORITY_INVALID/)
})
