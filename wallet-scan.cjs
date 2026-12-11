'use strict'
/**
 * Adress-Suche (Scan) für Seeds – echte Gap-Logik.
 *
 * - Es wird so lange weitergesucht, bis GAP unbenutzte Adressen in Folge kommen
 *   (Standard 20, siehe wallet-config.cjs; "Tiefensuche" 100/500/1000).
 *   Getrennt für Empfangs-Kette (/0/i) und Wechselgeld-Kette (/1/i).
 * - Nutzt Bulk-Abfragen (20 Adressen pro Anfrage, max. 3 parallel).
 * - Fehler werden NICHT als 0 verschluckt: Die Suche bricht mit Meldung ab.
 * (Gleiche Logik wie Android src/services/scan.ts)
 */
const cfg = require('./wallet-config.cjs')

/** Basis-Konto (ohne /Kette/Index) je Wallet-Vorlage. null = nur eine einzelne Adresse. */
function accountBaseForPreset (preset) {
  switch (String(preset || '').toLowerCase()) {
    case 'rock': return "m/0'"
    case 'centbee': return "m/44'/0/0"
    case 'ellipal':
    case 'electrum':
    case 'electrum236':
    case 'exodus':
    case 'relayx': return "m/44'/236'/0'"
    case 'simply':
    case 'simplycash': return "m/44'/145'/0'"
    case 'handcash':
    case 'kallubi': return null
    default: return "m/44'/0'/0'"
  }
}

/** Basis-Konto aus einem vollständigen Pfad (m/.../Kette/Index) ermitteln. */
function accountBaseFromPath (p) {
  const m = /^(m(?:\/\d+'?)*)\/[01]\/\d+$/.exec(String(p || ''))
  return m ? m[1] : null
}

/** Gap-Wert prüfen: erlaubt sind 20 (Standard) und die Tiefensuche-Werte. */
function normalizeGap (gap) {
  const g = Number(gap)
  if (!Number.isInteger(g) || g < 1) return cfg.GAP_LIMIT_RECEIVE
  return Math.min(g, cfg.MAX_SCAN_ADDRESSES)
}

/** Nur Standard (20) oder die Tiefensuche-Werte aus wallet-config.cjs zulassen. */
function allowedGap (gap) {
  if (gap == null || gap === '') return cfg.GAP_LIMIT_RECEIVE
  const g = Number(gap)
  if (g === cfg.GAP_LIMIT_RECEIVE || g === cfg.GAP_RESTORE || cfg.DEEP_SCAN_OPTIONS.indexOf(g) >= 0 || cfg.DEEP_RESTORE_OPTIONS.indexOf(g) >= 0) return g
  throw new Error('Ungültige Suchtiefe: ' + gap + ' (erlaubt: ' + [cfg.GAP_LIMIT_RECEIVE, cfg.GAP_RESTORE].concat(cfg.DEEP_SCAN_OPTIONS).join('/') + ')')
}

/**
 * Reine Gap-Logik (testbar ohne Netzwerk):
 * Läuft eine Kette ab, bis `gap` unbenutzte Adressen in Folge kommen.
 * derive(path) → address ; isUsed(addresses[]) → Promise<Map(address → txCount)>
 */
async function scanChain (derive, base, chain, gap, isUsed, max, onProgress, shouldStop) {
  // r23: nur die Centbee-Tiefensuche darf über 1000 hinaus (bis CENTBEE_DEEP_MAX); alle anderen Aufrufer geben MAX_SCAN_ADDRESSES mit
  const limit = Math.min(max || cfg.MAX_SCAN_ADDRESSES, cfg.CENTBEE_DEEP_MAX || cfg.MAX_SCAN_ADDRESSES)
  const hits = []
  let unused = 0
  let i = 0
  while (unused < gap && i < limit) {
    if (shouldStop && shouldStop()) { const e = new Error('SCAN_CANCELLED'); e.code = 'SCAN_CANCELLED'; throw e }
    const n = Math.min(cfg.WOC_BULK_MAX, limit - i)
    const batch = []
    for (let k = 0; k < n; k++) {
      const p = base + '/' + chain + '/' + (i + k)
      batch.push({ index: i + k, chain: chain, path: p, address: derive(p) })
    }
    const used = await isUsed(batch.map(function (b) { return b.address }))
    for (let k = 0; k < batch.length; k++) {
      if (unused >= gap) break
      // r22 (Vorschlag 7, Freigabe Kallubi): fehlt eine Adresse in der Antwort → Abbruch (nie als „unbenutzt“ werten) – wie Android scanStream
      if (!(used instanceof Map) || !used.has(batch[k].address)) throw new Error('Verlauf unbekannt (Antwort unvollständig)')
      const count = Number(used.get(batch[k].address)) || 0
      if (count > 0) {
        hits.push(Object.assign({}, batch[k], { txCount: count }))
        unused = 0
      } else {
        unused++
      }
    }
    i += n
    if (onProgress) onProgress(i)
  }
  return hits
}

/** Gap-Scan eines HD-Kontos (Empfang + Wechselgeld). Gibt nur BENUTZTE Adressen zurück. */
async function scanAccount (derive, base, gap, isUsed, onProgress) {
  const g = normalizeGap(gap)
  let a = 0
  let b = 0
  // Nachtrag 9: Empfangs- und Wechselgeld-Kette parallel (gleiches Ergebnis, Netz-Takt/Limit in wallet-chain.cjs)
  const both = await Promise.all([
    scanChain(derive, base, 0, g, isUsed, cfg.MAX_SCAN_ADDRESSES, function (n) { a = n; if (onProgress) onProgress(a + b) }),
    scanChain(derive, base, 1, Math.max(cfg.GAP_LIMIT_CHANGE, g), isUsed, cfg.MAX_SCAN_ADDRESSES, function (n) { b = n; if (onProgress) onProgress(a + b) })
  ])
  return both[0].concat(both[1])
}

/** Reine Entscheidungslogik für den Seed-Import. */
function chooseDerivation (bip44Used, kallubiUsed) {
  if (bip44Used && kallubiUsed) return 'both'
  if (kallubiUsed) return 'kallubi'
  if (bip44Used) return 'bip44'
  return 'none'
}

module.exports = {
  accountBaseForPreset,
  accountBaseFromPath,
  normalizeGap,
  allowedGap,
  scanChain,
  scanAccount,
  chooseDerivation,
  BIP44_ACCOUNT: "m/44'/0'/0'"
}
