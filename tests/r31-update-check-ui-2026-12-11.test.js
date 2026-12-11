'use strict'
// Launch-Fix 11.12.2026: manuelle Update-Pruefung (Versionsvergleich, Antwort-Pruefung, nur Anzeige) + Senden-/Ueber-/Tresor-Verdrahtung.
require('./_helpers')
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('fs')
const path = require('path')
const ROOT = path.join(__dirname, '..')
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8')
const U = require('../wallet-update.cjs')
const guard = require('../wallet-guard.cjs')

const resp = (body, o) => Object.assign({ ok: true, status: 200, text: async () => body }, o || {})
const fakeFetch = (body, o) => async () => resp(body, o)

test('Versionsvergleich', () => {
  assert.equal(U.compareVersions('1.0.5', '1.0.4'), 1)
  assert.equal(U.compareVersions('1.0.4', '1.0.4'), 0)
  assert.equal(U.compareVersions('1.0.3', '1.0.4'), -1)
  assert.equal(U.compareVersions('1.0.10', '1.0.9'), 1) // Zahlen, nicht Text
  assert.equal(U.compareVersions('1.1', '1.0.9'), 1)
  assert.equal(U.compareVersions('1.0', '1.0.0'), 0)
  assert.equal(U.compareVersions('2.0.0', '1.99.99'), 1)
  for (const bad of ['', 'v1.0.4', '1.0.x', '1.0.4-beta', '1', '1.0.4.5.6', '1..4', ' 1.0.4', '9999.0.0', null, undefined, 5, {}, ['1.0.4']]) {
    assert.equal(U.compareVersions(bad, '1.0.4'), null, String(bad))
    assert.equal(U.compareVersions('1.0.4', bad), null, String(bad))
  }
})

test('Antwort muss JSON-Objekt mit gueltiger version sein', () => {
  assert.equal(U.parseVersionJson('{"version":"1.0.5"}'), '1.0.5')
  assert.equal(U.parseVersionJson('{"version":"1.0.5","note":"x","url":"https://evil.example"}'), '1.0.5') // Zusatzfelder werden ignoriert
  for (const bad of ['', '<html>404</html>', '[]', 'null', '"1.0.5"', '{"version":105}', '{"version":"1.0.5-beta"}', '{}', '{"version":"evil();"}']) {
    assert.throws(() => U.parseVersionJson(bad), /UPDATE_FORMAT/, bad)
  }
})

test('checkForUpdate: aktuell / neu / aelter / Fehler (wirft nie, kein Netz im Test)', async () => {
  assert.deepEqual(await U.checkForUpdate('1.0.4', { fetchImpl: fakeFetch('{"version":"1.0.4"}') }), { status: 'uptodate', current: '1.0.4' })
  assert.deepEqual(await U.checkForUpdate('1.0.4', { fetchImpl: fakeFetch('{"version":"1.0.3"}') }), { status: 'uptodate', current: '1.0.4' })
  assert.deepEqual(await U.checkForUpdate('1.0.4', { fetchImpl: fakeFetch('{"version":"1.0.5"}') }), { status: 'available', current: '1.0.4', latest: '1.0.5' })
  assert.equal((await U.checkForUpdate('1.0.4', { fetchImpl: fakeFetch('', { ok: false, status: 404 }) })).status, 'error') // noch nicht veroeffentlicht
  assert.equal((await U.checkForUpdate('1.0.4', { fetchImpl: fakeFetch('<!DOCTYPE html><title>404</title>') })).status, 'error')
  assert.equal((await U.checkForUpdate('1.0.4', { fetchImpl: async () => { throw new Error('ENOTFOUND') } })).status, 'error')
  assert.equal((await U.checkForUpdate('1.0.4', { fetchImpl: fakeFetch('{"version":"1.0.5","x":"' + 'a'.repeat(5000) + '"}') })).status, 'error') // zu gross
  assert.equal((await U.checkForUpdate('kaputt', { fetchImpl: fakeFetch('{"version":"1.0.5"}') })).status, 'error')
})

test('checkForUpdate: feste URL, keine Weiterleitung, Zeitlimit, nur GET', async () => {
  let seen
  await U.checkForUpdate('1.0.4', { fetchImpl: async (url, init) => { seen = { url, init }; return resp('{"version":"1.0.4"}') } })
  assert.equal(seen.url, 'https://kallubi-bsv-explorer.de/wallet-version.json')
  assert.equal(seen.init.method, 'GET'); assert.equal(seen.init.redirect, 'error'); assert.ok(seen.init.signal)
  assert.ok(guard.isAllowedExternal(U.UPDATE_URL.replace('/wallet-version.json', ''))) // Download-Seite darf im Browser geoeffnet werden
  assert.ok(guard.isAllowedExternal(U.DOWNLOAD_URL))
  assert.equal(U.TIMEOUT_MS, 8000)
  const t0 = Date.now()
  const hang = (url, init) => new Promise((_res, rej) => { init.signal.addEventListener('abort', () => rej(new Error('aborted'))) })
  assert.equal((await U.checkForUpdate('1.0.4', { fetchImpl: hang, timeoutMs: 80 })).status, 'error')
  assert.ok(Date.now() - t0 < 2000)
})

test('Senden Schritt 1: QR-Bild + Kontakte in .inBtns neben dem Adressfeld, Klick-Verdrahtung vorhanden', () => {
  const html = read('index.html'); const css = read('styles.css')
  const wrap = /<div class="inWrap">([\s\S]*?)<div class="err fieldHint"/.exec(html)
  assert.ok(wrap, 'inWrap')
  const inBtns = /<div class="inBtns">([\s\S]*)<\/div>\s*$/.exec(wrap[1].trim())
  assert.ok(inBtns, 'inBtns'); assert.match(inBtns[1], /id="btnPickQr"/); assert.match(inBtns[1], /id="btnPickContact"/)
  const recent = /<div class="row recentRow[^"]*">([\s\S]*?)<\/div>/.exec(html)[1]
  assert.ok(!/btnPickContact/.test(recent), 'Kontakte nicht mehr in der Zuletzt-Zeile'); assert.match(recent, /id="recentBox"/)
  assert.equal((html.match(/id="btnPickContact"/g) || []).length, 1); assert.equal((html.match(/id="btnPickQr"/g) || []).length, 1)
  assert.match(css, /\.inWrap\{display:flex;gap:8px;align-items:stretch/)
  assert.match(css, /\.inWrap input\{flex:1;min-width:0;margin-bottom:0\}/)
  assert.match(css, /\.inWrap \.inBtns\{position:static;display:flex;gap:8px/)
  assert.doesNotMatch(css, /\.inWrap \.inBtns\{position:absolute/)
  assert.match(css, /\.inWrap \.inBtns \.btn\{min-width:112px/)
  assert.match(read('renderer.js'), /getElementById\('btnPickQr'\)\.onclick = function\(\)\{ document\.getElementById\('qrFile'\)\.click\(\) \}/)
  assert.match(read('ui-r3.js'), /\$\('btnPickContact'\)\.onclick = function \(\) \{[\s\S]*?contactPick/)
  // Beide Beschriftungen in DE und EN vorhanden
  assert.match(read('renderer.js'), /pickQr:'QR-Bild'/); assert.match(read('renderer.js'), /pickQr:'QR image'/)
  assert.match(read('ui-r3.js'), /pickContact: 'Kontakte'/); assert.match(read('ui-r3.js'), /pickContact: 'Contacts'/)
})

test('Tresor: Platz unten fuer den festen Verbindungs-Hinweis', () => {
  assert.match(read('styles.css'), /#pageTimelock\{padding-bottom:84px\}/)
  assert.match(read('ui-r6.js'), /nb\.offsetHeight \+ 16/) // gemessene Hinweis-Hoehe bleibt zusaetzlich
  const html = read('index.html')
  for (const id of ['tlDate', 'tlTime', 'btnTlLock', 'pageTimelock']) assert.match(html, new RegExp('id="' + id + '"'))
})

test('Ueber Kallubi: Update-Knopf + Ergebnis + Link, DE und EN, nur Anzeige', () => {
  const html = read('index.html'); const r6 = read('ui-r6.js'); const main = read('main.js'); const pre = read('preload.js')
  const about = /id="aboutCard"[\s\S]*?<div class="card adv"/.exec(html)[0]
  for (const id of ['btnCheckUpd', 'updResult', 'updMsg', 'updLink']) assert.match(about, new RegExp('id="' + id + '"'))
  assert.match(pre, /checkUpdate: function \(\) \{ return call\('app:checkUpdate'\) \}/)
  assert.match(main, /ipcMain\.handle\('app:checkUpdate'/); assert.match(main, /updateMod\.checkForUpdate\(app\.getVersion\(\)\)/)
  assert.match(r6, /api\.checkUpdate\(\)/)
  assert.match(r6, /openExternal\('https:\/\/kallubi-bsv-explorer\.de'\)/)
  assert.match(r6, /updCheck: 'Auf Updates prüfen'/); assert.match(r6, /updCheck: 'Check for updates'/)
  assert.match(r6, /updUptodate: 'Du nutzt die neueste Version \(\{v\}\)\.'/); assert.match(r6, /updUptodate: 'You are on the latest version \(\{v\}\)\.'/)
  assert.match(r6, /updNew: 'Neue Version \{v\} verfügbar'/); assert.match(r6, /updNew: 'New version \{v\} available'/)
  assert.match(r6, /updErr: 'Prüfung gerade nicht möglich —'/); assert.match(r6, /updErr: 'Could not check right now —'/)
  assert.match(r6, /updOpen: 'Download-Seite öffnen'/); assert.match(r6, /updOpen: 'Open download page'/)
  // Sicherheit: CSP unveraendert (Renderer ohne Netz), kein Download/Installieren im Update-Modul, Modul im Paket
  assert.match(html, /connect-src 'none'/)
  const mod = read('wallet-update.cjs')
  assert.doesNotMatch(mod, /require\(|child_process|writeFile|createWriteStream|eval\(|Function\(|openExternal|autoUpdater/)
  assert.ok(JSON.parse(read('package.json')).build.files.includes('wallet-update.cjs'))
})
