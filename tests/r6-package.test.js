'use strict'
// r6 (Festung): die gepackte App enthält alles, was sie braucht – und nichts, was nicht hinein soll; Fuses/Version/Pins
const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('fs')
const path = require('path')
const root = path.join(__dirname, '..')
const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'))
const excluded = (rel) => /^(dist|tests|scripts|security|node_modules\/\.cache)\//.test(rel) || /\.md$/.test(rel) || /\.enc\.json$/.test(rel) || /wallet\.enc\.json|testnet-wallet\.json|timelocks\.json|wallets-index/.test(rel)

test('Jede lokal geladene Datei (require/Script/Preload) liegt im Paket, nicht in den Ausschlüssen', () => {
  const files = ['main.js', 'preload.js'].concat(fs.readdirSync(root).filter((f) => /^wallet-.*\.cjs$/.test(f)))
  const need = new Set()
  files.forEach((f) => {
    const s = fs.readFileSync(path.join(root, f), 'utf8')
    for (const m of s.matchAll(/require\('(\.\/[^']+)'\)/g)) need.add(m[1].replace(/^\.\//, ''))
  })
  const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8')
  for (const m of html.matchAll(/<script[^>]*src="([^"]+)"/g)) need.add(m[1])
  for (const m of html.matchAll(/<link[^>]*href="([^"#][^"]*)"/g)) need.add(m[1])
  assert.ok(need.size > 20)
  need.forEach((rel) => { assert.ok(fs.existsSync(path.join(root, rel)), 'fehlt: ' + rel); assert.ok(!excluded(rel), 'ausgeschlossen: ' + rel) })
  assert.ok(!pkg.build.files.some((f) => (f.includes('*') || f.startsWith('!')) && !/^!\*\*\/node_modules\//.test(f)), 'r13: Positivliste, keine Muster/Sperrliste (nur Ausschlüsse in node_modules)')
  assert.ok(pkg.build.files.every((f) => !/^(tests|scripts|security)\//.test(f)), 'Tests/Skripte nicht im Paket')
})

test('Paket: Electron aktuell und exakt festgenagelt, Fuses-Skript, kein „publish“ im Standardweg', () => {
  assert.match(pkg.devDependencies.electron, /^45\.\d+\.\d+$/, 'feste Version, keine ^/~')
  assert.ok(Number(pkg.devDependencies.electron.split('.')[1]) >= 3, 'mindestens 45.3.x')
  assert.equal(pkg.build.afterPack, 'scripts/after-pack.cjs') // r13: prüft die asar, setzt danach die Fuses (scripts/fuses.cjs)
  assert.ok(fs.existsSync(path.join(root, 'scripts/fuses.cjs')))
  for (const k of ['pack:linux', 'pack:win', 'pack:mac']) assert.match(pkg.scripts[k], /--publish never/)
  for (const sect of ['dependencies', 'devDependencies']) for (const [n, v] of Object.entries(pkg[sect])) assert.match(v, /^\d+\.\d+\.\d+$/, n + ' ist nicht exakt festgenagelt: ' + v)
  const fuses = fs.readFileSync(path.join(root, 'scripts/fuses.cjs'), 'utf8')
  for (const f of ['RunAsNode]: false', 'EnableNodeOptionsEnvironmentVariable]: false', 'EnableNodeCliInspectArguments]: false', 'OnlyLoadAppFromAsar]: true']) assert.ok(fuses.includes(f), f)
})

test('Fenster-Härtung im Hauptprozess: feste Einstellungen stehen im Code (Regression)', () => {
  const m = fs.readFileSync(path.join(root, 'main.js'), 'utf8')
  const net = fs.readFileSync(path.join(root, 'wallet-chromium-net.cjs'), 'utf8')
  for (const needle of ['contextIsolation: true', 'nodeIntegration: false', 'sandbox: true', 'webSecurity: true', 'allowRunningInsecureContent: false', 'webviewTag: false', 'setContentProtection(true)', "action: 'deny'", 'will-navigate', 'will-frame-navigate', 'will-redirect', 'setPermissionRequestHandler']) assert.ok(m.includes(needle), needle)
  assert.ok(m.includes('hardenSession'), 'hardenSession in main.js')
  assert.ok(net.includes('onBeforeRequest'), 'onBeforeRequest in wallet-chromium-net.cjs')
  assert.ok(net.includes('setSpellCheckerEnabled'), 'setSpellCheckerEnabled')
  assert.doesNotMatch(m, /nodeIntegration:\s*true|contextIsolation:\s*false|sandbox:\s*false|webSecurity:\s*false|\beval\(|new Function\(/)
  const r = ['renderer.js', 'ui-r2.js', 'ui-r3.js', 'ui-r4.js', 'ui-r5.js', 'ui-r5-restore.js', 'ui-r6.js', 'hd-boot.js'].map((f) => fs.readFileSync(path.join(root, f), 'utf8')).join('\n')
  assert.doesNotMatch(r, /\beval\(|new Function\(|\.innerHTML\s*=|insertAdjacentHTML|document\.write\(/)
})
