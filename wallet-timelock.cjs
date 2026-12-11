const fs = require('fs')
const path = require('path')
const os = require('os')
const crypto = require('crypto')

const DATA_DIR = path.join(os.homedir(), '.kallubi-bsv-wallet')
const FILE = path.join(DATA_DIR, 'timelocks.json')

const MAX_HOURS = 24 * 365 * 20 // R3: höchstens 20 Jahre (gleich wie Android VAULT_DATE_FAR)
/** R3 (Punkt 4, Desktop wie Android): Mindestbetrag 1.000 sats, Abkühlzeit 24 h bei vorzeitiger Freigabe, Schnellwahl wie Android. */
const MIN_SATS = 1000
const EARLY_COOLDOWN_HOURS = 24
const PRESET_DAYS = { '1w': 7, '1m': 30, '3m': 91, '6m': 182, '1y': 365 }

// r5 (#46): wie alle anderen Wallet-Dateien mit Rechten 0600 (Ordner 0700) schreiben
function writeSecure(text) {
  const tmp = FILE + '.tmp'
  fs.writeFileSync(tmp, text, { mode: 0o600 })
  fs.renameSync(tmp, FILE)
  try { fs.chmodSync(FILE, 0o600) } catch (e) {}
}
function ensure() {
  if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true, mode: 0o700 })
  if (!fs.existsSync(FILE)) writeSecure('[]')
}

function loadLocks() {
  ensure()
  try {
    const data = JSON.parse(fs.readFileSync(FILE, 'utf8'))
    return Array.isArray(data) ? data : []
  } catch (e) {
    return []
  }
}

function saveLocks(list) {
  ensure()
  writeSecure(JSON.stringify(list, null, 2))
}

/** R3: aktiv = nicht freigegeben (wie Android: auch nach Ablauf gesperrt, bis „Jetzt freigeben“ getippt wird). */
function isActive (l) { return l && l.type === 'app' && l.status !== 'released' }
function getLockedSats(address) {
  return loadLocks()
    .filter(function (l) {
      return isActive(l) && l.address === address
    })
    .reduce(function (s, l) {
      return s + Number(l.lockSats || 0)
    }, 0)
}

/**
 * r5 (#10): Prüfung vor dem Sperren (testbar ohne Datei).
 * availableSats = frei verfügbares Guthaben (bereits gesperrte Beträge schon abgezogen) oder null (unbekannt).
 */
function validateLock(lockSats, hours, availableSats) {
  const s = Number(lockSats)
  const h = Number(hours)
  if (!Number.isSafeInteger(s) || s < MIN_SATS) throw new Error('TL_AMOUNT')
  if (!Number.isFinite(h) || h <= 0 || h > MAX_HOURS) throw new Error('TL_DURATION')
  if (availableSats == null || !Number.isFinite(Number(availableSats))) throw new Error('TL_BALANCE_UNKNOWN')
  if (s > Number(availableSats)) throw new Error('TL_TOO_MUCH')
  return { lockSats: s, hours: h }
}

/**
 * UI-Fix 2.12. (freigegeben): eigenes Datum + Uhrzeit (gleich wie Android). Ende als Unix-Sekunden,
 * frühestens 1 Minute ab jetzt, spätestens MAX_HOURS. Gibt die Dauer in Stunden (Bruchteil) zurück.
 */
const MIN_LEAD_SEC = 60
function hoursUntil(untilUnix, nowMs) {
  const u = Number(untilUnix)
  const nowSec = Math.floor((nowMs == null ? Date.now() : nowMs) / 1000)
  if (!Number.isSafeInteger(u) || u < nowSec + MIN_LEAD_SEC || u > nowSec + MAX_HOURS * 3600) throw new Error('TL_DURATION')
  return (u - nowSec) / 3600
}

function cleanName (v) {
  return String(v == null ? '' : v).replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e\u2066-\u2069]/g, '').replace(/\s+/g, ' ').trim().slice(0, 40)
}
function createTimelock(opts) {
  if (!opts.address) throw new Error('No address')
  const custom = opts.untilUnix != null
  const preset = opts.preset != null ? PRESET_DAYS[opts.preset] : null
  if (opts.preset != null && !preset) throw new Error('TL_DURATION')
  const hrs = custom ? hoursUntil(opts.untilUnix) : preset ? preset * 24 : opts.hours
  const v = validateLock(opts.lockSats, hrs, opts.availableSats)
  const hours = v.hours
  const lockSats = v.lockSats
  let goalSats = null
  if (opts.goalSats != null && Number(opts.goalSats) > 0) {
    goalSats = Number(opts.goalSats)
    if (!Number.isSafeInteger(goalSats) || goalSats < lockSats || goalSats > 21e14) throw new Error('TL_GOAL')
  }
  const nowMs = Date.now()
  const lockUnix = custom ? Number(opts.untilUnix) : Math.floor(nowMs / 1000) + Math.floor(hours * 3600)
  const entry = {
    id: 'tl_' + nowMs.toString(36) + '_' + crypto.randomBytes(2).toString('hex'),
    type: 'app',
    address: opts.address,
    lockSats: lockSats,
    lockUnix: lockUnix,
    lockDate: new Date(lockUnix * 1000).toISOString(),
    name: cleanName(opts.name) || null,
    createdAt: nowMs,
    status: 'active'
  }
  if (goalSats) entry.goalSats = goalSats
  const list = loadLocks()
  list.push(entry)
  saveLocks(list)
  return entry
}

function unlockTimelock(opts) {
  const entry = opts.lockEntry
  if (!entry || !entry.id) throw new Error('No lock')
  // r5 (#10): Main prüft selbst (Werte aus der Datei, nicht aus dem Fenster): eigene Adresse + abgelaufen
  const stored = loadLocks().find(function (l) { return l.id === entry.id })
  if (!stored) throw new Error('No lock')
  if (opts.address && stored.address !== opts.address) throw new Error('No lock')
  if (stored.status === 'released') throw new Error('TL_CLOSED')
  if (releaseState(stored, Date.now()) !== 'ready') throw new Error('TL_NOT_EXPIRED')
  // R3: wie Android – freigegeben bleibt im Verlauf (status released), zählt nicht mehr als gesperrt
  updateLock(stored.id, opts.address, function (l) { return Object.assign({}, l, { status: 'released', releasedAt: Date.now() }) })
  return true
}

/** R3: Zustand wie Android vault.ts releaseState: ready nach Ablauf oder 24 h nach vorzeitiger Anfrage. */
function releaseState (l, nowMs) {
  const now = nowMs == null ? Date.now() : nowMs
  if (now >= Number(l.lockUnix) * 1000) return 'ready'
  const at = Number(l.earlyRequestedAt)
  if (at > 0 && now >= at + EARLY_COOLDOWN_HOURS * 3600000) return 'ready'
  if (at > 0) return 'cooling'
  return 'locked'
}
function updateLock (id, address, fn) {
  const list = loadLocks()
  const i = list.findIndex(function (l) { return l.id === id })
  if (i < 0 || (address && list[i].address !== address)) throw new Error('No lock')
  list[i] = fn(list[i])
  saveLocks(list)
  return list[i]
}
function requestEarly (opts) {
  return updateLock(opts.id, opts.address, function (l) {
    if (l.status === 'released') throw new Error('TL_CLOSED')
    return l.earlyRequestedAt ? l : Object.assign({}, l, { earlyRequestedAt: Date.now() })
  })
}
function cancelEarly (opts) {
  return updateLock(opts.id, opts.address, function (l) { const c = Object.assign({}, l); delete c.earlyRequestedAt; return c })
}
/** Nachlegen: nur MEHR sperren, höchstens das frei verfügbare Guthaben (Main prüft, availableSats aus Main-Saldo). */
function topUp (opts) {
  const add = Number(opts.addSats)
  if (!Number.isSafeInteger(add) || add < 1) throw new Error('TL_AMOUNT')
  if (opts.availableSats == null || !Number.isFinite(Number(opts.availableSats))) throw new Error('TL_BALANCE_UNKNOWN')
  if (add > Number(opts.availableSats)) throw new Error('TL_TOO_MUCH')
  return updateLock(opts.id, opts.address, function (l) {
    if (l.status === 'released') throw new Error('TL_CLOSED')
    return Object.assign({}, l, { lockSats: Number(l.lockSats) + add })
  })
}

/** Kept for old callers. App locks are not chain locks — this does not wipe them. */
function clearChainLocks() {
  return 0
}


/** Wie lange ein vollständiger Main-Prozess-Saldo-Cache für die Tresor-Prüfung gelten darf (wie estimateFunds). */
const FUNDS_CACHE_MS = 20 * 1000
/** Nachtrag 9: letzter vollständiger Main-Saldo bis 2 Min. → Tresor ohne neuen Abruf; nach gescheitertem Abruf bis 10 Min. */
const LASTGOOD_DIRECT_MS = 2 * 60 * 1000
const LASTGOOD_MAX_MS = 10 * 60 * 1000

/**
 * Verfügbares Guthaben für eine neue App-Sperre – nur aus Main-Prozess-Saldo, nie aus dem Fenster.
 * Nimmt den frischen Abruf, wenn er vollständig ist; sonst den Cache derselben Sitzung, wenn er
 * höchstens cacheMs (Standard 20 s) alt und vollständig ist.
 * Sonst TL_BALANCE_UNKNOWN, mit dem echten Grund des frischen Abrufs falls vorhanden.
 */
function isFiniteSats (v) {
  return v != null && v !== '' && typeof v !== 'boolean' && Number.isFinite(Number(v))
}

function availableSatsForLock (opts) {
  opts = opts || {}
  const now = Number.isFinite(Number(opts.now)) ? Number(opts.now) : Date.now()
  const cacheMs = Number.isFinite(Number(opts.cacheMs)) ? Number(opts.cacheMs) : FUNDS_CACHE_MS
  const locked = Math.max(0, Number(opts.lockedSats) || 0)
  const sid = opts.sessionId
  const fresh = opts.fresh
  if (fresh && fresh.complete === true && isFiniteSats(fresh.sats)) {
    return { availableSats: Math.max(0, Number(fresh.sats) - locked), via: 'fresh' }
  }
  const cache = opts.cache
  if (
    cache &&
    sid &&
    cache.sid === sid &&
    Number.isFinite(Number(cache.at)) &&
    (now - Number(cache.at)) <= cacheMs &&
    cache.funds &&
    cache.funds.complete === true &&
    isFiniteSats(cache.funds.sats)
  ) {
    return { availableSats: Math.max(0, Number(cache.funds.sats) - locked), via: 'cache' }
  }
  const reason = (fresh && Array.isArray(fresh.errors) && fresh.errors[0]) ? String(fresh.errors[0]) : ''
  const safe = reason.replace(/[\r\n\0]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 200)
  throw new Error(safe ? ('TL_BALANCE_UNKNOWN: ' + safe) : 'TL_BALANCE_UNKNOWN')
}

module.exports = {
  MIN_SATS,
  EARLY_COOLDOWN_HOURS,
  PRESET_DAYS,
  releaseState,
  requestEarly,
  cancelEarly,
  topUp,
  isActive,
  validateLock,
  availableSatsForLock,
  FUNDS_CACHE_MS,
  LASTGOOD_DIRECT_MS,
  LASTGOOD_MAX_MS,
  MAX_HOURS,
  FILE,
  loadLocks,
  getLockedSats,
  createTimelock,
  hoursUntil,
  MIN_LEAD_SEC,
  unlockTimelock,
  clearChainLocks
}
