'use strict'
/**
 * r20 (Härtung 29.11.2026): Roh-TX vom Server ERST über den Hash prüfen, DANN lesen.
 * Grund: der TX-Leser von @bsv/sdk 1.x prüft Längenangaben nicht – eine gefälschte Antwort mit
 * „100 Millionen Eingänge“ in 50 Byte ließ den Speicher volllaufen (Absturz des Hauptprozesses).
 * Eine Roh-TX, deren doppelter SHA-256 der angefragten txid entspricht, ist die echte, gültige TX –
 * eine präparierte kann diesen Hash nicht treffen.
 */
const { Hash, Transaction, Utils } = require('@bsv/sdk')

const MAX_RAW_HEX = 16 * 1024 * 1024 // 8 MB Antwort-Grenze von chain → höchstens 16 Mio. Hex-Zeichen

function txidOfRawHex (hex) {
  const s = typeof hex === 'string' ? hex.trim() : ''
  if (!s || s.length > MAX_RAW_HEX || s.length % 2 !== 0 || !/^[0-9a-fA-F]+$/.test(s)) throw new Error('Roh-TX ungültig')
  return Utils.toHex(Hash.hash256(Utils.toArray(s, 'hex')).reverse())
}

/**
 * Aufbau einer Roh-TX mit Grenzprüfung durchgehen (ohne SDK): jede Längenangabe muss in die Daten passen,
 * am Ende darf nichts übrig sein. Schützt Stellen, an denen keine txid zum Vergleich da ist
 * (z. B. signierte TX vom Offline-Gerät per QR). Wirft bei jedem Fehler.
 */
function assertTxShape (hex) {
  const s = typeof hex === 'string' ? hex.trim() : ''
  if (!s || s.length > MAX_RAW_HEX || s.length % 2 !== 0 || !/^[0-9a-fA-F]+$/.test(s)) throw new Error('Roh-TX ungültig')
  const n = s.length / 2
  let p = 0
  const need = (k) => { if (!(k >= 0) || p + k > n) throw new Error('Roh-TX ungültig (Länge)'); p += k }
  const byte = () => { need(1); return parseInt(s.substr((p - 1) * 2, 2), 16) }
  const varint = () => {
    const b = byte()
    if (b < 0xfd) return b
    const len = b === 0xfd ? 2 : b === 0xfe ? 4 : 8
    need(len)
    let v = 0
    for (let i = len - 1; i >= 0; i--) v = v * 256 + parseInt(s.substr((p - len + i) * 2, 2), 16)
    if (!Number.isSafeInteger(v)) throw new Error('Roh-TX ungültig (Länge)')
    return v
  }
  need(4) // Version
  const vin = varint()
  if (vin * 41 > n - p) throw new Error('Roh-TX ungültig (Eingänge)')
  for (let i = 0; i < vin; i++) { need(36); need(varint()); need(4) }
  const vout = varint()
  if (vout * 9 > n - p) throw new Error('Roh-TX ungültig (Ausgänge)')
  for (let i = 0; i < vout; i++) { need(8); need(varint()) }
  need(4) // nLockTime
  if (p !== n) throw new Error('Roh-TX ungültig (Restdaten)')
  return n
}

/** Roh-TX lesen, NUR wenn sie zur erwarteten txid gehört. Wirft sonst, ohne zu parsen. */
function txFromVerifiedHex (hex, txid) {
  const want = String(txid || '').toLowerCase()
  if (!/^[0-9a-f]{64}$/.test(want)) throw new Error('txid ungültig')
  if (txidOfRawHex(hex) !== want) throw new Error('Quell-TX passt nicht zur txid')
  assertTxShape(hex)
  return Transaction.fromHex(String(hex).trim())
}

/** Roh-TX ohne txid-Vergleich lesen (eigene oder vom Offline-Gerät): erst Aufbau prüfen, dann SDK. */
function txFromCheckedHex (hex) {
  assertTxShape(hex)
  return Transaction.fromHex(String(hex).trim())
}

module.exports = { txidOfRawHex, txFromVerifiedHex, txFromCheckedHex, assertTxShape, MAX_RAW_HEX }
