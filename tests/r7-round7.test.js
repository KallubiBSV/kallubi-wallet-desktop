'use strict'
// Runde 7 (Desktop): Debug-Schalter mit „-“/„/“-Präfix, Summen-/Obergrenze der Empfängerbeträge
require('./_helpers')
const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('fs')
const path = require('path')
const guard = require('../wallet-guard.cjs')
const core = require('../wallet-core.cjs')

const TO = '1LqBGSKuX5yYUonjxT5qGfpUsXKYYWeabA'
const TO2 = '1BvBMSEYstWetqTFn5Au4m4GFg7xJaNVN2'

test('R7-D1: Debug-Schalter mit einfachem Minus und Schrägstrich werden erkannt (Chromium akzeptiert alle Präfixe; gemessen: „-remote-debugging-port“ umging die Prüfung)', () => {
  const names = ['remote-debugging-port=9222', 'remote-debugging-pipe', 'remote-debugging-address=0.0.0.0', 'remote-allow-origins=*', 'inspect', 'inspect=0', 'inspect-brk=9229', 'inspect-port=1', 'debug-port=5858', 'enable-node-inspector']
  for (const n of names) for (const pre of ['--', '-', '/']) assert.equal(guard.hasDebugSwitch(['/app', pre + n]), true, pre + n)
  assert.equal(guard.hasDebugSwitch(['/app', '-REMOTE-DEBUGGING-PORT=1']), true)
  for (const a of ['--no-sandbox', '-no-sandbox', '--disable-gpu', '/path/with/inspect-thing', '--inspector-theme', 'remote-debugging-port=1']) assert.equal(guard.hasDebugSwitch(['x', a]), false, a)
})

test('R7-D1: main.js fragt zusätzlich Chromiums eigenen Parser ab (app.commandLine.hasSwitch) und beendet sich ohne Fenster', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'main.js'), 'utf8')
  assert.ok(/app\.isPackaged && \(guard\.hasDebugSwitch\(process\.argv\) \|\| guard\.DEBUG_SWITCH_NAMES\.some\(function \(n\) \{ return app\.commandLine\.hasSwitch\(n\) \}\)\)\) \{ app\.exit\(2\) \}/.test(src))
  assert.ok(guard.DEBUG_SWITCH_NAMES.includes('remote-debugging-port') && guard.DEBUG_SWITCH_NAMES.includes('remote-debugging-pipe') && guard.DEBUG_SWITCH_NAMES.includes('inspect'))
  // die Prüfung steht VOR dem Erzeugen jedes Fensters
  assert.ok(src.indexOf('DEBUG_SWITCH_NAMES') < src.indexOf('new BrowserWindow'))
})

test('R7-D2: Empfängerbeträge – Einzelbetrag und Summe höchstens 21 Mio. BSV, nie unsichere Ganzzahlen', () => {
  assert.equal(core.normRecipients({ recipients: [{ address: TO, satoshis: 2100000000000000 }] }, 'main').length, 1)
  assert.throws(() => core.normRecipients({ recipients: [{ address: TO, satoshis: 2100000000000001 }] }, 'main'), /Ungültiger Betrag/)
  assert.throws(() => core.normRecipients({ recipients: [{ address: TO, satoshis: Number.MAX_SAFE_INTEGER }] }, 'main'), /Ungültiger Betrag/)
  assert.throws(() => core.normRecipients({ recipients: [{ address: TO, satoshis: 2000000000000000 }, { address: TO2, satoshis: 2000000000000000 }] }, 'main'), /Gesamtbetrag/)
  assert.equal(core.normRecipients({ recipients: [{ address: TO, satoshis: 1000 }, { address: TO2, satoshis: 546 }] }, 'main').length, 2)
})
