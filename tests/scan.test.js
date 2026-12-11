'use strict'
require('./_helpers')
const { test } = require('node:test')
const assert = require('node:assert/strict')
const cfg = require('../wallet-config.cjs')
const scan = require('../wallet-scan.cjs')

function fakeUsed (usedPaths) {
  const calls = []
  const derive = function (p) { return 'A:' + p }
  const isUsed = async function (addrs) {
    calls.push(addrs.length)
    assert.ok(addrs.length <= cfg.WOC_BULK_MAX, 'max. 20 Adressen pro Anfrage')
    const m = new Map()
    addrs.forEach(function (a) { m.set(a, usedPaths.indexOf(a.slice(2)) >= 0 ? 1 : 0) }) // r22: jede Adresse kommt zurück
    return m
  }
  return { derive, isUsed, calls }
}

test('Gap-Limit zentral: 20, Tiefensuche 100/500/1000', () => {
  assert.equal(cfg.GAP_LIMIT_RECEIVE, 20)
  assert.equal(cfg.GAP_LIMIT_CHANGE, 20)
  assert.deepEqual(cfg.DEEP_SCAN_OPTIONS, [100, 500, 1000])
  assert.equal(scan.allowedGap(undefined), 20)
  assert.equal(scan.allowedGap(500), 500)
  assert.throws(() => scan.allowedGap(130), /Ungültige Suchtiefe/)
  assert.throws(() => scan.allowedGap(5000), /Ungültige Suchtiefe/)
})

test('Gap-Suche findet Adresse 19, aber nicht 41 (Lücke > 20)', async () => {
  const B = "m/44'/0'/0'"
  const f = fakeUsed([B + '/0/0', B + '/0/19', B + '/0/41', B + '/1/2'])
  const hits = await scan.scanAccount(f.derive, B, 20, f.isUsed)
  const paths = hits.map(function (h) { return h.path })
  assert.deepEqual(paths, [B + '/0/0', B + '/0/19', B + '/1/2'])
})

test('Tiefensuche 100 findet auch Adresse 41', async () => {
  const B = "m/44'/0'/0'"
  const f = fakeUsed([B + '/0/0', B + '/0/41'])
  const hits = await scan.scanAccount(f.derive, B, 100, f.isUsed)
  assert.ok(hits.some(function (h) { return h.path === B + '/0/41' }))
})

test('Netzfehler bei der Suche wird NICHT als "leer" gewertet', async () => {
  const bad = async function () { throw new Error('HTTP 503') }
  await assert.rejects(scan.scanAccount(function (p) { return p }, "m/44'/0'/0'", 20, bad), /503/)
})
