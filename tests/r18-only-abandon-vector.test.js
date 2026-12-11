'use strict'
/**
 * Entscheidung 2026-11: In Tests, Skripten und Prüfvektoren steht als Seed NUR der offizielle BIP39-Testvektor
 * „abandon … about“. Andere Seeds (z. B. für einen Electrum-Seed) entstehen höchstens zur Laufzeit als Wegwerf-Seeds.
 */
const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('fs')
const path = require('path')
const ROOT = path.join(__dirname, '..')
const WL = new Set(require('bip39').wordlists.english)
const ABC = Array(11).fill('abandon').concat(['about']).join(' ')
// r23 (Freigabe Kallubi 29.11. 12:48, „gegen die offiziellen ElectrumSV-Testvektoren prüfen“): zusätzlich erlaubt sind NUR die öffentlichen
// Electrum-Testvektoren aus spesmilo/electrum 4.0.3 tests/test_wallet_vertical.py (test_electrum_seed_standard) und
// tests/test_mnemonic.py (SEED_TEST_CASES english). Nie mit Geld benutzen.
const OFFICIAL = new Set([
  'cycle rocket west magnet parrot shuffle foot correct salt library feed song',
  'wild father tree among universe such mobile favorite target dynamic credit identify'
])

function files (dir) {
  const out = []
  if (!fs.existsSync(dir)) return out
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const f = path.join(dir, e.name)
    if (e.isDirectory()) { if (e.name !== 'node_modules') out.push(...files(f)) } else if (/\.(js|cjs|mjs|json|py|sh|md|ts)$/.test(e.name)) out.push(f)
  }
  return out
}
function seedRuns (text) {
  const runs = []; let run = []
  const flush = () => { if (run.length >= 12) runs.push(run.join(' ')); run = [] }
  for (const tok of text.toLowerCase().split(/([a-z]+)/)) {
    if (/^[a-z]+$/.test(tok)) { if (WL.has(tok)) run.push(tok); else flush() } else if (!/^[\s,'"`\\n]*$/.test(tok)) flush()
  }
  flush()
  return runs
}

test('Tests/Skripte/Vektoren enthalten als Seed nur „abandon … about“', () => {
  assert.equal(WL.size, 2048)
  assert.deepEqual(seedRuns("'" + ABC + "'"), [ABC])
  assert.equal(seedRuns(Array(11).fill('zoo').concat(['wrong']).join(' ')).length, 1, 'Selbsttest erkennt andere Seeds')
  const bad = []
  for (const d of ['tests', 'scripts']) {
    for (const f of files(path.join(ROOT, d))) {
      for (const r of seedRuns(fs.readFileSync(f, 'utf8'))) {
        if (![...OFFICIAL].reduce((x, o) => x.split(o).join(' '), r).trim()) continue // nur offizielle Electrum-Vektoren
        const ws = r.split(' ')
        const i = r.indexOf(ABC)
        const rest = i < 0 ? r : (r.slice(0, i) + r.slice(i + ABC.length)).trim()
        if (i < 0 || rest.split(' ').filter(Boolean).length > 3 || ws.length > 15) bad.push(path.relative(ROOT, f) + ': ' + ws.slice(0, 2).join(' ') + ' … ' + ws.slice(-2).join(' '))
      }
    }
  }
  assert.deepEqual(bad, [])
})
