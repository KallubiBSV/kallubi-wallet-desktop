'use strict'
/**
 * Fiat-Kurs (nur Anzeige, nie Grundlage für Sat-Beträge beim Senden).
 * Gleiche Regeln wie Android src/services/fiat.ts:
 *   1. CoinGecko bitcoin-cash-sv in EUR und USD
 *   2. Rückfall: öffentlicher Datendienst, nur USD (EUR bleibt dann unbekannt)
 * RC2 (M2, 1.12.2026):
 *   - Plausibel ist nur ein Kurs von 0,50 bis 1 000 000 (pro BSV). Werte nur als echte Zahl oder reiner Zahlentext.
 *   - Beide Quellen werden gefragt. Weichen sie um mehr als 20 % ab → „Kurs unsicher“ (kein Kurs, keine Fiat-Anzeige).
 *   - Stimmen beide überein → checked: true. Nur dann darf ein Betrag in USD/EUR EINGEGEBEN werden (Anzeige „≈“ geht auch mit einer Quelle).
 */
const COINGECKO_URL = 'https://api.coingecko.com/api/v3/simple/price?ids=bitcoin-cash-sv&vs_currencies=eur,usd'
const MIN_RATE = 0.5
const MAX_RATE = 1e6
const MAX_DEVIATION = 0.2

/** Kurswert streng lesen: echte Zahl oder reiner Dezimaltext („45.12“) – nie true/null/[5]/„0x10“/„1e5“. */
function rateNum (v) {
  if (typeof v === 'number') return v
  if (typeof v === 'string' && /^\d{1,9}(\.\d{1,12})?$/.test(v.trim())) return Number(v.trim())
  return NaN
}
function okRate (n) { return Number.isFinite(n) && n >= MIN_RATE && n <= MAX_RATE }

function parseCoinGecko (data, now) {
  now = now || Date.now()
  const row = data && data['bitcoin-cash-sv']
  const eur = rateNum(row && row.eur)
  const usd = rateNum(row && row.usd)
  if (!okRate(eur) || !okRate(usd)) return null
  // Prüfung 2026-11: EUR und USD müssen zueinander passen (Kursverhältnis grob 0,6–1,4), sonst ist die Antwort kaputt/gefälscht
  const ratio = eur / usd
  if (!(ratio >= 0.6 && ratio <= 1.4)) return null
  return { EUR: eur, USD: usd, at: now, source: 'coingecko' }
}

/** Nur USD (Rückfall). EUR ist null. */
function parseWocUsd (data, now) {
  now = now || Date.now()
  const n = rateNum(data && typeof data === 'object' ? data.rate : data)
  if (!okRate(n)) return null
  return { EUR: null, USD: n, at: now, source: 'woc' }
}

/** Beide Ergebnisse zusammenführen (rein, getestet). Wirft „Kurs unsicher“ / „Kurs unbekannt“. */
function combinePrices (cg, woc) {
  if (cg && woc) {
    const dev = Math.abs(cg.USD - woc.USD) / woc.USD
    if (!(dev <= MAX_DEVIATION)) throw new Error('Kurs unsicher')
    return Object.assign({}, cg, { checked: true })
  }
  if (cg) return Object.assign({}, cg, { checked: false })
  if (woc) return Object.assign({}, woc, { checked: false })
  throw new Error('Kurs unbekannt')
}

/**
 * Kurse holen. `getJson(url)` kommt vom Aufrufer (Timeout/Limit wie bei den anderen Anfragen).
 * Wirft „Kurs unbekannt“, wenn beide Quellen scheitern, „Kurs unsicher“, wenn sie sich widersprechen.
 */
async function fetchPrices (getJson, wocExrateUrl) {
  const quiet = function (url) { return Promise.resolve().then(function () { return getJson(url) }).catch(function () { return null }) }
  const both = await Promise.all([quiet(COINGECKO_URL), wocExrateUrl ? quiet(wocExrateUrl) : Promise.resolve(null)])
  let cg = null
  let w = null
  try { cg = both[0] == null ? null : parseCoinGecko(both[0]) } catch (e) { cg = null }
  try { w = both[1] == null ? null : parseWocUsd(both[1]) } catch (e) { w = null }
  return combinePrices(cg, w)
}

module.exports = { COINGECKO_URL, MIN_RATE, MAX_RATE, MAX_DEVIATION, rateNum, parseCoinGecko, parseWocUsd, combinePrices, fetchPrices }
