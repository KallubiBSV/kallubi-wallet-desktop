'use strict'
/**
 * r5 (#13): Swap-Prüfdaten dauerhaft merken (nur öffentliche Daten: Swap-ID, Einzahlungsadresse,
 * Betrag in sats, Richtung, Demo-Flag). Datei ~/.kallubi-bsv-wallet/swap-checks.json, Rechte 0600.
 * So wird die Einzahlung auch nach dem (Auto-)Sperren gegen die Werte vom Anlegen geprüft.
 */
const fs = require('fs')
const path = require('path')
const os = require('os')
const FILE = path.join(os.homedir(), '.kallubi-bsv-wallet', 'swap-checks.json')
const MAX_ENTRIES = 200

function loadAll () {
  try {
    const d = JSON.parse(fs.readFileSync(FILE, 'utf8'))
    return (d && typeof d === 'object' && !Array.isArray(d)) ? d : {}
  } catch (e) { return {} }
}
function writeAll (obj) {
  fs.mkdirSync(path.dirname(FILE), { recursive: true, mode: 0o700 })
  const tmp = FILE + '.tmp'
  fs.writeFileSync(tmp, JSON.stringify(obj, null, 2), { mode: 0o600 })
  fs.renameSync(tmp, FILE)
  try { fs.chmodSync(FILE, 0o600) } catch (e) {}
}
function remember (id, entry) {
  if (!/^[A-Za-z0-9_-]{1,80}$/.test(String(id))) return
  const all = loadAll()
  all[id] = {
    from: String(entry.from || ''),
    provider: entry.provider === 'exolix' ? 'exolix' : 'changenow',
    payinAddress: String(entry.payinAddress || ''),
    sats: Number(entry.sats) || 0,
    demo: !!entry.demo,
    at: Date.now()
  }
  const keys = Object.keys(all).sort(function (a, b) { return (all[a].at || 0) - (all[b].at || 0) })
  while (keys.length > MAX_ENTRIES) delete all[keys.shift()]
  writeAll(all)
}
function get (id) {
  const all = loadAll()
  return Object.prototype.hasOwnProperty.call(all, id) ? all[id] : null
}
module.exports = { remember, get, FILE }
