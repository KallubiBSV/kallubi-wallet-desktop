'use strict'
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('fs')
const path = require('path')
const root = path.resolve(__dirname, '..')
const read = (f) => fs.readFileSync(path.join(root, f), 'utf8')

test('R5b: kein Feld für eine eigene Swap-Server-Adresse in der Oberfläche', () => {
  const files = ['index.html', 'renderer.js', 'ui-r4.js', 'ui-r5.js', 'ui-r6.js', 'ui-r7.js', 'ui-r5-restore.js', 'ui-r3.js', 'ui-r2.js']
  const ui = files.map(read).join('\n')
  assert.doesNotMatch(ui, /stProxy|set-proxy|settings-proxy|swapProxy|Swap-Server \(erweitert\)|Swap server \(advanced\)/i)
  assert.doesNotMatch(ui, /<input[^>]*(swap|proxy)[^>]*>/i)
})

test('R5b: Wallet-Passwort nutzt bereits scrypt (kein schwächeres PIN-KDF vorhanden)', () => {
  const store = read('wallet-store.cjs')
  assert.match(store, /scrypt/)
  assert.match(store, /N=32768|N:\s*32768|2\s*\*\*\s*15|1 << 15/)
  // Desktop hat keine App-PIN wie Android; das Datei-Passwort ist scrypt, nicht PBKDF2
  assert.doesNotMatch(store, /pbkdf2/i)
  const sec = read('SECURITY.md')
  assert.match(sec, /scrypt/)
  assert.match(sec, /certificate store|corporate TLS proxy/i)
})
