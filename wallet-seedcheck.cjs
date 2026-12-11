'use strict'
/**
 * r5 (K3): Seed-Wörter prüfen, BEVOR irgendein Pfad gezeigt oder gesucht wird.
 * Ergebnis (keine Wörter im Ergebnis, nur Positionen):
 *   { ok, count, code, unknown:[Position ab 1], electrum:bool }
 * code: 'empty' | 'count' | 'unknown' | 'checksum' | 'electrum' | 'ok'
 * Nur Prüfung – die Ableitung/Verschlüsselung bleibt unverändert.
 */
const crypto = require('crypto')
const bip39 = require('bip39')
const derive = require('./wallet-derive.cjs')

const VALID_COUNTS = [12, 15, 18, 21, 24]
const WORDS = bip39.wordlists.english
const WORDSET = new Set(WORDS)

/** Electrum-eigener Seed? (Electrum/ElectrumSV: HMAC-SHA512("Seed version", Wörter) beginnt mit 01/100/101/102) */
function isElectrumSeed (normalized) {
  if (!normalized) return false
  return derive.electrumVersion(normalized) !== null
}

/**
 * r22 (Freigabe Kallubi 29.11. 11:00): nummerierte / mit Kommas getrennte Listen annehmen – GLEICHE Regel wie Android cleanSeedText():
 * „1. wort 2) wort, wort; …“ → „wort wort wort …“ (Ziffern mit . ) : und die Trennzeichen , ; : - – • * werden zu Leerzeichen).
 * Seed-Wörter enthalten nie Ziffern; die Prüfsumme schützt weiter vor Tippfehlern.
 */
function cleanSeedText (raw) {
  return derive.normalizeMnemonic(String(raw == null ? '' : raw).replace(/[0-9]+[.):]?/g, ' ').replace(/[,;:\-–•*]+/g, ' '))
}

/**
 * r23: Ergebnis zusätzlich mit seedType: 'bip39' | 'electrum' (ElectrumSV-Standard, Version 01) | 'both' (selten: beides gültig).
 * Electrum-Standard-Seeds sind jetzt wiederherstellbar (ok: true). Electrum-SegWit/2FA (100/101/102) bleiben 'electrum' + ok: false
 * (gibt es bei BSV nicht – wird erklärt, nicht still geöffnet).
 */
function checkSeed (raw) {
  const s = cleanSeedText(raw)
  if (!s) return { ok: false, count: 0, code: 'empty', unknown: [], electrum: false, seedType: null }
  const words = s.split(' ')
  const unknown = []
  words.forEach(function (w, i) { if (!WORDSET.has(w)) unknown.push(i + 1) })
  const countOk = VALID_COUNTS.indexOf(words.length) >= 0
  const bipOk = countOk && !unknown.length && bip39.validateMnemonic(s)
  const ev = unknown.length === 0 ? derive.electrumVersion(s) : null
  const elStd = ev === 'standard'
  // Electrum-Seeds sind meist KEINE gültigen BIP39-Seeds; alte können beides sein → dann beide Rechnungen durchsuchen
  const electrum = !bipOk && ev !== null
  let code = 'ok'
  if (bipOk || elStd) code = 'ok'
  else if (electrum) code = 'electrum'
  else if (unknown.length) code = 'unknown'
  else if (!countOk) code = 'count'
  else code = 'checksum'
  const seedType = bipOk && elStd ? 'both' : (bipOk ? 'bip39' : (elStd ? 'electrum' : null))
  return { ok: bipOk || elStd, count: words.length, code: code, unknown: unknown, electrum: electrum, electrumVersion: ev, seedType: seedType }
}

/**
 * Wirft mit deutschem Code-Text, wenn der Seed nicht gültig ist (für Main-Handler).
 * Standard: NUR BIP39 (neue Wallets, Speichern). opts.allowElectrum (Suche/Wiederherstellen): auch Electrum-Standard-Seeds.
 */
function assertSeed (raw, opts) {
  const r = checkSeed(raw)
  const ok = opts && opts.allowElectrum ? r.ok : (r.seedType === 'bip39' || r.seedType === 'both')
  if (!ok) {
    const code = r.ok ? 'ELECTRUM_NOT_HERE' : r.code.toUpperCase()
    const e = new Error('SEED_' + code)
    e.code = 'SEED_' + code
    throw e
  }
  return cleanSeedText(raw)
}

module.exports = { checkSeed, assertSeed, isElectrumSeed, cleanSeedText, VALID_COUNTS }
