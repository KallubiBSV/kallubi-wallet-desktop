'use strict'
/**
 * r22: Server-Limit (HTTP 429) beim Wiederherstellungs-Scan – GLEICHE Regel wie Android (src/services/rateLimit.ts).
 * Vorher: drei 429 hintereinander → Suche brach mit „HTTP 429“ ab. Jetzt: bei 429 länger warten (5 s, 15 s, 30 s) und neu versuchen;
 * erst danach Abbruch mit klarer Meldung RATE_LIMITED („bitte in einer Minute nochmal“). Andere Fehler werden NICHT wiederholt.
 * Fehler werden nie als „leer“ gewertet.
 */
const RATE_WAITS_MS = Object.freeze([5000, 15000, 30000])
function isRateLimit (e) { return /\b429\b/.test(String(e && e.message)) || (e && e.status === 429) }
function sleep (ms) { return new Promise(function (r) { setTimeout(r, ms) }) }
async function withRateRetry (fn, waits, onWait) {
  const w = Array.isArray(waits) ? waits : RATE_WAITS_MS
  for (let i = 0; ; i++) {
    try { return await fn() } catch (e) {
      if (!isRateLimit(e)) throw e
      if (i >= w.length) { const er = new Error('RATE_LIMITED'); er.code = 'RATE_LIMITED'; throw er }
      if (typeof onWait === 'function') { try { onWait(w[i]) } catch (x) { /* Anzeige egal */ } }
      await sleep(w[i])
    }
  }
}
module.exports = { RATE_WAITS_MS, isRateLimit, withRateRetry }
