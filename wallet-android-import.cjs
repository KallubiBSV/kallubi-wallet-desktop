'use strict'
/**
 * r6: Sicherungsdateien der ANDROID-Wallet (r4 und älter) lesen.
 * Format (JSON-Array oder einzelnes Objekt): { id, name, address, path, encryptedMnemonic: "v2|v3|v4:…", createdAt }
 *   v2: sha256-Strom (XOR, ohne Integritätsprüfung → Klartext muss gültiger Seed/Schlüssel sein)  – nur Lesen
 *   v3: PBKDF2-SHA256 50 000 Iterationen + AES-256-GCM           – nur Lesen
 *   v4: scrypt (log2N 14..17, r=8, p=1, Parameter in der Datei) + AES-256-GCM
 * Hier wird NUR entschlüsselt und streng geprüft; gespeichert wird in wallet-store.cjs (Adresse wird neu berechnet).
 */
const crypto = require('crypto')
const { PrivateKey } = require('@bsv/sdk')

const MAX_ENTRIES = 50
const PATH_RE = /^(kallubi|wif|m(\/\d{1,10}'?){1,8})$/
const HEX_RE = /^[0-9a-f]+$/i
const LOG2N_MIN = 14
const LOG2N_MAX = 17

function hexBuf(h, minLen, maxLen) {
  if (typeof h !== 'string' || !HEX_RE.test(h) || h.length % 2 || h.length < minLen || h.length > maxLen) throw new Error('IMPORT_FORMAT')
  return Buffer.from(h, 'hex')
}

function gcmOpen(key, iv, ctWithTag) {
  if (ctWithTag.length < 16) throw new Error('Wrong password')
  const tag = ctWithTag.subarray(ctWithTag.length - 16)
  const ct = ctWithTag.subarray(0, ctWithTag.length - 16)
  const d = crypto.createDecipheriv('aes-256-gcm', key, iv, { authTagLength: 16 }) // Vollprüfung: Tag-Länge fest (zusätzlich zur Formprüfung)
  d.setAuthTag(tag)
  try { return Buffer.concat([d.update(ct), d.final()]) } catch (e) { throw new Error('Wrong password') }
}

function looksLikeSecret(text) {
  let cand = text
  try {
    const j = JSON.parse(text)
    if (j && typeof j === 'object') {
      if (typeof j.mnemonic !== 'string') return false
      cand = j.mnemonic
    }
  } catch (e) { /* roher Text */ }
  const c = String(cand).trim()
  if (/^[0-9a-fA-F]{64}$/.test(c)) return true
  if (/^[5KLc9][1-9A-HJ-NP-Za-km-z]{50,51}$/.test(c)) { try { PrivateKey.fromWif(c); return true } catch (e) { return false } }
  return require('./wallet-derive.cjs').isValidSecret(c) // r23: auch „electrum:“-Geheimnisse (ElectrumSV-Standard-Seed)
}

/** Entschlüsselt "vN:…" → Klartext (String). Wirft 'Wrong password' oder 'IMPORT_FORMAT'. */
function decryptAndroidSecret(payload, password) {
  if (typeof payload !== 'string' || payload.length > 4096) throw new Error('IMPORT_FORMAT')
  if (typeof password !== 'string' || !password) throw new Error('PASSWORD_MISSING')
  const parts = payload.split(':')
  const pw = Buffer.from(password, 'utf8')
  if (parts[0] === 'v4' && parts.length === 7) {
    const log2n = Number(parts[1]), r = Number(parts[2]), p = Number(parts[3])
    if (!Number.isInteger(log2n) || log2n < LOG2N_MIN || log2n > LOG2N_MAX || r !== 8 || p !== 1) throw new Error('IMPORT_FORMAT')
    const salt = hexBuf(parts[4], 32, 32), iv = hexBuf(parts[5], 24, 24), ct = hexBuf(parts[6], 2, 8192)
    const key = crypto.scryptSync(pw, salt, 32, { N: 2 ** log2n, r: 8, p: 1, maxmem: 256 * 1024 * 1024 })
    return gcmOpen(key, iv, ct).toString('utf8')
  }
  if (parts[0] === 'v3' && parts.length === 4) {
    const salt = hexBuf(parts[1], 32, 32), iv = hexBuf(parts[2], 24, 24), ct = hexBuf(parts[3], 2, 8192)
    const key = crypto.pbkdf2Sync(pw, salt, 50000, 32, 'sha256')
    return gcmOpen(key, iv, ct).toString('utf8')
  }
  if (parts[0] === 'v2' && parts.length === 3) {
    const salt = hexBuf(parts[1], 2, 128), ct = hexBuf(parts[2], 2, 8192)
    const out = Buffer.alloc(ct.length)
    let off = 0, block = 0
    while (off < ct.length) {
      const idx = Buffer.alloc(4); idx.writeUInt32BE(block >>> 0)
      const h = crypto.createHash('sha256').update(Buffer.concat([salt, idx, pw])).digest()
      const n = Math.min(32, ct.length - off)
      for (let i = 0; i < n; i++) out[off + i] = ct[off + i] ^ h[i]
      off += n; block++
    }
    const text = out.toString('utf8')
    if (!looksLikeSecret(text)) throw new Error('Wrong password') // v2 hat keine Integritätsprüfung
    return text
  }
  throw new Error('IMPORT_FORMAT')
}

/** true, wenn der geparste JSON-Wert wie eine Android-Sicherung aussieht. */
function isAndroidBackup(parsed) {
  const items = Array.isArray(parsed) ? parsed : [parsed]
  return items.length > 0 && items.every(function (x) { return x && typeof x === 'object' && typeof x.encryptedMnemonic === 'string' })
}

/**
 * Prüft die Einträge und entschlüsselt sie. Rückgabe je Eintrag:
 *   { name, path, mode: 'bip44'|'kallubi'|'wif', address (aus Datei), mnemonic, passphrase, wif }
 * Ob die Adresse zum Geheimnis passt, prüft wallet-store (neu ableiten, Netz beachten).
 */
function readAndroidEntries(parsed, password) {
  const items = Array.isArray(parsed) ? parsed : [parsed]
  if (!items.length || items.length > MAX_ENTRIES) throw new Error('IMPORT_FORMAT')
  return items.map(function (e) {
    if (!e || typeof e !== 'object' || Array.isArray(e)) throw new Error('IMPORT_FORMAT')
    if (typeof e.path !== 'string' || !PATH_RE.test(e.path)) throw new Error('IMPORT_FORMAT')
    if (typeof e.address !== 'string' || !/^[1-9A-HJ-NP-Za-km-z]{25,35}$/.test(e.address)) throw new Error('IMPORT_FORMAT')
    const plain = decryptAndroidSecret(e.encryptedMnemonic, password)
    const name = require('./ui-helpers.js').cleanText(typeof e.name === 'string' ? e.name : '', 40)
    if (e.path === 'wif') {
      const raw = plain.trim()
      if (!/^[0-9a-fA-F]{64}$/.test(raw) && !/^[5KLc9][1-9A-HJ-NP-Za-km-z]{50,51}$/.test(raw)) throw new Error('IMPORT_FORMAT')
      return { name: name, path: 'wif', mode: 'wif', address: e.address, mnemonic: '', passphrase: '', wif: raw }
    }
    let mnemonic = plain, passphrase = ''
    try {
      const j = JSON.parse(plain)
      if (j && typeof j === 'object') {
        if (typeof j.mnemonic !== 'string') throw new Error('IMPORT_FORMAT')
        mnemonic = j.mnemonic
        passphrase = typeof j.passphrase === 'string' ? j.passphrase : ''
      }
    } catch (x) { if (x.message === 'IMPORT_FORMAT') throw x }
    // r22: gemerkte Pfade der Android-Wallet (Wiederherstellung über mehrere Pfade) – nur Pfade, Adressen werden neu aus dem Seed abgeleitet
    const knownPaths = Array.isArray(e.knownPaths) ? e.knownPaths.filter(function (p) { return typeof p === 'string' && PATH_RE.test(p) && p !== 'wif' }).slice(0, 2000) : []
    return { name: name, path: e.path, mode: e.path === 'kallubi' ? 'kallubi' : 'bip44', address: e.address, mnemonic: mnemonic, passphrase: passphrase, wif: '', knownPaths: knownPaths }
  })
}

module.exports = { isAndroidBackup, readAndroidEntries, decryptAndroidSecret, MAX_ENTRIES }
