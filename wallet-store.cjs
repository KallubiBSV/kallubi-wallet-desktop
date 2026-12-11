const userdata = require('./wallet-userdata.cjs')
const fs = require('fs')
const path = require('path')
const os = require('os')
const crypto = require('crypto')
const bip39 = require('bip39')
const { PrivateKey } = require('@bsv/sdk')
const deriveMod = require('./wallet-derive.cjs')
const cleanText = require('./ui-helpers.js').cleanText // r6 (Runde 2): fremde Namen von Steuer-/Bidi-/Nullbreit-Zeichen befreien

const DATA_ROOT = path.join(os.homedir(), '.kallubi-bsv-wallet')
const WALLETS_ROOT = path.join(DATA_ROOT, 'wallets')

function ensureDir(p) {
  if (!fs.existsSync(p)) fs.mkdirSync(p, { recursive: true, mode: 0o700 })
  try { fs.chmodSync(p, 0o700) } catch (e) {}
}
/**
 * Atomar schreiben (Temp-Datei → fsync → optional Rück-Prüfung → Umbenennen). `check(textVonDerPlatte)` darf werfen:
 * dann wird die Temp-Datei gelöscht und die bisherige Datei bleibt UNBERÜHRT (kein Wallet geht durch einen Schreibfehler verloren).
 */
function writeSecure(file, text, check) {
  const tmp = file + '.tmp'
  let fd = null
  try {
    fd = fs.openSync(tmp, 'w', 0o600)
    fs.writeSync(fd, text)
    try { fs.fsyncSync(fd) } catch (e) { /* manche Dateisysteme */ }
    fs.closeSync(fd); fd = null
    if (typeof check === 'function') check(fs.readFileSync(tmp, 'utf8'))
    fs.renameSync(tmp, file)
  } catch (e) {
    try { if (fd != null) fs.closeSync(fd) } catch (x) {}
    try { fs.unlinkSync(tmp) } catch (x) {}
    throw e
  }
  try { fs.chmodSync(file, 0o600) } catch (e) {}
  try { const dfd = fs.openSync(path.dirname(file), 'r'); try { fs.fsyncSync(dfd) } catch (x) {} fs.closeSync(dfd) } catch (e) { /* Windows */ }
}
/** Rück-Prüfung für Wallet-Dateien: das Geschriebene muss mit dem Passwort wieder aufgehen und denselben Inhalt haben. */
function verifierFor(password, expectInner) {
  return function (text) {
    let back
    try { back = decryptJson(JSON.parse(text), password) } catch (e) { throw new Error('WRITE_VERIFY_FAILED') }
    if (expectInner && JSON.stringify(back) !== JSON.stringify(expectInner)) throw new Error('WRITE_VERIFY_FAILED')
  }
}
function netKey(network) {
  return network === 'main' ? 'main' : 'test'
}
function networkDir(network) {
  const dir = path.join(WALLETS_ROOT, netKey(network))
  ensureDir(dir)
  return dir
}
function indexFile(network) {
  return path.join(networkDir(network), 'index.json')
}
function walletFile(network, id) {
  // r5: nur einfache IDs (keine Pfad-Tricks wie ../)
  if (!/^[A-Za-z0-9_-]{1,80}$/.test(String(id))) throw new Error('Wallet not found')
  return path.join(networkDir(network), id + '.enc.json')
}
function readIndex(network) {
  const f = indexFile(network)
  if (!fs.existsSync(f)) return []
  // r6 (Runde 2): beschädigte Liste NIE als „leer“ lesen – sonst würde das nächste Anlegen/Löschen die ganze Liste überschreiben
  // (wie Android: kaputte Wallet-Datei überschrieb alte Wallets). Die Wallet-Dateien selbst bleiben unberührt.
  let data
  try { data = JSON.parse(fs.readFileSync(f, 'utf8')) } catch (e) { const x = new Error('INDEX_CORRUPT'); x.code = 'INDEX_CORRUPT'; throw x }
  const list = Array.isArray(data) ? data : (data && Array.isArray(data.wallets) ? data.wallets : null)
  if (!list || !list.every(function (w) { return w && typeof w === 'object' && /^[A-Za-z0-9_-]{1,80}$/.test(String(w.id)) })) { const x = new Error('INDEX_CORRUPT'); x.code = 'INDEX_CORRUPT'; throw x }
  return list
}
function writeIndex(network, list) {
  ensureDir(networkDir(network))
  writeSecure(indexFile(network), JSON.stringify(list, null, 2))
}

function addressFromPriv(priv, network) {
  try {
    return String(priv.toPublicKey().toAddress(network === 'main' ? 'mainnet' : 'testnet'))
  } catch (e) {
    return String(priv.toPublicKey().toAddress())
  }
}

/** mode: 'kallubi' | 'bip44', path z.B. m/44'/0'/0'/0/0 */
function deriveKey(mnemonic, passphrase, network, mode, derivPath) {
  if (mode !== 'bip44' && mode !== 'kallubi') throw new Error('Ableitung fehlt (bip44 oder kallubi)')
  const m = mode
  const p = m === 'bip44' ? (derivPath || deriveMod.DEFAULT_PATH) : 'kallubi'
  if (m === 'bip44' && !/^m(\/\d+'?)+$/.test(p)) throw new Error('Ungültiger Pfad: ' + p)
  const d = deriveMod.derive(mnemonic, passphrase || '', network, m, p)
  return {
    priv: d.priv,
    address: d.address,
    derivationMode: d.mode,
    derivationPath: d.path,
    mnemonic: mnemonic || '',
    passphrase: passphrase || ''
  }
}

/*
 * r6: Format-Versionen der verschlüsselten Datei (scrypt + AES-256-GCM, Felder hex):
 *   v1 = scrypt N=16384 (alte Desktop-Dateien)           – nur Lesen
 *   v2 = scrypt N=32768, r=8, p=1                         – Standard beim Schreiben (Android r4 kann genau das lesen)
 *   v3 = Parameter stehen in der Datei: kdf:{name:'scrypt',N,r,p}; streng begrenzt (N 2^14..2^17, r=8, p=1) – Lesen bereit,
 *        Schreiben erst, wenn Android v3 liest (sonst wäre die Sicherung auf dem Handy nicht importierbar).
 */
const WRITE_VERSION = 2
const MIN_NEW_PASSWORD = 12
const SCRYPT_N_MIN = 1 << 14
const SCRYPT_N_MAX = 1 << 17 // 128 MB bei r=8 – mehr akzeptieren wir aus fremden Dateien nicht (Speicherbombe)
function scryptParams(payload) {
  const v = Number(payload && payload.v) || 1
  if (v === 1) return { N: 16384, r: 8, p: 1 }
  if (v === 2) return { N: 32768, r: 8, p: 1 }
  if (v === 3) {
    const k = payload.kdf
    if (!k || k.name !== 'scrypt' || !Number.isInteger(k.N) || (k.N & (k.N - 1)) !== 0 || k.N < SCRYPT_N_MIN || k.N > SCRYPT_N_MAX || k.r !== 8 || k.p !== 1) throw new Error('IMPORT_FORMAT')
    return { N: k.N, r: 8, p: 1 }
  }
  throw new Error('IMPORT_FORMAT')
}
function scryptKey(password, salt, params) {
  return crypto.scryptSync(password, salt, 32, { N: params.N, r: params.r, p: params.p, maxmem: 256 * 1024 * 1024 })
}
function checkNewPassword(password) {
  if (typeof password !== 'string' || !password) throw new Error('PASSWORD_MISSING')
  if ([...password].length < MIN_NEW_PASSWORD) throw new Error('Password min. 12')
}
function encryptJson(obj, password) {
  const salt = crypto.randomBytes(16)
  const iv = crypto.randomBytes(12)
  const key = scryptKey(password, salt, scryptParams({ v: WRITE_VERSION }))
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv)
  const plain = Buffer.from(JSON.stringify(obj), 'utf8')
  const enc = Buffer.concat([cipher.update(plain), cipher.final()])
  const tag = cipher.getAuthTag()
  key.fill(0); plain.fill(0) // r10: Schlüssel- und Klartext-Puffer sofort überschreiben (Buffer lassen sich – anders als JS-Strings – wirklich nullen)
  return {
    v: WRITE_VERSION,
    salt: salt.toString('hex'),
    iv: iv.toString('hex'),
    tag: tag.toString('hex'),
    data: enc.toString('hex')
  }
}
/** r6 (Runde 2): streng wie Android – Salz 16 Byte, IV 12 Byte, Tag 16 Byte, Daten 1 Byte…1 MB, alles gerades Hex; sonst IMPORT_FORMAT. */
function assertPayloadShape(payload) {
  const hexLen = function (v, minB, maxB) {
    return typeof v === 'string' && /^[0-9a-fA-F]*$/.test(v) && v.length % 2 === 0 && v.length >= minB * 2 && v.length <= maxB * 2
  }
  if (!payload || typeof payload !== 'object' || Array.isArray(payload) || !hexLen(payload.salt, 16, 16) || !hexLen(payload.iv, 12, 12) ||
      !hexLen(payload.tag, 16, 16) || !hexLen(payload.data, 1, 1024 * 1024)) throw new Error('IMPORT_FORMAT')
}
function decryptJson(payload, password) {
  assertPayloadShape(payload)
  const params = scryptParams(payload)
  const salt = Buffer.from(payload.salt, 'hex')
  const iv = Buffer.from(payload.iv, 'hex')
  const tag = Buffer.from(payload.tag, 'hex')
  const data = Buffer.from(payload.data, 'hex')
  const key = scryptKey(password, salt, params)
  const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv, { authTagLength: 16 }) // Vollprüfung: Tag-Länge fest (zusätzlich zur Formprüfung)
  decipher.setAuthTag(tag)
  let plain
  try { plain = Buffer.concat([decipher.update(data), decipher.final()]) } finally { key.fill(0) } // r10: auch bei falschem Passwort
  try { return JSON.parse(plain.toString('utf8')) } finally { plain.fill(0) }
}

function listWallets(network) {
  return readIndex(network).map(function (w) {
    return {
      id: w.id,
      name: w.name,
      note: w.note || '',
      address: w.address,
      hasPassphrase: !!w.hasPassphrase,
      network: netKey(network),
      derivationMode: w.derivationMode || 'kallubi',
      derivationPath: w.derivationPath || 'kallubi'
    }
  })
}

function generateNewSeedWallet(passphrase, network, mode, derivPath, words) {
  const bits = Number(words) === 24 ? 256 : 128
  const mnemonic = bip39.generateMnemonic(bits)
  // Neu: Standard für neue Wallets ist BIP44 m/44'/0'/0'/0/0 (vorher: Kallubi-Modus)
  const d = deriveKey(mnemonic, passphrase || '', network, mode || 'bip44', derivPath)
  return {
    mnemonic: mnemonic,
    address: d.address,
    priv: d.priv,
    derivationMode: d.derivationMode,
    derivationPath: d.derivationPath
  }
}

/** r5 (#16): Gibt es diese Adresse schon in der Liste? → Name der vorhandenen Wallet, sonst null */
function findByAddress(address, network) {
  const hit = readIndex(network).find(function (w) { return w.address === address })
  return hit ? (hit.name || hit.id) : null
}
function duplicateError(name) {
  const e = new Error('WALLET_EXISTS: ' + name)
  e.code = 'WALLET_EXISTS'
  return e
}

function saveNewWallet(name, password, mnemonic, passphrase, network, mode, derivPath, opts) {
  name = cleanText(name, 80)
  if (!name) throw new Error('NAME_MISSING')
  if (!password) throw new Error('PASSWORD_MISSING')
  if (!mnemonic) throw new Error('SEED_EMPTY')
  if (!(opts && opts.legacyPassword)) checkNewPassword(password) // r6: nur beim Import alter Sicherungen darf das Passwort kürzer sein
  else if (!password) throw new Error('PASSWORD_MISSING')
  const words = deriveMod.normalizeMnemonic(mnemonic)
  if (!deriveMod.isValidSecret(words)) throw new Error('Invalid mnemonic')
  const d = deriveKey(words, passphrase || '', network, mode || 'bip44', derivPath)
  const dup = findByAddress(d.address, network)
  if (dup) throw duplicateError(dup)
  const id = 'w_' + Date.now().toString(36) + '_' + crypto.randomBytes(3).toString('hex')
  const innerNew = {
    mnemonic: words,
    passphrase: passphrase || '',
    wif: d.priv.toWif(),
    address: d.address,
    network: netKey(network),
    derivationMode: d.derivationMode,
    derivationPath: d.derivationPath
  }
  const payload = encryptJson(innerNew, password)
  writeSecure(walletFile(network, id), JSON.stringify(payload, null, 2), verifierFor(password, innerNew))
  const list = readIndex(network)
  list.push({
    id: id,
    name: name,
    note: '',
    address: d.address,
    hasPassphrase: !!(passphrase && String(passphrase).length),
    derivationMode: d.derivationMode,
    derivationPath: d.derivationPath,
    createdAt: new Date().toISOString()
  })
  writeIndex(network, list)
  return {
    id: id,
    name: name,
    address: d.address,
    priv: d.priv,
    network: netKey(network),
    derivationMode: d.derivationMode,
    derivationPath: d.derivationPath
  }
}

/**
 * r6: alte Datei (v1, N=16384) beim erfolgreichen Entsperren auf das aktuelle Format umschlüsseln – gleiches Passwort.
 * Sicher: erst neue Datei schreiben (tmp), zurücklesen + entschlüsseln + vergleichen, DANN erst ersetzen. Fehler hier brechen das Entsperren nie ab.
 */
function upgradeFileIfOld(file, payload, inner, password) {
  try {
    if ((Number(payload && payload.v) || 1) >= WRITE_VERSION) return false
    const enc = encryptJson(inner, password)
    const back = decryptJson(JSON.parse(JSON.stringify(enc)), password)
    if (JSON.stringify(back) !== JSON.stringify(inner)) return false
    writeSecure(file, JSON.stringify(enc, null, 2), verifierFor(password, inner))
    return true
  } catch (e) { return false }
}


/**
 * r6 (Runde 2, wie Android assertRecordMatchesSecret): der entschlüsselte Datensatz muss zu seinem Schlüssel passen.
 * Adresse = Ableitung(Seed, Pfad, Passphrase, Netz) bzw. Adresse(WIF); bei HD-Zeilen passt jede WIF zu ihrer Adresse. Sonst RECORD_MISMATCH
 * (kein Entsperren, nichts wird angezeigt oder gesendet – aus der Sicherung wiederherstellen).
 */
function assertRecordMatchesSecret(inner, network, metaMode, metaPath) {
  const bad = function () { const e = new Error('RECORD_MISMATCH'); e.code = 'RECORD_MISMATCH'; return e }
  const net = netKey(network)
  try {
    if (!inner || typeof inner !== 'object') throw bad()
    if (inner.network && netKey(inner.network) !== net) throw bad()
    const priv = PrivateKey.fromWif(inner.wif)
    const a0 = addressFromPriv(priv, net)
    const hd = inner.hd && Array.isArray(inner.hd.addresses) ? inner.hd : null
    if (inner.mnemonic) {
      const mode = inner.derivationMode || metaMode || 'kallubi'
      if (mode !== 'wif') {
        const words = deriveMod.normalizeMnemonic(inner.mnemonic)
        if (!deriveMod.isValidSecret(words)) throw bad()
        const d = deriveKey(words, inner.passphrase || '', net, mode, mode === 'bip44' ? (inner.derivationPath || metaPath) : undefined)
        if (d.address !== a0) throw bad()
      }
    }
    if (!hd) {
      if (inner.address && inner.address !== a0) throw bad()
    } else {
      hd.addresses.forEach(function (r) {
        if (!r || typeof r.address !== 'string') throw bad()
        if (r.wif && addressFromPriv(PrivateKey.fromWif(r.wif), net) !== r.address) throw bad()
      })
      // r13 (Folgefund aus den Regressionstests): JEDE HD-Zeile mit Guthaben und Schlüssel (sie kann zum Signieren dienen) muss belegbar zum Seed
      // gehören. Vorher wurden nur die ersten 5 geprüft, und nur bei einem m/-Pfad – eine Zeile mit anderem Pfadtext rutschte durch.
      const funded = hd.addresses.filter(function (r) { return (Number(r.total) || 0) > 0 && r.wif })
      funded.forEach(function (r) {
        if (inner.mnemonic && (inner.derivationMode || metaMode || 'kallubi') !== 'wif') {
          const p = String(r.path || '')
          let a
          if (p === 'kallubi') a = deriveMod.deriveKallubi(deriveMod.normalizeMnemonic(inner.mnemonic), inner.passphrase || '', net).address
          else if (/^m(\/\d+'?)*$/.test(p)) a = deriveMod.deriveBip32(deriveMod.normalizeMnemonic(inner.mnemonic), inner.passphrase || '', p, net).address
          else throw bad() // Pfad nicht ableitbar → nicht belegbar
          if (a !== r.address) throw bad()
        } else if (r.wif !== inner.wif) {
          throw bad() // Schlüssel-Wallet ohne Seed: HD-Zeilen mit Guthaben dürfen nur denselben Schlüssel tragen
        }
      })
    }
  } catch (e) {
    if (e && e.code === 'RECORD_MISMATCH') throw e
    throw bad()
  }
}

/** r6: Passwort der Wallet prüfen (entschlüsselt die Datei wirklich). Gibt nichts Geheimes zurück. */
function verifyPassword(id, password, network) {
  const f = walletFile(network, id)
  if (!fs.existsSync(f)) throw new Error('Wallet not found')
  if (typeof password !== 'string' || !password) throw new Error('PASSWORD_MISSING')
  let inner
  try {
    inner = decryptJson(JSON.parse(fs.readFileSync(f, 'utf8')), password)
  } catch (e) {
    if (e && e.message === 'IMPORT_FORMAT') throw new Error('IMPORT_FORMAT')
    throw new Error('Wrong password')
  }
  assertRecordMatchesSecret(inner, network)
  return true
}

/** r6: Passwort ändern (altes prüfen, neues mind. 12 Zeichen); schreibt erst nach erfolgreichem Rück-Test. */
function changePassword(id, oldPassword, newPassword, network) {
  const f = walletFile(network, id)
  if (!fs.existsSync(f)) throw new Error('Wallet not found')
  checkNewPassword(newPassword)
  let inner
  try { inner = decryptJson(JSON.parse(fs.readFileSync(f, 'utf8')), oldPassword) } catch (e) { throw new Error('Wrong password') }
  const enc = encryptJson(inner, newPassword)
  const back = decryptJson(JSON.parse(JSON.stringify(enc)), newPassword)
  if (JSON.stringify(back) !== JSON.stringify(inner)) throw new Error('Interner Fehler – Passwort nicht geändert')
  writeSecure(f, JSON.stringify(enc, null, 2), verifierFor(newPassword, inner))
  return true
}

function unlockWallet(id, password, network) {
  const f = walletFile(network, id)
  if (!fs.existsSync(f)) throw new Error('Wallet not found')
  const payload = JSON.parse(fs.readFileSync(f, 'utf8'))
  let inner
  try {
    inner = decryptJson(payload, password)
  } catch (e) {
    if (e && e.message === 'IMPORT_FORMAT') throw new Error('IMPORT_FORMAT')
    throw new Error('Wrong password')
  }
  const metaIdx = readIndex(network).find(function (w) { return w.id === id })
  assertRecordMatchesSecret(inner, network, metaIdx && metaIdx.derivationMode, metaIdx && metaIdx.derivationPath)
  upgradeFileIfOld(f, payload, inner, password)
  const hd = inner.hd && Array.isArray(inner.hd.addresses) ? inner.hd : null
  const funded = hd ? hd.addresses.filter(function (r) { return (Number(r.total) || 0) > 0 && r.wif }) : []
  const priv = PrivateKey.fromWif((funded[0] && funded[0].wif) || inner.wif)
  const address = (funded[0] && funded[0].address) || addressFromPriv(priv, network)
  const meta = metaIdx
  // Die Anzeige-Liste (Klartext, nicht authentifiziert) wird an die geprüfte Adresse angeglichen – eine veränderte Liste kann keine fremde Adresse zeigen.
  if (meta && meta.address !== address) {
    try { const list = readIndex(network); const i = list.findIndex(function (w) { return w.id === id }); if (i >= 0) { list[i].address = address; writeIndex(network, list) } } catch (e) { /* Anzeige bleibt die geprüfte Adresse */ }
  }
  return {
    id: id,
    name: (meta && meta.name) || id,
    note: (meta && meta.note) || '',
    address: address,
    priv: priv,
    network: netKey(network),
    mnemonic: inner.mnemonic || '',
    passphrase: inner.passphrase || '',
    derivationMode: inner.derivationMode || (meta && meta.derivationMode) || 'kallubi',
    derivationPath: inner.derivationPath || (meta && meta.derivationPath) || 'kallubi',
    hd: hd,
    hdAddresses: funded,
    dataKey: userdata.masterKey(inner) // r7: Schlüssel der verschlüsselten Nutzerdaten (nur im Hauptprozess, wird beim Sperren überschrieben)
  }
}

function restoreFromMnemonic(name, password, mnemonic, passphrase, network, mode, derivPath) {
  const words = deriveMod.normalizeMnemonic(mnemonic)
  if (!deriveMod.isValidSecret(words)) throw new Error('Invalid mnemonic')
  // Beim Import muss die Ableitung feststehen (automatisch erkannt oder vom Nutzer gewählt)
  if (mode !== 'bip44' && mode !== 'kallubi') throw new Error('Ableitung fehlt – bitte „Automatisch erkennen“ oder BIP44/Kallubi wählen')
  return saveNewWallet(
    name,
    password,
    words,
    passphrase || '',
    network,
    mode,
    derivPath
  )
}

/** Auto-Scan: getBalanceFn von wallet-core übergeben */

function satsFromBal(b) {
  if (typeof b === 'number') return b
  if (!b || typeof b !== 'object') return 0
  return (Number(b.confirmed) || 0) + (Number(b.unconfirmed) || 0)
}
async function scanMnemonic(mnemonic, passphrase, network, getBalanceFn) {
  return deriveMod.autoScan(mnemonic, passphrase || '', network, getBalanceFn)
}

function revealMnemonic(id, password, network) {
  const f = walletFile(network, id)
  if (!fs.existsSync(f)) throw new Error('Wallet not found')
  const payload = JSON.parse(fs.readFileSync(f, 'utf8'))
  let inner
  try {
    inner = decryptJson(payload, password)
  } catch (e) {
    throw new Error('Wrong password')
  }
  if (!inner.mnemonic) throw new Error('No seed in this wallet')
  // r23: ElectrumSV-Seed nur als Wörter zeigen (ohne internes „electrum:“); beim Wiederherstellen wird er wieder automatisch erkannt
  return deriveMod.isElectrumSecret(inner.mnemonic) ? deriveMod.electrumWords(inner.mnemonic) : inner.mnemonic
}

function updateWalletMeta(id, patch, network) {
  const list = readIndex(network)
  const i = list.findIndex(function (w) { return w.id === id })
  if (i < 0) throw new Error('Wallet not found')
  if (patch.name != null) list[i].name = cleanText(patch.name, 80) || list[i].name
  if (patch.note != null) list[i].note = cleanText(patch.note, 500)
  writeIndex(network, list)
  return list[i]
}

function deleteWallet(id, password, network) {
  unlockWallet(id, password, network)
  const f = walletFile(network, id)
  // r5: nichts endgültig löschen – verschlüsselte Datei in den Ordner „deleted“ verschieben (bleibt 0600, nur mit Passwort lesbar)
  if (fs.existsSync(f)) {
    const bin = path.join(networkDir(network), 'deleted')
    ensureDir(bin)
    const dest = path.join(bin, id + '-' + new Date().toISOString().replace(/[:.]/g, '-') + '.enc.json')
    fs.renameSync(f, dest)
    try { fs.chmodSync(dest, 0o600) } catch (e) {}
  }
  writeIndex(network, readIndex(network).filter(function (w) { return w.id !== id }))
  return true
}

ensureDir(WALLETS_ROOT)
ensureDir(path.join(WALLETS_ROOT, 'main'))
ensureDir(path.join(WALLETS_ROOT, 'test'))


/**
 * r13 (SEC-19): Ein eingegebenes WIF muss zum gewählten Netz passen (Versionsbyte 0x80 = Mainnet, 0xef = Testnet).
 * Das SDK liest jedes Versionsbyte, ohne Prüfung würde ein Testnet-Schlüssel stillschweigend als Mainnet-Wallet angelegt (und umgekehrt).
 * `network` leer = keine Netzprüfung (nur für Schlüssel aus eigenen, geprüften Sicherungen, die immer 0x80 tragen).
 */
function parsePrivKey(raw, network) {
  const t = String(raw || '').trim().replace(/\s+/g, '')
  if (!t) throw new Error('Empty key')
  if (/^[0-9a-fA-F]{64}$/.test(t)) {
    return require('@bsv/sdk').PrivateKey.fromHex(t.toLowerCase())
  }
  let priv
  try { priv = require('@bsv/sdk').PrivateKey.fromWif(t) } catch (e) { throw new Error('Not a WIF or 64-char hex key') }
  if (network) {
    const want = netKey(network) === 'main' ? 0x80 : 0xef
    let got = -1
    try { const r = require('@bsv/sdk').Utils.fromBase58Check(t); got = Array.isArray(r.prefix) ? r.prefix[0] : Number(r.prefix) } catch (e) { /* got bleibt -1 */ }
    if (got !== want) { const e = new Error('WIF_NETWORK: ' + (got === 0x80 ? 'main' : got === 0xef ? 'test' : 'unknown')); e.code = 'WIF_NETWORK'; throw e }
  }
  return priv
}
function importFromWif(name, password, rawKey, network, opts) {
  name = cleanText(name, 80)
  if (!name) throw new Error('NAME_MISSING')
  if (!password) throw new Error('PASSWORD_MISSING')
  if (!(opts && opts.legacyPassword)) checkNewPassword(password)
  else if (!password) throw new Error('PASSWORD_MISSING')
  const priv = parsePrivKey(rawKey, opts && opts.backupWif ? null : network) // r13: Benutzereingabe wird gegen das Netz geprüft
  const address = addressFromPriv(priv, network)
  const dup = findByAddress(address, network)
  if (dup) throw duplicateError(dup)
  const id = 'w_' + Date.now().toString(36) + '_' + crypto.randomBytes(3).toString('hex')
  const innerWif = {
    mnemonic: '',
    passphrase: '',
    wif: priv.toWif(),
    address: address,
    network: netKey(network),
    derivationMode: 'wif',
    derivationPath: 'wif'
  }
  const payload = encryptJson(innerWif, password)
  writeSecure(walletFile(network, id), JSON.stringify(payload, null, 2), verifierFor(password, innerWif))
  const list = readIndex(network)
  list.push({
    id: id,
    name: name,
    note: '',
    kind: 'wif',
    address: address,
    hasPassphrase: false,
    derivationMode: 'wif',
    derivationPath: 'wif',
    created: new Date().toISOString()
  })
  writeIndex(network, list)
  return { id: id, name: name, address: address, network: netKey(network) }
}


/**
 * r5 (#1, #2): Verschlüsselte Export-Datei sicher importieren.
 *  - ZUERST entschlüsseln und prüfen (Passwort, Inhalt, Netz) – vorher wird NICHTS geschrieben.
 *  - Immer eine NEUE eigene ID (die ID aus der Datei wird ignoriert → kein Pfad-Trick, kein Überschreiben).
 *  - Gleiche Wallet schon vorhanden → Abbruch mit Namen.
 *  - Datei + Listeneintrag mit Rechten 0600. Die verschlüsselten Daten werden 1:1 übernommen
 *    (Verschlüsselung unverändert, gleiches Passwort wie beim Export).
 */
function importEncryptedPayload(encObj, password, name, network, fileMeta) {
  if (!encObj || typeof encObj !== 'object' || typeof encObj.salt !== 'string' || typeof encObj.iv !== 'string' ||
      typeof encObj.tag !== 'string' || typeof encObj.data !== 'string') throw new Error('IMPORT_FORMAT')
  if (!/^[0-9a-f]+$/i.test(encObj.salt + encObj.iv + encObj.tag + encObj.data)) throw new Error('IMPORT_FORMAT')
  let inner
  // r21: eine kaputte/manipulierte Datei (z. B. scrypt-Parameter außerhalb der Grenzen) meldet „keine gültige Sicherung“, nicht „Falsches Passwort“
  // (sonst probiert man endlos Passwörter). Wie unlockWallet. Am Ablehnen selbst ändert sich nichts.
  try { inner = decryptJson(encObj, password) } catch (e) { if (e && e.message === 'IMPORT_FORMAT') throw new Error('IMPORT_FORMAT'); throw new Error('Wrong password') }
  if (!inner || (typeof inner.wif !== 'string' && typeof inner.mnemonic !== 'string')) throw new Error('IMPORT_FORMAT')
  const net = netKey(network)
  if (inner.network && netKey(inner.network) !== net) {
    const e = new Error('IMPORT_NETWORK: ' + netKey(inner.network)); e.code = 'IMPORT_NETWORK'; throw e
  }
  let priv
  try { priv = PrivateKey.fromWif(inner.wif) } catch (e) { throw new Error('IMPORT_FORMAT') }
  if (inner.mnemonic && !deriveMod.isValidSecret(inner.mnemonic)) throw new Error('IMPORT_FORMAT')
  const address = addressFromPriv(priv, net)
  try { assertRecordMatchesSecret(inner, net) } catch (e) { throw new Error('IMPORT_MISMATCH') } // r6 (Runde 2): Datei muss in sich stimmig sein (Seed ↔ Schlüssel ↔ Adresse)
  const dup = findByAddress(address, net)
  if (dup) throw duplicateError(dup)
  const id = 'w_' + Date.now().toString(36) + '_' + crypto.randomBytes(3).toString('hex')
  writeSecure(walletFile(net, id), JSON.stringify(encObj, null, 2), verifierFor(password, inner))
  const cleanName = cleanText(name || (fileMeta && fileMeta.name) || '', 60) || 'Import'
  const list = readIndex(net)
  list.push({
    id: id,
    name: cleanName,
    note: '',
    address: address,
    hasPassphrase: !!(inner.passphrase && String(inner.passphrase).length),
    derivationMode: inner.derivationMode || 'kallubi',
    derivationPath: inner.derivationPath || 'kallubi',
    createdAt: new Date().toISOString(),
    importedAt: new Date().toISOString()
  })
  writeIndex(net, list)
  return { id: id, name: cleanName, address: address, network: net }
}

/**
 * r6: Android-Sicherung (JSON mit encryptedMnemonic v2/v3/v4) importieren. Zwei Phasen: erst ALLE Einträge entschlüsseln und prüfen
 * (Adresse wird aus Seed/Schlüssel NEU berechnet und muss zur Datei passen, Netz muss stimmen), dann erst speichern.
 * Passwort der Datei wird für die neue Wallet-Datei übernommen (darf bei alten Sicherungen kürzer als 12 sein → Hinweis „Passwort ändern“ in der UI).
 * Rückgabe: { imported: [{id,name,address,network}], skipped: n }
 */
function importAndroidBackup(parsed, password, nameFallback, network) {
  const androidImp = require('./wallet-android-import.cjs')
  const net = netKey(network)
  const entries = androidImp.readAndroidEntries(parsed, password)
  const plan = []
  const seenAddr = new Set()
  let skipped = 0
  entries.forEach(function (e) {
    let address
    try {
      if (e.mode === 'wif') address = addressFromPriv(parsePrivKey(e.wif), net)
      else {
        const words = deriveMod.normalizeMnemonic(e.mnemonic)
        if (!deriveMod.isValidSecret(words)) throw new Error('IMPORT_FORMAT')
        address = deriveKey(words, e.passphrase, net, e.mode, e.mode === 'kallubi' ? undefined : e.path).address
        e.mnemonic = words
      }
    } catch (x) { throw new Error('IMPORT_FORMAT') }
    if (address !== e.address) {
      const other = net === 'main' ? 'test' : 'main'
      let otherAddr = null
      try {
        otherAddr = e.mode === 'wif' ? addressFromPriv(parsePrivKey(e.wif), other)
          : deriveKey(e.mnemonic, e.passphrase, other, e.mode, e.mode === 'kallubi' ? undefined : e.path).address
      } catch (x) { /* egal */ }
      if (otherAddr === e.address) { const er = new Error('IMPORT_NETWORK: ' + other); er.code = 'IMPORT_NETWORK'; throw er }
      throw new Error('IMPORT_MISMATCH')
    }
    if (seenAddr.has(address) || findByAddress(address, net)) { skipped++; return }
    seenAddr.add(address)
    plan.push({ e: e, address: address })
  })
  const imported = plan.map(function (it, i) {
    const e = it.e
    const nm = (cleanText(e.name || nameFallback || 'Android-Import', 56) || 'Android-Import') + (plan.length > 1 && !e.name ? ' ' + (i + 1) : '')
    const r = e.mode === 'wif'
      ? importFromWif(nm, password, e.wif, net, { legacyPassword: true, backupWif: true })
      : saveNewWallet(nm, password, e.mnemonic, e.passphrase, net, e.mode, e.mode === 'kallubi' ? undefined : e.path, { legacyPassword: true })
    return { id: r.id, name: r.name, address: r.address, network: r.network, knownPaths: Array.isArray(e.knownPaths) ? e.knownPaths : [] }
  })
  return { imported: imported, skipped: skipped, weakPassword: [...String(password)].length < MIN_NEW_PASSWORD }
}

function attachRockHd(id, password, network, hdRows) {
  const f = walletFile(network, id)
  if (!fs.existsSync(f)) throw new Error('Wallet not found')
  const payload = JSON.parse(fs.readFileSync(f, 'utf8'))
  let inner
  try { inner = decryptJson(payload, password) } catch (e) { throw new Error('Wrong password') }
  const rows = Array.isArray(hdRows) ? hdRows : []
  inner.hd = { scheme: 'hd-account', addresses: rows }
  const funded = rows.filter(function (r) { return (r.total || 0) > 0 })
  if (funded.length) inner.address = funded[0].address
  writeSecure(f, JSON.stringify(encryptJson(inner, password), null, 2), verifierFor(password, inner))
  const list = readIndex(network)
  const i = list.findIndex(function (w) { return w.id === id })
  if (i >= 0) {
    list[i].address = inner.address
    list[i].hdScheme = 'hd-account'
    writeIndex(network, list)
  }
  return inner.hd
}
function loadRockHd(id, password, network) {
  const f = walletFile(network, id)
  if (!fs.existsSync(f)) throw new Error('Wallet not found')
  const payload = JSON.parse(fs.readFileSync(f, 'utf8'))
  let inner
  try { inner = decryptJson(payload, password) } catch (e) { throw new Error('Wrong password') }
  return inner.hd || { scheme: '', addresses: [] }
}

module.exports = {
  importAndroidBackup,
  verifyPassword,
  changePassword,
  checkNewPassword,
  decryptJson,
  encryptJson,
  MIN_NEW_PASSWORD,
  WRITE_VERSION,
  importEncryptedPayload,
  findByAddress,
  importFromWif,
  listWallets,
  generateNewSeedWallet,
  saveNewWallet,
  unlockWallet,
  restoreFromMnemonic,
  scanMnemonic,
  revealMnemonic,
  updateWalletMeta,
  deleteWallet,
  attachRockHd,
  _writeSecure: writeSecure,
  _verifierFor: verifierFor,
  loadRockHd,
  DATA_ROOT,
  WALLETS_ROOT
}
