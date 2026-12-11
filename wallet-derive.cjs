'use strict'
const crypto = require('crypto')
const bip39 = require('bip39')
const { HDKey } = require('@scure/bip32')
const { PrivateKey } = require('@bsv/sdk')

/** Standard für NEUE Wallets: BIP44, erstes Empfangs-Konto (wie Android). */
const DEFAULT_PATH = "m/44'/0'/0'/0/0"

/** Seed-Wörter vereinheitlichen (Kleinbuchstaben, einfache Leerzeichen) – identisch zu Android normalizeMnemonic(). */
function normalizeMnemonic(words) {
  return String(words == null ? '' : words).trim().toLowerCase().replace(/\s+/g, ' ')
}

/**
 * r23 (Freigabe Kallubi 29.11. 12:48): ElectrumSV-„Standard“-Seeds (Seed-Version 01, kein BIP39).
 * Gespeichert wird das Geheimnis als „electrum:<wörter>“ – so weiß jede Ableitung, welche Seed-Rechnung gilt.
 * Rechnung wie ElectrumSV/Electrum mnemonic.py: PBKDF2-HMAC-SHA512(normalize(wörter), "electrum" + normalize(extra-wort), 2048, 64),
 * danach ganz normales BIP32 (Wurzel m, Empfang m/0/i, Wechselgeld m/1/i, komprimierte P2PKH-Adressen).
 * Gleiche Regel in Android src/services/electrum.ts (Paritätstest + offizielle Electrum-Testvektoren).
 */
const ELECTRUM_PREFIX = 'electrum:'
// Electrum normalize_text: NFKD, klein, Kombinationszeichen weg, Leerzeichen zusammenziehen, Leerzeichen zwischen CJK-Zeichen weg
const CJK = '\u1100-\u11ff\u2e80-\u2fdf\u2ff0-\u2fff\u3000-\u303f\u3040-\u309f\u30a0-\u30ff\u3100-\u312f\u3130-\u318f\u3190-\u31ef\u31f0-\u31ff\u3200-\u32ff\u3300-\u33ff\u3400-\u4dbf\u4e00-\u9fff\ua960-\ua97f\uac00-\ud7af\ud7b0-\ud7ff\uf900-\ufaff\ufe30-\ufe4f\uff00-\uffef'
const CJK_GAP = new RegExp('([' + CJK + ']) (?=[' + CJK + '])', 'g')
function electrumNormalize (text) {
  return String(text == null ? '' : text).normalize('NFKD').toLowerCase().replace(/\p{M}/gu, '').trim().split(/\s+/).join(' ').replace(CJK_GAP, '$1')
}
function electrumVersion (words) {
  const n = electrumNormalize(words)
  if (!n) return null
  const h = crypto.createHmac('sha512', 'Seed version').update(n, 'utf8').digest('hex')
  if (h.indexOf('01') === 0) return 'standard'
  if (h.indexOf('100') === 0) return 'segwit'
  if (h.indexOf('101') === 0 || h.indexOf('102') === 0) return '2fa'
  return null
}
function isElectrumSecret (mnemonic) { return normalizeMnemonic(mnemonic).indexOf(ELECTRUM_PREFIX) === 0 }
function electrumWords (mnemonic) { return normalizeMnemonic(mnemonic).slice(ELECTRUM_PREFIX.length).trim() }
function electrumSeed (words, passphrase) {
  return crypto.pbkdf2Sync(Buffer.from(electrumNormalize(words), 'utf8'), Buffer.from('electrum' + electrumNormalize(passphrase || ''), 'utf8'), 2048, 64, 'sha512')
}
/** Zentrale Seed-Rechnung: BIP39 (Salz "mnemonic") oder Electrum-Standard (Salz "electrum"), je nach gespeichertem Geheimnis. */
function seedOf (mnemonic, passphrase) {
  if (isElectrumSecret(mnemonic)) return electrumSeed(electrumWords(mnemonic), passphrase)
  return bip39.mnemonicToSeedSync(normalizeMnemonic(mnemonic), passphrase || '')
}
/** Gültiges gespeichertes Geheimnis? BIP39-Seed oder „electrum:“ + Electrum-Standard-Seed. */
function isValidSecret (mnemonic) {
  const n = normalizeMnemonic(mnemonic)
  if (isElectrumSecret(n)) return electrumVersion(electrumWords(n)) === 'standard'
  return bip39.validateMnemonic(n)
}

function netName(network) {
  return network === 'main' ? 'mainnet' : 'testnet'
}

/** Alte Kallubi-Ableitung (bestehende Wallets) */
function deriveKallubi(mnemonic, passphrase, network) {
  const seed = seedOf(mnemonic, passphrase)
  const hash = crypto.createHash('sha256').update(seed).digest('hex')
  const priv = PrivateKey.fromHex(hash)
  const address = String(priv.toPublicKey().toAddress(netName(network)))
  return { priv, address, path: 'kallubi', mode: 'kallubi' }
}

/** BIP32/BIP44 Path */
function deriveBip32(mnemonic, passphrase, path, network) {
  if (!path || path === 'kallubi') {
    return deriveKallubi(mnemonic, passphrase, network)
  }
  const seed = seedOf(mnemonic, passphrase)
  const root = HDKey.fromMasterSeed(seed)
  const child = root.derive(path)
  if (!child.privateKey) {
    throw new Error('Path liefert keinen Private Key: ' + path)
  }
  const hex = Buffer.from(child.privateKey).toString('hex')
  const priv = PrivateKey.fromHex(hex)
  const address = String(priv.toPublicKey().toAddress(netName(network)))
  return { priv, address, path, mode: 'bip44' }
}

/** Scan-Liste Modus 1 */
const SCAN_PATHS = [
  /* CENTI_BSV */
  "m/44'/0'/0'/0/0",
  "m/44'/0'/0'/0/1",
  "m/44'/0'/0'/0/2",
  "m/44'/0'/0'/0/3",
  "m/44'/0'/0'/0/4",
  "m/44'/0'/0'/0/5",
  "m/44'/0'/0'/0/6",
  "m/44'/0'/0'/0/7",
  "m/44'/0'/0'/0/8",
  "m/44'/0'/0'/0/9",
  "m/44'/0'/0'/0/10",
  "m/44'/0'/0'/0/11",
  "m/44'/0'/0'/0/12",
  "m/44'/0'/0'/0/13",
  "m/44'/0'/0'/0/14",
  "m/44'/0'/0'/0/15",
  "m/44'/0'/0'/0/16",
  "m/44'/0'/0'/0/17",
  "m/44'/0'/0'/0/18",
  "m/44'/0'/0'/0/19",
  "m/44'/0'/0'/0/20",
  "m/44'/0'/0'/0/21",
  "m/44'/0'/0'/0/22",
  "m/44'/0'/0'/0/23",
  "m/44'/0'/0'/0/24",
  "m/44'/0'/0'/0/25",
  "m/44'/0'/0'/0/26",
  "m/44'/0'/0'/0/27",
  "m/44'/0'/0'/0/28",
  "m/44'/0'/0'/0/29",
  /* END_CENTI */
  'kallubi',
  "m/44'/236'/0'/0/0",
  "m/44'/236'/0'/0/1",
  "m/44'/236'/0'/0/2",
  "m/44'/0'/0'/0'/0'",
  "m/44'/0'/0'",
  "m/44'/236'/0'",
  "m/0'/0'/0'",
  "m/0'/0/0",
  "m/0'/0/1",
  "m/44'/145'/0'/0/0",
  "m/44'/145'/0'/0/1",
  "m/44'/236'/0'/0/3",
  "m/44'/236'/0'/0/4",
  "m/44'/236'/0'/0/5",
  "m/44'/0'/1'/0/0",
  "m/44'/0'/0'/1/0"
]

function listScanPaths() {
  const seen = new Set()
  const out = []
  for (const p of SCAN_PATHS) {
    if (seen.has(p)) continue
    seen.add(p)
    out.push(p)
  }
  return out
}

function derive(mnemonic, passphrase, network, mode, path) {
  if (mode === 'bip44' || (path && path !== 'kallubi')) {
    return deriveBip32(mnemonic, passphrase, path || DEFAULT_PATH, network)
  }
  return deriveKallubi(mnemonic, passphrase, network)
}

/**
 * Auto-Scan: getBalanceFn(address, network) => { confirmed, unconfirmed }
 * Failed lookups set error and leave totals null — they are not treated as empty wallets.
 */
async function autoScan(mnemonic, passphrase, network, getBalanceFn) {
  const phrase = normalizeMnemonic(mnemonic)
  if (!isValidSecret(phrase)) {
    throw new Error('Invalid mnemonic')
  }
  const out = []
  const seen = new Set()
  for (const path of listScanPaths()) {
    let d
    try {
      d = path === 'kallubi'
        ? deriveKallubi(phrase, passphrase, network)
        : deriveBip32(phrase, passphrase, path, network)
    } catch (e) {
      out.push({
        path: path,
        mode: path === 'kallubi' ? 'kallubi' : 'bip44',
        address: '',
        confirmed: null,
        unconfirmed: null,
        total: null,
        error: (e && e.message) ? e.message : 'derive failed'
      })
      continue
    }
    if (seen.has(d.address)) continue
    seen.add(d.address)
    let confirmed = 0
    let unconfirmed = 0
    let error = ''
    if (typeof getBalanceFn === 'function') {
      try {
        const b = await getBalanceFn(d.address, network)
        confirmed = Number(b.confirmed || 0)
        unconfirmed = Number(b.unconfirmed || 0)
      } catch (e) {
        confirmed = null
        unconfirmed = null
        error = (e && e.message) ? e.message : 'balance lookup failed'
      }
    }
    out.push({
      path: d.path,
      mode: d.mode,
      address: d.address,
      confirmed: confirmed,
      unconfirmed: unconfirmed,
      total: error ? null : (Number(confirmed) + Number(unconfirmed)),
      error: error
    })
  }
  out.sort(function (a, b) {
    const ae = a.error ? 1 : 0
    const be = b.error ? 1 : 0
    if (ae !== be) return ae - be
    return (Number(b.total) || 0) - (Number(a.total) || 0)
  })
  return out
}

module.exports = {
  ELECTRUM_PREFIX,
  electrumNormalize,
  electrumVersion,
  electrumSeed,
  isElectrumSecret,
  electrumWords,
  seedOf,
  isValidSecret,
  DEFAULT_PATH,
  normalizeMnemonic,
  deriveKallubi,
  deriveBip32,
  derive,
  autoScan,
  listScanPaths,
  SCAN_PATHS
}
