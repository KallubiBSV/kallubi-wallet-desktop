'use strict'
require('./_helpers')
const { test } = require('node:test')
const assert = require('node:assert/strict')
const cfg = require('../wallet-config.cjs')
const fee = require('../wallet-fee.cjs')

test('Größenschätzung P2PKH: 10 + 148×Eingänge + 34×Ausgänge', () => {
  assert.equal(fee.estimateSize(1, 2), 226)
  assert.equal(fee.estimateSize(3, 1), 488)
  assert.throws(() => fee.estimateSize(0, 1))
})

test('Gebühr wächst mit der Größe, Minimum 50 sats', () => {
  assert.equal(fee.feeForSize(226, 150), cfg.MIN_FEE_SATS) // 34 → 50
  assert.equal(fee.feeForSize(10000, 150), 1500)
  assert.equal(fee.feeForSize(10001, 100), 1001) // aufrunden
  assert.ok(fee.feeForSize(fee.estimateSize(20, 2), 500) > fee.feeForSize(fee.estimateSize(2, 2), 500))
})

test('Sätze: Namen und Grenzen', () => {
  assert.equal(fee.normalizeRate('low'), 100)
  assert.equal(fee.normalizeRate('normal'), 110) // r20: Normal = Auto (wie Android)
  assert.equal(fee.normalizeRate('high'), 500)
  assert.equal(fee.normalizeRate(undefined), cfg.FEE_RATE_DEFAULT)
  assert.throws(() => fee.normalizeRate(50), /zu niedrig/)
  assert.throws(() => fee.normalizeRate(50000), /zu hoch/)
  assert.throws(() => fee.normalizeRate('abc'), /Ungültig/)
})

test('Obergrenze 10.000 sats → Abbruch', () => {
  assert.throws(() => fee.feeForSize(2000001, 5000), /Obergrenze/)
  assert.throws(() => fee.checkFeeCap(10001), /Obergrenze/)
  assert.equal(fee.checkFeeCap(10000), 10000)
})

test('Münzauswahl: genug für Betrag + Gebühr, Wechselgeld oder Staub an Gebühr', () => {
  const a = fee.planCoins([100000], 50000, 1, 150)
  assert.deepEqual(a, { count: 1, sum: 100000, fee: 50, change: 49950 })
  // Rest 400 sats liegt über der BSV-Staubgrenze (55) → eigenes Wechselgeld
  const bKeep = fee.planCoins([50450], 50000, 1, 150)
  assert.equal(bKeep.change, 400)
  assert.equal(bKeep.fee, 50)
  // Rest unter 55 → kein Wechselgeld, Rest wird Gebühr
  const b = fee.planCoins([50090], 50000, 1, 150)
  assert.equal(b.change, 0)
  assert.ok(b.fee >= 50 && b.fee < 55 + 50)
  // braucht zwei Münzen
  const c = fee.planCoins([30000, 30000, 1000], 50000, 1, 150)
  assert.equal(c.count, 2)
  assert.equal(c.sum, c.fee + c.change + 50000)
  assert.throws(() => fee.planCoins([1000], 5000, 1, 150), /reicht nicht/)
})

test('r2: Auto-Gebühr = Mining-Policy + Aufschlag, nie unter Minimum, ist Standard', function () {
  const cfg2 = require('../wallet-config.cjs')
  const fee2 = require('../wallet-fee.cjs')
  assert.equal(fee2.normalizeRate('auto'), cfg2.FEE_RATES.auto)
  assert.equal(cfg2.FEE_RATE_DEFAULT, cfg2.FEE_RATES.auto)
  assert.ok(cfg2.FEE_RATES.auto >= cfg2.MIN_FEE_RATE)
  assert.ok(cfg2.FEE_RATES.auto > cfg2.FEE_AUTO_POLICY_RATE, 'Sicherheitsaufschlag fehlt')
  assert.ok(cfg2.FEE_RATES.auto <= cfg2.FEE_RATES.normal)
  // typische Zahlung (1 Eingang, 2 Ausgänge): Mindestgebühr greift
  assert.equal(fee2.feeForSize(226, cfg2.FEE_RATES.auto), cfg2.MIN_FEE_SATS)
})
