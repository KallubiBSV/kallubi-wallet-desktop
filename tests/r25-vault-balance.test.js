'use strict'
/** Nachtrag 6: Spar-Tresor nutzt bei unvollständigem Frisch-Abruf den Main-Prozess-Cache (20 s), nie ein Guthaben aus dem Fenster. */
const { home } = require('./_helpers')
const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('fs')
const path = require('path')
const vm = require('vm')
const timelock = require('../wallet-timelock.cjs')

const NOW = Date.UTC(2026, 10, 30, 11, 0, 0)
const SID = 'wallet-session-1'
const CACHE_MS = timelock.FUNDS_CACHE_MS
const complete = (sats) => ({ complete: true, sats, errors: [] })
const incomplete = (reason) => ({ complete: false, sats: null, errors: [reason] })
const cacheOf = (sid, at, sats) => ({ sid, at, funds: complete(sats) })

test('FUNDS_CACHE_MS ist 20 Sekunden (gleicher Wert wie die Gebühren-Schätzung)', () => {
  assert.equal(CACHE_MS, 20 * 1000)
})

test('Frischer vollständiger Abruf gilt – Cache wird nicht gebraucht', () => {
  const r = timelock.availableSatsForLock({
    fresh: complete(103494287),
    cache: cacheOf(SID, NOW - 1000, 1),
    sessionId: SID,
    now: NOW,
    lockedSats: 0
  })
  assert.deepEqual(r, { availableSats: 103494287, via: 'fresh' })
})

test('Frischer Abruf zieht bereits gesperrte sats ab', () => {
  const r = timelock.availableSatsForLock({
    fresh: complete(10000),
    cache: null,
    sessionId: SID,
    now: NOW,
    lockedSats: 1500
  })
  assert.equal(r.availableSats, 8500)
  assert.equal(r.via, 'fresh')
})

test('Unvollständiger Frisch-Abruf: Cache derselben Sitzung, höchstens 20 s alt, wird verwendet', () => {
  const r = timelock.availableSatsForLock({
    fresh: incomplete('Saldo: 429 Too Many Requests'),
    cache: cacheOf(SID, NOW - 20 * 1000, 103494287),
    sessionId: SID,
    now: NOW,
    lockedSats: 0
  })
  assert.deepEqual(r, { availableSats: 103494287, via: 'cache' })
})

test('Cache-Fallback zieht gesperrte sats ab', () => {
  const r = timelock.availableSatsForLock({
    fresh: incomplete('UTXOs 1LqBGSKu…: timeout'),
    cache: cacheOf(SID, NOW - 5000, 8000),
    sessionId: SID,
    now: NOW,
    lockedSats: 2000
  })
  assert.deepEqual(r, { availableSats: 6000, via: 'cache' })
})

test('Cache älter als 20 s wird nicht verwendet; Fehler enthält den echten Grund', () => {
  assert.throws(() => timelock.availableSatsForLock({
    fresh: incomplete('Saldo: 429 Too Many Requests'),
    cache: cacheOf(SID, NOW - 20 * 1000 - 1, 103494287),
    sessionId: SID,
    now: NOW,
    lockedSats: 0
  }), (e) => e.message === 'TL_BALANCE_UNKNOWN: Saldo: 429 Too Many Requests')
})

test('Cache einer anderen Sitzung wird nicht verwendet', () => {
  assert.throws(() => timelock.availableSatsForLock({
    fresh: incomplete('Verlauf unbekannt (Antwort unvollständig)'),
    cache: cacheOf('other-session', NOW - 1000, 999999),
    sessionId: SID,
    now: NOW,
    lockedSats: 0
  }), /TL_BALANCE_UNKNOWN: Verlauf unbekannt/)
})

test('Unvollständiger Cache (complete:false) wird nicht verwendet', () => {
  assert.throws(() => timelock.availableSatsForLock({
    fresh: incomplete('Saldo: Fehler'),
    cache: { sid: SID, at: NOW, funds: incomplete('alt') },
    sessionId: SID,
    now: NOW,
    lockedSats: 0
  }), /TL_BALANCE_UNKNOWN: Saldo: Fehler/)
})

test('Kein Cache und kein Grund → TL_BALANCE_UNKNOWN ohne Zusatz', () => {
  assert.throws(() => timelock.availableSatsForLock({
    fresh: { complete: false, sats: null, errors: [] },
    cache: null,
    sessionId: SID,
    now: NOW,
    lockedSats: 0
  }), (e) => e.message === 'TL_BALANCE_UNKNOWN')
})

test('Ein vom Fenster mitgeliefertes Guthaben (rendererSats / availableSats) wird ignoriert', () => {
  assert.throws(() => timelock.availableSatsForLock({
    fresh: incomplete('Saldo: 429'),
    cache: null,
    sessionId: SID,
    now: NOW,
    lockedSats: 0,
    // Würde ein fehlerhafter Aufrufer aus dem Fenster einreichen – darf nicht zählen
    rendererSats: 103494287,
    availableSats: 103494287
  }), (e) => e.message === 'TL_BALANCE_UNKNOWN: Saldo: 429')
})

test('Frischer Abruf mit nicht-numerischem Saldo zählt nicht als vollständig', () => {
  assert.throws(() => timelock.availableSatsForLock({
    fresh: { complete: true, sats: null, errors: [] },
    cache: null,
    sessionId: SID,
    now: NOW,
    lockedSats: 0
  }), /TL_BALANCE_UNKNOWN/)
})

test('Hauptprozess: timelock:create holt den Saldo selbst, ignoriert p.availableSats, nutzt den letzten vollständigen Main-Stand (Nachtrag 9: nur EIN Abruf; R3: gemeinsam mit Aufstocken in vaultAvailable)', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'main.js'), 'utf8')
  const va = src.slice(src.indexOf('async function vaultAvailable'), src.indexOf("ipcMain.handle('timelock:create'"))
  assert.ok(va.length > 100)
  assert.match(va, /availableSatsForLock/)
  assert.match(va, /lastGood/)
  assert.match(va, /LASTGOOD_DIRECT_MS/)
  assert.match(va, /LASTGOOD_MAX_MS/)
  assert.match(va, /fetchFunds/)
  // Nachtrag 9: höchstens EIN frischer Abruf (vorher zwei – dauerte bei großen Wallets Minuten)
  assert.equal((va.match(/funds = await fetchFunds\(\)/g) || []).length, 1)
  const start = src.indexOf("ipcMain.handle('timelock:create'")
  const block = src.slice(start, src.indexOf("ipcMain.handle('timelock:early'"))
  assert.match(block, /const availableSats = await vaultAvailable\(\)/)
  assert.doesNotMatch(block, /availableSats:\s*p\./)
  assert.match(block, /availableSats: availableSats/)
  const top = src.slice(src.indexOf("ipcMain.handle('timelock:topup'"), src.indexOf("ipcMain.handle('timelock:unlock'"))
  assert.match(top, /await vaultAvailable\(\)/)
  assert.doesNotMatch(top, /availableSats:\s*p\./)
})

test('Aktualisieren auf der Tresor-Seite lädt auch das Guthaben (renderer + r5, r5 überschreibt)', () => {
  const r5 = fs.readFileSync(path.join(__dirname, '..', 'ui-r5.js'), 'utf8')
  const rend = fs.readFileSync(path.join(__dirname, '..', 'renderer.js'), 'utf8')
  assert.match(r5, /btnTlRefresh[\s\S]{0,250}refreshBalance/)
  assert.match(rend, /btnTlRefresh[\s\S]{0,250}refreshBalance/)
})

test('DE/EN: TL_BALANCE_UNKNOWN mit und ohne Grund wird verständlich übersetzt', () => {
  function load (lang) {
    const ctx = { lang }
    vm.createContext(ctx)
    vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'i18n-errors.js'), 'utf8'), ctx)
    return (msg) => vm.runInContext('errMsg(new Error(' + JSON.stringify(msg) + '))', ctx)
  }
  const de = load('de')
  const en = load('en')
  assert.equal(de('TL_BALANCE_UNKNOWN'), 'Saldo gerade unbekannt – bitte „Aktualisieren“ und erneut versuchen')
  assert.equal(en('TL_BALANCE_UNKNOWN'), 'Balance unknown right now – please refresh and try again')
  assert.equal(
    de('TL_BALANCE_UNKNOWN: Saldo: 429 Too Many Requests'),
    'Saldo gerade unbekannt – bitte „Aktualisieren“ und erneut versuchen. Grund: Saldo: 429 Zu viele Anfragen'
  )
  assert.equal(
    en('TL_BALANCE_UNKNOWN: Saldo: 429 Too Many Requests'),
    'Balance unknown right now – please refresh and try again. Reason: Balance: 429 Too Many Requests'
  )
  assert.match(de('TL_BALANCE_UNKNOWN: Verlauf unbekannt (Antwort unvollständig)'), /Grund: Verlauf unbekannt/)
  assert.doesNotMatch(de('TL_BALANCE_UNKNOWN: Verlauf unbekannt (Antwort unvollständig)'), /Reason:|History unknown|incomplete response/)
  assert.match(en('TL_BALANCE_UNKNOWN: Verlauf unbekannt (Antwort unvollständig)'), /Reason: History unknown/)
  assert.doesNotMatch(en('TL_BALANCE_UNKNOWN: Verlauf unbekannt (Antwort unvollständig)'), /Saldo|Verlauf unbekannt|Antwort unvollständig/)
  const real429 = 'TL_BALANCE_UNKNOWN: Saldo: HTTP 429 (Anfrage-Limit, bitte kurz warten)'
  assert.equal(
    de(real429),
    'Saldo gerade unbekannt – bitte „Aktualisieren“ und erneut versuchen. Grund: Saldo: Datendienst-Limit – bitte kurz warten (HTTP 429)'
  )
  assert.equal(
    en(real429),
    'Balance unknown right now – please refresh and try again. Reason: Balance: Data service rate limit – please wait a moment (HTTP 429)'
  )
  assert.doesNotMatch(en(real429), /[äöüß]|Saldo|Anfrage-Limit|bitte|warten|Grund/)
  assert.doesNotMatch(de(real429), /Balance:|Reason:|rate limit|please wait|Too Many Requests/)
})

test('Cache-Fallback + validateLock: 5000 sats / 1 Stunde gehen durch, wenn nur der Cache vollständig ist', () => {
  const resolved = timelock.availableSatsForLock({
    fresh: incomplete('Saldo: 429 Too Many Requests'),
    cache: cacheOf(SID, NOW - 1000, 103494287),
    sessionId: SID,
    now: NOW,
    lockedSats: 0
  })
  const v = timelock.validateLock(5000, 1, resolved.availableSats)
  assert.deepEqual(v, { lockSats: 5000, hours: 1 })
})

void home
