'use strict'
/**
 * r7: Adressbuch, „zuletzt verwendet“ und Tausch-/Kauf-Verlauf liegen NICHT mehr im Klartext (localStorage), sondern je Wallet
 * verschlüsselt: ~/.kallubi-bsv-wallet/userdata/<main|test>/<wallet-id>.json (0600, AES-256-GCM).
 *
 *  - Schlüssel: HKDF-SHA256 aus dem Geheimnis der Wallet (Seed+Zusatzwort bzw. WIF), das nur beim Entsperren im Hauptprozess
 *    liegt (session.dataKey). Er geht NIE ins Fenster, kommt NICHT aus dem Passwort (Passwort ändern → nichts neu verschlüsseln)
 *    und wird beim Sperren überschrieben. Je Datei ein eigenes Salz; Wallet-ID + Netz sind als AAD gebunden
 *    (eine Datei einer anderen Wallet lässt sich nicht unterschieben).
 *  - Alles, was das Fenster schickt, wird hier streng geprüft (Typen, Längen, Adressen mit Prüfsumme + Netz, Obergrenzen).
 *  - Schreiben: atomar, danach Rück-Lesen + Entschlüsseln + Vergleich, sonst bleibt die alte Datei unberührt.
 *  - Beschädigte Datei (Authentifizierung/Format): in „corrupt/“ beiseitegelegt (nichts wird gelöscht), neue leere Ablage;
 *    E/A-Fehler (nicht lesbar/schreibbar): Fehler, nichts wird überschrieben.
 */
const fs = require('fs')
const path = require('path')
const os = require('os')
const crypto = require('crypto')

const DEFAULT_DIR = path.join(os.homedir(), '.kallubi-bsv-wallet', 'userdata')
const LIMITS = { contacts: 500, recent: 5, swaps: 50, bytes: 512 * 1024 }
const KINDS = ['contacts', 'recent', 'swaps']

function bad (code) { const e = new Error(code); e.code = code; return e }
function netOf (n) { return n === 'test' ? 'test' : 'main' }
function safeId (id) { if (typeof id !== 'string' || !/^[A-Za-z0-9_-]{1,80}$/.test(id)) throw bad('USERDATA_ID'); return id }

/** Hauptschlüssel aus dem Wallet-Geheimnis (inner = entschlüsselter Wallet-Datensatz). Stabil, auch wenn sich geldführende Zeilen ändern. */
function masterKey (inner) {
  if (!inner || typeof inner !== 'object') throw bad('USERDATA_KEY')
  const secret = inner.mnemonic ? 'm\0' + inner.mnemonic + '\0' + (inner.passphrase || '') : 'w\0' + String(inner.wif || '')
  if (secret.length < 8) throw bad('USERDATA_KEY')
  return Buffer.from(crypto.hkdfSync('sha256', Buffer.from(secret, 'utf8'), Buffer.from('kallubi-userdata-master-v1'), Buffer.alloc(0), 32))
}

/* ---------- Prüfung der Inhalte ---------- */
function cleanStr (v, max) {
  if (typeof v !== 'string') return ''
  // gleiche Zeichenklasse wie cleanText (Steuer-, Bidi-, Nullbreit-Zeichen raus)
  return v.replace(/[\u0000-\u001f\u007f-\u009f\u00ad\u200b-\u200f\u202a-\u202e\u2060-\u2064\u2066-\u2069\ufeff]/g, '').trim().slice(0, max)
}
function int (v) { return Number.isSafeInteger(v) && v >= 0 && v <= 8.64e15 ? v : undefined }

function sanitizeContacts (list, isValid) {
  if (!Array.isArray(list)) throw bad('USERDATA_INVALID')
  const seen = new Set(); const out = []
  for (const c of list) {
    if (!c || typeof c !== 'object' || Array.isArray(c)) continue
    const address = typeof c.address === 'string' ? c.address.trim() : ''
    const name = cleanStr(c.name, 40)
    if (!name || !isValid(address) || seen.has(address)) continue
    seen.add(address)
    const e = { name: name, address: address, note: cleanStr(c.note, 80) }
    const cr = int(c.created); if (cr !== undefined) e.created = cr
    const up = int(c.updated); if (up !== undefined) e.updated = up
    out.push(e)
    if (out.length >= LIMITS.contacts) break
  }
  return out
}
function sanitizeRecent (list, isValid) {
  if (!Array.isArray(list)) throw bad('USERDATA_INVALID')
  const out = []
  for (const a of list) {
    const s = typeof a === 'string' ? a.trim() : ''
    if (s && isValid(s) && out.indexOf(s) < 0) out.push(s)
    if (out.length >= LIMITS.recent) break
  }
  return out
}
/**
 * r8: Wechselgeld-Zähler je Kette: { <Adresse von …/1/0> : nächster freier Index }. Schlüssel = öffentliche Adresse des ersten Wechselgeld-Platzes
 * (kennzeichnet Seed + Konto + Netz), Wert nur ganze Zahlen 0…1000. Nicht vom Fenster beschreibbar (kein Eintrag in KINDS).
 */
const CHANGE_MAX_INDEX = 1000
function sanitizeChange (m) {
  if (m == null) return {}
  if (typeof m !== 'object' || Array.isArray(m)) throw bad('USERDATA_INVALID')
  const out = {}
  let n = 0
  for (const k of Object.keys(m)) {
    if (!/^[1-9A-HJ-NP-Za-km-z]{25,35}$/.test(k)) continue
    const v = m[k]
    if (!Number.isSafeInteger(v) || v < 0 || v > CHANGE_MAX_INDEX) continue
    out[k] = v
    if (++n >= 50) break
  }
  return out
}
/**
 * Nachtrag 9: zuletzt VOLLSTÄNDIG geladenes Guthaben { sats, at } – nur damit die Übersicht beim nächsten Entsperren sofort etwas zeigt
 * („Stand: hh:mm – wird aktualisiert“). Reine Anzeige: Senden, Max und Tresor rechnen nie damit. Nur vom Hauptprozess beschreibbar.
 */
const MAX_SATS = 21e14
function sanitizeBal (b) {
  if (b == null || typeof b !== 'object' || Array.isArray(b)) return null
  if (!Number.isSafeInteger(b.sats) || b.sats < 0 || b.sats > MAX_SATS) return null
  if (!Number.isSafeInteger(b.at) || b.at <= 0 || b.at > 8.64e15) return null
  return { sats: b.sats, at: b.at }
}
const SWAP_STR = ['id', 'from', 'to', 'payin', 'extraId', 'payout', 'refund', 'own', 'status', 'depositTxid']
function sanitizeSwaps (list) {
  if (!Array.isArray(list)) throw bad('USERDATA_INVALID')
  const seen = new Set(); const out = []
  for (const x of list) {
    if (!x || typeof x !== 'object' || Array.isArray(x)) continue
    const id = typeof x.id === 'string' && /^[A-Za-z0-9_-]{1,40}$/.test(x.id) ? x.id : ''
    if (!id || seen.has(id)) continue
    seen.add(id)
    const e = {}
    for (const k of SWAP_STR) if (typeof x[k] === 'string') e[k] = x[k].replace(/[\u0000-\u001f\u007f-\u009f]/g, '').slice(0, 300)
    e.id = id
    for (const k of ['created', 'updated']) { const v = int(x[k]); if (v !== undefined) e[k] = v }
    for (const k of ['fromAmount', 'toAmount']) if (typeof x[k] === 'number' && Number.isFinite(x[k]) && Math.abs(x[k]) < 1e15) e[k] = x[k]
    if (x.demo === true) e.demo = true
    if (x.provider === 'changenow' || x.provider === 'exolix') e.provider = x.provider // r9: Anbieter des Auftrags (Status-Abfrage)
    out.push(e)
    if (out.length >= LIMITS.swaps) break
  }
  return out
}

function createStore (opts) {
  const dir = (opts && opts.dir) || DEFAULT_DIR
  const isValidAddr = (opts && opts.isValidAddress) || function () { return false }

  function ensure (p) { if (!fs.existsSync(p)) fs.mkdirSync(p, { recursive: true, mode: 0o700 }); try { fs.chmodSync(p, 0o700) } catch (e) { /* egal */ } }
  function fileOf (net, id) { return path.join(dir, netOf(net), safeId(id) + '.json') }
  function aad (net, id) { return Buffer.from('kallubi-userdata-v1|' + netOf(net) + '|' + id) }
  function need (sess) {
    if (!sess || !sess.id || !Buffer.isBuffer(sess.dataKey) || sess.dataKey.length !== 32) throw bad('Locked')
    safeId(sess.id)
    return { id: sess.id, net: netOf(sess.network), key: sess.dataKey, address: sess.address }
  }
  function fileKey (master, salt, net, id) {
    return Buffer.from(crypto.hkdfSync('sha256', master, salt, Buffer.from('kallubi-userdata-file-v1|' + net + '|' + id), 32))
  }
  function sanitizeDoc (d, net) {
    const v = function (a) { return isValidAddr(a, net) }
    const out = {
      contacts: sanitizeContacts(d && d.contacts != null ? d.contacts : [], v),
      recent: sanitizeRecent(d && d.recent != null ? d.recent : [], v),
      swaps: sanitizeSwaps(d && d.swaps != null ? d.swaps : []),
      change: sanitizeChange(d && d.change)
    }
    const bal = sanitizeBal(d && d.bal) // Nachtrag 9: nur wenn vorhanden (Format alter Ablagen bleibt gleich)
    if (bal) out.bal = bal
    return out
  }
  function encrypt (s, doc) {
    const plain = Buffer.from(JSON.stringify(doc), 'utf8')
    if (plain.length > LIMITS.bytes) throw bad('USERDATA_TOO_BIG')
    const salt = crypto.randomBytes(16); const iv = crypto.randomBytes(12)
    const c = crypto.createCipheriv('aes-256-gcm', fileKey(s.key, salt, s.net, s.id), iv)
    c.setAAD(aad(s.net, s.id))
    const data = Buffer.concat([c.update(plain), c.final()])
    return { v: 1, salt: salt.toString('hex'), iv: iv.toString('hex'), tag: c.getAuthTag().toString('hex'), data: data.toString('hex') }
  }
  function hexLen (v, a, b) { return typeof v === 'string' && /^[0-9a-f]*$/i.test(v) && v.length % 2 === 0 && v.length >= a * 2 && v.length <= b * 2 }
  function decrypt (s, payload) {
    if (!payload || typeof payload !== 'object' || Array.isArray(payload) || payload.v !== 1 || !hexLen(payload.salt, 16, 16) || !hexLen(payload.iv, 12, 12) ||
        !hexLen(payload.tag, 16, 16) || !hexLen(payload.data, 1, LIMITS.bytes + 16)) throw bad('USERDATA_CORRUPT')
    try {
      const d = crypto.createDecipheriv('aes-256-gcm', fileKey(s.key, Buffer.from(payload.salt, 'hex'), s.net, s.id), Buffer.from(payload.iv, 'hex'), { authTagLength: 16 })
      d.setAAD(aad(s.net, s.id)); d.setAuthTag(Buffer.from(payload.tag, 'hex'))
      const plain = Buffer.concat([d.update(Buffer.from(payload.data, 'hex')), d.final()])
      const doc = JSON.parse(plain.toString('utf8'))
      if (!doc || typeof doc !== 'object' || Array.isArray(doc)) throw bad('USERDATA_CORRUPT')
      return sanitizeDoc(doc, s.net)
    } catch (e) { throw bad('USERDATA_CORRUPT') }
  }
  function quarantine (s, f) {
    const bin = path.join(dir, s.net, 'corrupt'); ensure(bin)
    const dest = path.join(bin, s.id + '-' + Date.now() + '-' + crypto.randomBytes(3).toString('hex') + '.json') // eindeutig: nie eine ältere Ablage überschreiben
    fs.renameSync(f, dest); try { fs.chmodSync(dest, 0o600) } catch (e) { /* egal */ }
    return dest
  }
  function atomicWrite (s, doc) {
    const f = fileOf(s.net, s.id); ensure(path.join(dir, s.net))
    const payload = encrypt(s, doc); const text = JSON.stringify(payload)
    const tmp = f + '.tmp'; let fd = null
    try {
      fd = fs.openSync(tmp, 'w', 0o600); fs.writeSync(fd, text)
      try { fs.fsyncSync(fd) } catch (e) { /* manche Dateisysteme */ }
      fs.closeSync(fd); fd = null
      // Rück-Prüfung: das Geschriebene muss mit dem Schlüssel aufgehen und denselben Inhalt haben
      const back = decrypt(s, JSON.parse(fs.readFileSync(tmp, 'utf8')))
      if (JSON.stringify(back) !== JSON.stringify(doc)) throw bad('USERDATA_VERIFY')
      fs.renameSync(tmp, f)
    } catch (e) {
      try { if (fd != null) fs.closeSync(fd) } catch (x) { /* egal */ }
      try { fs.unlinkSync(tmp) } catch (x) { /* egal */ }
      throw e.code && /^USERDATA_/.test(e.code) ? e : bad('USERDATA_IO')
    }
    try { fs.chmodSync(f, 0o600) } catch (e) { /* egal */ }
  }
  /** → { doc, status: 'ok' | 'new' | 'quarantined' }; wirft USERDATA_IO bei Lesefehler (dann nichts überschreiben). */
  function readDoc (s) {
    const f = fileOf(s.net, s.id)
    let text
    try { text = fs.readFileSync(f, 'utf8') } catch (e) {
      if (e && e.code === 'ENOENT') return { doc: { contacts: [], recent: [], swaps: [], change: {} }, status: 'new' }
      throw bad('USERDATA_IO')
    }
    try { return { doc: decrypt(s, JSON.parse(text)), status: 'ok' } } catch (e) {
      try { quarantine(s, f) } catch (x) { throw bad('USERDATA_IO') }
      return { doc: { contacts: [], recent: [], swaps: [], change: {} }, status: 'quarantined' }
    }
  }

  return {
    LIMITS: LIMITS,
    load: function (sess) { const s = need(sess); return readDoc(s) },
    /** Eine Liste ersetzen (das Fenster schickt die ganze Liste). */
    save: function (sess, kind, list) {
      const s = need(sess)
      if (KINDS.indexOf(kind) < 0) throw bad('USERDATA_INVALID')
      const cur = readDoc(s).doc
      const next = sanitizeDoc(Object.assign({}, cur, { [kind]: list }), s.net)
      atomicWrite(s, next)
      return next[kind]
    },
    /**
     * Einmalige Übernahme der alten Klartext-Daten (vom Fenster geliefert). Es wird ZUERST verschlüsselt geschrieben und zurückgelesen;
     * erst dann darf das Fenster den Klartext löschen. Tausch-Einträge: nur die dieser Wallet (own = Adresse).
     * → { ok: true, swapIds: [...] } – genau diese Einträge sind sicher übernommen.
     */
    migrate: function (sess, legacy) {
      const s = need(sess)
      legacy = legacy && typeof legacy === 'object' ? legacy : {}
      const cur = readDoc(s).doc
      const v = function (a) { return isValidAddr(a, s.net) }
      const lc = Array.isArray(legacy.contacts) ? sanitizeContacts(legacy.contacts, v) : []
      const lr = Array.isArray(legacy.recent) ? sanitizeRecent(legacy.recent, v) : []
      const mine = Array.isArray(legacy.swaps) ? sanitizeSwaps(legacy.swaps).filter(function (x) { return x.own === s.address }) : []
      const have = function (arr, key) { return new Set(arr.map(function (x) { return x[key] })) }
      const ca = have(cur.contacts, 'address'); const sa = have(cur.swaps, 'id')
      const next = {
        contacts: cur.contacts.concat(lc.filter(function (c) { return !ca.has(c.address) })).slice(0, LIMITS.contacts),
        recent: sanitizeRecent(cur.recent.concat(lr), v),
        swaps: cur.swaps.concat(mine.filter(function (x) { return !sa.has(x.id) })).slice(0, LIMITS.swaps),
        change: cur.change,
        bal: cur.bal
      }
      const final = sanitizeDoc(next, s.net)
      atomicWrite(s, final)
      // sicher übernommen = steht jetzt wirklich in der Datei
      const inSwaps = have(final.swaps, 'id')
      return { ok: true, swapIds: mine.filter(function (x) { return inSwaps.has(x.id) }).map(function (x) { return x.id }), contacts: final.contacts.length, recent: final.recent.length, swaps: final.swaps.length }
    },
    /** r8: gespeicherte Wechselgeld-Zähler dieser Wallet ({ Kettenkennung: nächster Index }). Wirft USERDATA_IO bei Lesefehler (dann nichts senden). */
    getChange: function (sess) { const s = need(sess); return Object.assign({}, readDoc(s).doc.change) },
    /** r8: Zähler einer Kette auf mindestens `next` setzen (nur ERHÖHEN, nie senken). Gibt den neuen Wert zurück. */
    bumpChange: function (sess, chainId, next) {
      const s = need(sess)
      if (typeof chainId !== 'string' || !/^[1-9A-HJ-NP-Za-km-z]{25,35}$/.test(chainId)) throw bad('USERDATA_INVALID')
      if (!Number.isSafeInteger(next) || next < 0 || next > CHANGE_MAX_INDEX) throw bad('USERDATA_INVALID')
      const cur = readDoc(s).doc
      const old = cur.change[chainId] || 0
      if (next <= old) return old
      const change = Object.assign({}, cur.change); change[chainId] = next
      atomicWrite(s, sanitizeDoc(Object.assign({}, cur, { change: change }), s.net))
      return next
    },
    /** Nachtrag 9: zuletzt vollständig geladenes Guthaben (nur Anzeige) – null wenn keins. */
    getBalance: function (sess) { const s = need(sess); return readDoc(s).doc.bal || null },
    /** Nachtrag 9: Guthaben merken (nur Hauptprozess, nach einem VOLLSTÄNDIGEN Abruf). */
    setBalance: function (sess, sats, at) {
      const s = need(sess)
      const b = sanitizeBal({ sats: sats, at: at })
      if (!b) throw bad('USERDATA_INVALID')
      const cur = readDoc(s).doc
      atomicWrite(s, sanitizeDoc(Object.assign({}, cur, { bal: b }), s.net))
      return b
    },
    /** Beim Löschen einer Wallet: ihre Ablage entfernen (die Wallet-Datei selbst landet wie bisher im Ordner „deleted“). */
    remove: function (net, id) {
      const f = fileOf(net, id)
      try { fs.unlinkSync(f); return true } catch (e) { return false }
    },
    _fileOf: fileOf
  }
}

module.exports = { createStore, masterKey, sanitizeChange, sanitizeBal, CHANGE_MAX_INDEX, sanitizeContacts, sanitizeRecent, sanitizeSwaps, LIMITS, KINDS }
