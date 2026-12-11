'use strict'
/**
 * Größenabhängige Netzgebühr (P5).
 *  Gebühr = aufrunden(Größe in Byte × Satz in sat/kB / 1000),
 *  mindestens MIN_FEE_SATS, höchstens MAX_FEE_SATS (sonst Abbruch).
 * Alle Werte stehen in wallet-config.cjs.
 */
const cfg = require('./wallet-config.cjs')

/** Geschätzte Größe einer P2PKH-Transaktion in Byte. */
function estimateSize (inputs, outputs) {
  const i = Number(inputs)
  const o = Number(outputs)
  if (!Number.isInteger(i) || i < 1 || !Number.isInteger(o) || o < 1) throw new Error('Größenschätzung: ungültige Anzahl')
  return cfg.TX_OVERHEAD_BYTES + i * cfg.TX_INPUT_BYTES + o * cfg.TX_OUTPUT_BYTES
}

/** Gebührensatz prüfen: Name (low/normal/high) oder Zahl in sat/kB. */
function normalizeRate (rate) {
  if (rate == null || rate === '') return cfg.FEE_RATE_DEFAULT
  if (typeof rate === 'string' && Object.prototype.hasOwnProperty.call(cfg.FEE_RATES, rate)) return cfg.FEE_RATES[rate]
  const r = Number(rate)
  if (!Number.isFinite(r)) throw new Error('Ungültiger Gebührensatz')
  if (r < cfg.MIN_FEE_RATE) throw new Error('Gebührensatz zu niedrig (min. ' + cfg.MIN_FEE_RATE + ' sat/kB)')
  if (r > cfg.MAX_FEE_RATE) throw new Error('Gebührensatz zu hoch (max. ' + cfg.MAX_FEE_RATE + ' sat/kB)')
  return r
}

/** Gebühr für eine Größe. Wirft, wenn die Obergrenze überschritten würde. */
function feeForSize (sizeBytes, rate) {
  const size = Number(sizeBytes)
  if (!Number.isFinite(size) || size <= 0) throw new Error('Ungültige TX-Größe')
  const fee = Math.max(cfg.MIN_FEE_SATS, Math.ceil(size * normalizeRate(rate) / 1000))
  checkFeeCap(fee)
  return fee
}

function checkFeeCap (fee) {
  if (!Number.isSafeInteger(fee) || fee < 0) throw new Error('Ungültige Gebühr')
  if (fee > cfg.MAX_FEE_SATS) throw new Error('Gebühr ' + fee + ' sats über Obergrenze ' + cfg.MAX_FEE_SATS + ' sats – Senden abgebrochen')
  return fee
}

/**
 * Münzauswahl mit Gebühr (größte zuerst).
 * values: Beträge der verfügbaren UTXOs; amount: Summe an Empfänger; outputs: Anzahl Empfänger.
 * Ergebnis: { count, sum, fee, change } – change 0 heißt: kein Wechselgeld-Ausgang
 * (Rest unter DUST_LIMIT_SATS geht an die Gebühr).
 * Die Werte müssen absteigend sortiert übergeben werden.
 */
/**
 * r24 (Kallubi 12:32 „sicher und gleich“): 1-sat-Münzen können Ordinals/Inscriptions tragen (auch ohne sichtbare Inscription) –
 * sie werden NIE ausgegeben, weder für den Betrag noch für die Gebühr (gleiche Regel wie Android services/fee.ts).
 */
const ORDINAL_SATS = 1
function isSpendableValue (v) { return Number.isSafeInteger(v) && v > ORDINAL_SATS }
function spendableError () {
  const e = new Error('Nicht genug ausgebbares Guthaben – 1-sat-Münzen (Ordinals) werden nie ausgegeben')
  e.code = 'INSUFFICIENT_SPENDABLE'
  return e
}
function planCoins (values, amount, outputs, rate) {
  const r = normalizeRate(rate)
  const raw = values
  values = (values || []).filter(isSpendableValue) // Reihenfolge bleibt (Aufrufer sortiert größte zuerst)
  let sum = 0
  for (let n = 1; n <= values.length; n++) {
    sum += values[n - 1]
    const feeChange = feeForSize(estimateSize(n, outputs + 1), r)
    if (sum >= amount + feeChange + cfg.DUST_LIMIT_SATS) {
      return { count: n, sum: sum, fee: feeChange, change: sum - amount - feeChange }
    }
    const feeNoChange = feeForSize(estimateSize(n, outputs), r)
    if (sum >= amount + feeNoChange) {
      const fee = sum - amount // Rest (< Staubgrenze + Wechselgeld-Ausgang) geht an die Gebühr
      checkFeeCap(fee)
      return { count: n, sum: sum, fee: fee, change: 0 }
    }
  }
  if ((raw || []).some(function (v) { return Number(v) === ORDINAL_SATS })) throw spendableError()
  const e = new Error('Guthaben reicht nicht (inkl. Gebühr)')
  e.code = 'INSUFFICIENT'
  throw e
}

module.exports = { estimateSize, normalizeRate, feeForSize, checkFeeCap, planCoins, isSpendableValue, spendableError, ORDINAL_SATS }
