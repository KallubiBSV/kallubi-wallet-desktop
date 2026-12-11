'use strict'
// Node-Status: fehlende Höhe nie als „#undefined“; kurze Kopfzeile „Node · 822,815“ / „Node · checking…“
const { test } = require('node:test')
const assert = require('node:assert')
const fs = require('fs')
const path = require('path')
require('./_helpers')
const KH = require('../ui-helpers.js')
const R = (f) => fs.readFileSync(path.join(__dirname, '..', f), 'utf8')

const FORBIDDEN = /undefined|NaN|\bnull\b|\[object/
const labelsEn = {
  offline: 'offline',
  synced: 'synced',
  checking: 'checking…',
  nodeLbl: 'Node',
  nodeSyncing: (p) => 'Own node still syncing (' + p + ' %) – sending uses the public service',
  formatBlocks: (n) => Number(n).toLocaleString('en-US')
}
const labelsDe = {
  offline: 'offline',
  synced: 'synchron',
  checking: 'wird geprüft…',
  nodeLbl: 'Node',
  nodeSyncing: (p) => 'Eigener Node synchronisiert noch (' + p + ' %) – Senden läuft über den öffentlichen Dienst',
  formatBlocks: (n) => Number(n).toLocaleString('de-DE')
}

function assertClean (lines) {
  for (const v of Object.values(lines)) {
    const s = String(v)
    assert.ok(!FORBIDDEN.test(s), 'verboten in: ' + s)
  }
}

test('nodeStatusLines: synchron mit Höhe – kurze Kopfzeile mit Tausenderpunkt (EN/DE)', () => {
  const en = KH.nodeStatusLines({ available: true, synced: true, blocks: 822815, progress: 1 }, labelsEn)
  assert.strictEqual(en.kind, 'synced')
  assert.strictEqual(en.short, 'Node · 822,815')
  assert.ok(en.ok)
  assertClean(en)
  const de = KH.nodeStatusLines({ available: true, synced: true, blocks: 822815, progress: 1 }, labelsDe)
  assert.strictEqual(de.short, 'Node · 822.815')
  assertClean(de)
})

test('nodeStatusLines: fehlende oder ungültige Höhe → checking, nie #undefined', () => {
  const bads = [
    { available: true, synced: true, progress: 1 },
    { available: true, synced: true, blocks: undefined, progress: 1 },
    { available: true, synced: true, blocks: null, progress: 1 },
    { available: true, synced: true, blocks: NaN, progress: 1 },
    { available: true, synced: true, blocks: '822815', progress: 1 },
    { available: true, synced: true, blocks: 822815.5, progress: 1 },
    { available: true, synced: true, blocks: -1, progress: 1 },
    { available: true, synced: true, blocks: Infinity, progress: 1 }
  ]
  for (const st of bads) {
    const en = KH.nodeStatusLines(st, labelsEn)
    assert.strictEqual(en.kind, 'checking', JSON.stringify(st))
    assert.strictEqual(en.short, 'Node · checking…')
    assert.ok(!en.ok)
    assert.ok(!/#undefined/.test(en.short + en.side + en.bar + en.text))
    assertClean(en)
    const de = KH.nodeStatusLines(st, labelsDe)
    assert.strictEqual(de.short, 'Node · wird geprüft…')
    assertClean(de)
  }
})

test('nodeStatusLines: offline, Synchronisation, leerer Status – saubere Kurzform', () => {
  const off = KH.nodeStatusLines({ available: false }, labelsEn)
  assert.strictEqual(off.kind, 'offline')
  assert.strictEqual(off.short, 'Node · offline')
  assertClean(off)
  const none = KH.nodeStatusLines(null, labelsEn)
  assert.strictEqual(none.kind, 'offline')
  assert.strictEqual(none.short, 'Node · offline')
  assertClean(none)
  const sync = KH.nodeStatusLines({ available: true, synced: false, progress: 0.5 }, labelsEn)
  assert.strictEqual(sync.kind, 'syncing')
  assert.strictEqual(sync.short, 'Node · 50 %')
  assertClean(sync)
  const syncUnk = KH.nodeStatusLines({ available: true, synced: false, progress: 'x' }, labelsEn)
  assert.strictEqual(syncUnk.short, 'Node · ' + labelsEn.checking) // Kallubi 24.11.: ohne konkrete Zahl „checking…“ statt „…“
  assertClean(syncUnk)
})

test('Fenster: Node-Status steht in der Kopfzeile, nicht sichtbar in der unteren Leiste', () => {
  const html = R('index.html')
  const css = R('styles.css')
  const rend = R('renderer.js')
  assert.match(html, /id="hdrNodeText"/)
  assert.match(html, /id="hdrNet"/)
  assert.match(css, /\.sfoot \.sideNode\s*\{[^}]*display:\s*none/)
  assert.match(rend, /getElementById\('hdrNodeText'\)/)
  assert.match(rend, /KH\.nodeStatusLines/)
  assert.match(rend, /formatBlocks:\s*function/)
  assert.doesNotMatch(rend, /'#' \+ st\.blocks/)
})
