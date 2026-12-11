'use strict'
/**
 * Benutzer-Einstellungen (~/.kallubi-bsv-wallet/settings.json, Rechte 0600).
 * source: 'auto' = über eigenen Node senden, wenn er synchron ist, sonst WhatsOnChain
 *         'woc'  = immer WhatsOnChain
 * (Alter Wert 'node' wird wie 'auto' behandelt – nie "nur Node", damit Senden nicht hängen bleibt.)
 */
const fs = require('fs')
const path = require('path')
const os = require('os')
const FILE = path.join(os.homedir(), '.kallubi-bsv-wallet', 'settings.json')
const SOURCES = ['auto', 'woc']

function normSource (s) {
  return s === 'woc' ? 'woc' : 'auto'
}
/** r5 (#12): Automatisch sperren nach X Minuten (1–60, Standard 5 – wie Android; „aus“ gibt es bewusst nicht). */
const AUTOLOCK_DEFAULT = 5
function normAutoLock (m) {
  const n = Math.round(Number(m))
  if (!Number.isFinite(n) || n < 1) return AUTOLOCK_DEFAULT
  return Math.min(n, 60)
}
/** r6: Textgröße (Zoom-Faktor 0,8–1,6, Standard 1) – im Hauptprozess gesetzt, damit das Layout sauber mitwächst */
function normZoom (z) {
  const n = Number(z)
  if (!Number.isFinite(n)) return 1
  return Math.min(1.6, Math.max(0.8, Math.round(n * 10) / 10))
}
function load () {
  let cur = {}
  try {
    if (fs.existsSync(FILE)) cur = JSON.parse(fs.readFileSync(FILE, 'utf8')) || {}
  } catch (e) { cur = {} }
  return { source: normSource(cur.source), autoLockMin: normAutoLock(cur.autoLockMin), hideBalance: cur.hideBalance === true, zoom: normZoom(cur.zoom) }
}
function save (patch) {
  const cur = load()
  if (patch && patch.source != null) cur.source = normSource(patch.source)
  if (patch && patch.autoLockMin != null) cur.autoLockMin = normAutoLock(patch.autoLockMin)
  if (patch && patch.hideBalance != null) cur.hideBalance = patch.hideBalance === true
  if (patch && patch.zoom != null) cur.zoom = normZoom(patch.zoom)
  fs.mkdirSync(path.dirname(FILE), { recursive: true, mode: 0o700 })
  const tmp = FILE + '.tmp'
  fs.writeFileSync(tmp, JSON.stringify(cur, null, 2), { mode: 0o600 })
  fs.renameSync(tmp, FILE)
  try { fs.chmodSync(FILE, 0o600) } catch (e) {}
  return cur
}
module.exports = { load, save, normSource, normAutoLock, normZoom, AUTOLOCK_DEFAULT, SOURCES, FILE }
