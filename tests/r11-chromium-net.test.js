'use strict'
const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('fs')
const path = require('path')
const netHard = require('../wallet-chromium-net.cjs')

test('Schaltersatz enthält die gegen Google-Hintergrundnetz nötigen Flags', () => {
  const names = netHard.SWITCHES.map((s) => s[0])
  for (const n of ['disable-background-networking', 'disable-component-update', 'disable-domain-reliability', 'disable-sync', 'disable-client-side-phishing-detection', 'no-pings', 'disable-quic', 'disable-features', 'disable-field-trial-config', 'safebrowsing-disable-auto-update', 'disable-crash-reporter', 'disable-breakpad']) {
    assert.ok(names.includes(n), 'fehlt: ' + n)
  }
  assert.match(netHard.FEATURES, /AutofillServerCommunication/)
  assert.match(netHard.FEATURES, /CertificateTransparencyComponentUpdater/)
  assert.match(netHard.FEATURES, /NetworkTimeServiceQuerying/)
  assert.match(netHard.FEATURES, /OptimizationHints/)
  assert.match(netHard.FEATURES, /Translate/)
  assert.match(netHard.FEATURES, /SpellingService/)
  assert.ok(netHard.SWITCHES.some((s) => s[0] === 'dns-over-https-mode' && s[1] === 'off'))
  assert.match(netHard.SPELLCHECK_DICT_URL, /^file:/)
  assert.doesNotMatch(netHard.SPELLCHECK_DICT_URL, /^https?:/i)
})

test('applyCommandLine setzt jeden Schalter genau über appendSwitch', () => {
  const calls = []
  const fake = { commandLine: { appendSwitch: function (a, b) { calls.push(b === undefined ? [a] : [a, b]) } } }
  netHard.applyCommandLine(fake)
  assert.equal(calls.length, netHard.SWITCHES.length)
  assert.deepEqual(calls, netHard.SWITCHES)
})

test('applyCommandLine lehnt eine unvollständige app ab', () => {
  assert.throws(() => netHard.applyCommandLine(null), /commandLine/)
  assert.throws(() => netHard.applyCommandLine({}), /commandLine/)
})

test('hardenSession schaltet die Rechtschreibprüfung aus und blockt Nicht-Allowlist-URLs', () => {
  const calls = { spell: [], dict: [], wr: [] }
  const ses = {
    setSpellCheckerEnabled: function (v) { calls.spell.push(v) },
    setSpellCheckerDictionaryDownloadURL: function (u) { calls.dict.push(u) },
    webRequest: {
      onBeforeRequest: function (fn) {
        // Probe: erlaubte file-URL durchlassen, https ablehnen
        let r
        fn({ url: 'https://example.invalid/x' }, function (x) { r = x })
        calls.wr.push(r)
        fn({ url: 'data:image/png;base64,AAAA' }, function (x) { calls.wr.push(x) })
      }
    }
  }
  netHard.hardenSession(ses, function (url) { return /^(data:|blob:|about:blank|file:)/i.test(String(url || '')) })
  assert.deepEqual(calls.spell, [false])
  assert.deepEqual(calls.dict, [netHard.SPELLCHECK_DICT_URL])
  assert.match(calls.dict[0], /^file:/)
  assert.deepEqual(calls.wr, [{ cancel: true }, { cancel: false }])
})

test('main.js lädt das Modul und wendet es vor whenReady bzw. auf den Sessions an', () => {
  const main = fs.readFileSync(path.join(__dirname, '..', 'main.js'), 'utf8')
  assert.match(main, /require\('\.\/wallet-chromium-net\.cjs'\)/)
  assert.match(main, /netHard\.applyCommandLine\(\s*app\s*\)/)
  assert.match(main, /hardenSession\(\s*require\('electron'\)\.session\.defaultSession/)
  assert.match(main, /hardenSession\(\s*win\.webContents\.session/)
  assert.match(main, /netHard\.hookSessions\(\s*app\s*,\s*isAllowedRequest\s*\)/)
  const applyAt = main.indexOf('netHard.applyCommandLine')
  const hookAt = main.indexOf('netHard.hookSessions')
  const readyAt = main.indexOf('app.whenReady()')
  assert.ok(applyAt > 0 && hookAt > applyAt && readyAt > hookAt, 'applyCommandLine, dann hookSessions, beides vor whenReady')
})

test('hookSessions registriert session-created und härtet die Session', () => {
  const ev = []
  const fakeApp = { on: function (name, fn) { ev.push([name, fn]) } }
  const calls = { spell: [] }
  const ses = { setSpellCheckerEnabled: function (v) { calls.spell.push(v) }, setSpellCheckerDictionaryDownloadURL: function () {} }
  netHard.hookSessions(fakeApp, function () { return false })
  assert.equal(ev.length, 1)
  assert.equal(ev[0][0], 'session-created')
  ev[0][1](ses)
  assert.deepEqual(calls.spell, [false])
  assert.throws(() => netHard.hookSessions(null), /app\.on/)
})

test('main.js ist gültiges JavaScript (keine doppelte session-Deklaration)', () => {
  const { execFileSync } = require('child_process')
  execFileSync(process.execPath, ['--check', path.join(__dirname, '..', 'main.js')], { encoding: 'utf8' })
})
