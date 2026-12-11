// Zweitprüfung 24.11.: Anzeige-Formatierung nie „NaN“/„∞“/Bruch-sats; Node-Statuszeile mit Tausendertrennung wie die Kopfzeile
const test = require('node:test')
const assert = require('node:assert')
const KH = require('../ui-helpers.js')

test('formatBsv/formatSats: ungültige Werte zeigen „—“ statt NaN/∞', () => {
  for (const v of [NaN, undefined, null, '', Infinity, -Infinity, 'abc']) {
    for (const l of ['de', 'en']) {
      assert.strictEqual(KH.formatBsv(v, l), '—')
      assert.strictEqual(KH.formatSats(v, l), '—')
    }
  }
})

test('formatBsv/formatSats: Randfälle 0, 1 sat, 21 Mio. BSV, negativ, Bruch-sats, BigInt', () => {
  assert.strictEqual(KH.formatBsv(0, 'de'), '0,00000000\u00a0BSV')
  assert.strictEqual(KH.formatBsv(1, 'en'), '0.00000001\u00a0BSV')
  assert.strictEqual(KH.formatBsv(2100000000000000, 'de'), '21.000.000,00000000\u00a0BSV')
  assert.strictEqual(KH.formatBsv(2100000000000000, 'en'), '21,000,000.00000000\u00a0BSV')
  assert.strictEqual(KH.formatBsv(-1, 'de'), '−0,00000001\u00a0BSV')
  assert.strictEqual(KH.formatBsv(1.5, 'de'), '0,00000001\u00a0BSV')
  assert.strictEqual(KH.formatBsv(BigInt(7), 'en'), '0.00000007\u00a0BSV')
  assert.strictEqual(KH.formatSats(1.9, 'de'), '1\u00a0sats')
  assert.strictEqual(KH.formatSats(0, 'en'), '0\u00a0sats')
})

test('Node-Status: lange Statuszeile nutzt dieselbe Tausendertrennung wie die Kopfzeile', () => {
  const labels = { offline: 'offline', synced: 'synchron', checking: 'wird geprüft…', nodeLbl: 'Node', nodeSyncing: (p) => 'sync ' + p, formatBlocks: (n) => n.toLocaleString('de-DE') }
  const r = KH.nodeStatusLines({ available: true, synced: true, blocks: 880123 }, labels)
  assert.strictEqual(r.text, '#880.123 synchron')
  assert.strictEqual(r.short, 'Node · 880.123')
  const r2 = KH.nodeStatusLines({ available: true, synced: true, blocks: 5 }, { offline: 'o', synced: 's', checking: 'c', nodeLbl: 'N', nodeSyncing: (p) => p })
  assert.strictEqual(r2.text, '#5 s')
})

test('Node-Status: Fortschritt ohne konkrete Zahl zeigt „wird geprüft…“ / „checking…“, nie „(… %)“', () => {
  for (const [lang, checking] of [['de', 'wird geprüft…'], ['en', 'checking…']]) {
    const labels = { offline: 'offline', synced: 's', checking, nodeLbl: 'Node', nodeSyncing: (p) => 'syncing (' + p + ' %)' }
    for (const st of [{ available: true, synced: false }, { available: true, synced: false, progress: null }, { available: true, synced: false, progress: NaN }, { available: true, synced: false, progress: '0.5' }]) {
      const r = KH.nodeStatusLines(st, labels)
      assert.strictEqual(r.text, checking)
      assert.strictEqual(r.short, 'Node · ' + checking)
      assert.strictEqual(r.level, 'warn')
      assert.doesNotMatch(r.text + r.short, /…\s*%/)
    }
    const known = KH.nodeStatusLines({ available: true, synced: false, progress: 0.42 }, labels)
    assert.strictEqual(known.text, 'syncing (42 %)')
    assert.strictEqual(known.short, 'Node · 42 %')
  }
})
