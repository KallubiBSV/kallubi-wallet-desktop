'use strict'
/**
 * Desktop 1.0.4 (Launch-Fix 11.12.2026): manuelle Update-Pruefung ("Auf Updates pruefen" unter Ueber Kallubi).
 * NUR Anzeige: holt eine kleine JSON-Datei per HTTPS (8 s, keine Weiterleitung, max. 4 KB), vergleicht die Versionsnummer
 * und sagt, ob es eine neuere Version gibt. KEIN automatischer Download, KEIN Installieren, KEIN Code aus der Antwort.
 * Wer eine neue Version will, oeffnet die Download-Seite im Browser und vergleicht dort die SHA-256 (siehe Ueber-Karte).
 *
 * Quelle: https://kallubi-bsv-explorer.de/wallet-version.json
 * Schema: { "version": "1.0.5" }   (weitere Felder werden ignoriert; Version = 2-4 Zahlenteile, z. B. 1.0.5)
 */
const UPDATE_URL = 'https://kallubi-bsv-explorer.de/wallet-version.json'
const DOWNLOAD_URL = 'https://kallubi-bsv-explorer.de'
const TIMEOUT_MS = 8000
const MAX_BYTES = 4096
// Interne Fehlercodes (werden nie angezeigt, die Oberflaeche zeigt nur die feste Meldung)
function fail (code) { return new Error(code) }
const VERSION_RE = /^\d{1,3}(\.\d{1,3}){1,3}$/

/** Versionsteile als Zahlenliste oder null (alles Unstrenge wie "1.0.5-beta", "v1.0", "1.0.x" wird abgelehnt). */
function parseVersion (v) {
  if (typeof v !== 'string' || !VERSION_RE.test(v)) return null
  return v.split('.').map(Number)
}
/** 1 wenn a neuer als b, -1 wenn aelter, 0 gleich; null bei ungueltiger Version. Fehlende Teile zaehlen als 0 (1.0 = 1.0.0). */
function compareVersions (a, b) {
  const x = parseVersion(a); const y = parseVersion(b)
  if (!x || !y) return null
  for (let i = 0; i < Math.max(x.length, y.length); i++) {
    const d = (x[i] || 0) - (y[i] || 0)
    if (d !== 0) return d > 0 ? 1 : -1
  }
  return 0
}
/** Antworttext -> Versionsstring oder Fehler. Nur JSON-Objekt mit gueltigem "version". */
function parseVersionJson (text) {
  let j
  try { j = JSON.parse(String(text)) } catch (e) { throw fail('UPDATE_FORMAT') }
  if (!j || typeof j !== 'object' || Array.isArray(j) || !parseVersion(j.version)) throw fail('UPDATE_FORMAT')
  return j.version
}
async function readCapped (res) {
  if (!res.body || typeof res.body.getReader !== 'function') {
    const t = await res.text()
    if (t.length > MAX_BYTES) throw fail('UPDATE_FORMAT')
    return t
  }
  const reader = res.body.getReader(); const chunks = []; let n = 0
  for (;;) {
    const r = await reader.read()
    if (r.done) break
    n += r.value.length
    if (n > MAX_BYTES) { try { await reader.cancel() } catch (e) {} throw fail('UPDATE_FORMAT') }
    chunks.push(Buffer.from(r.value))
  }
  return Buffer.concat(chunks).toString('utf8')
}
/** Ergebnis: { status: 'uptodate'|'available'|'error', current, latest? }. Wirft nie. */
async function checkForUpdate (currentVersion, opts) {
  opts = opts || {}
  const doFetch = opts.fetchImpl || globalThis.fetch
  const ctrl = new AbortController()
  const timer = setTimeout(function () { ctrl.abort() }, opts.timeoutMs || TIMEOUT_MS)
  try {
    const res = await doFetch(UPDATE_URL, { method: 'GET', redirect: 'error', cache: 'no-store', headers: { accept: 'application/json' }, signal: ctrl.signal })
    if (!res || !res.ok) throw fail('UPDATE_HTTP')
    const latest = parseVersionJson(await readCapped(res))
    const c = compareVersions(latest, currentVersion)
    if (c === null) throw fail('UPDATE_FORMAT')
    return c > 0 ? { status: 'available', current: currentVersion, latest: latest } : { status: 'uptodate', current: currentVersion }
  } catch (e) {
    return { status: 'error', current: currentVersion }
  } finally { clearTimeout(timer) }
}

module.exports = { UPDATE_URL, DOWNLOAD_URL, TIMEOUT_MS, MAX_BYTES, parseVersion, compareVersions, parseVersionJson, checkForUpdate }
