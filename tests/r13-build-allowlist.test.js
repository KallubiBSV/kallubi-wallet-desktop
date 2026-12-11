'use strict'
// r13 (Sicherheitsmeldung, SEC-07): strikte Positivliste statt Sperrliste + automatische Prüfung der fertigen app.asar.
// Ursache des 1.0.3-Fehlers: build.files war "**/*" minus Ausnahmen; "wallet.enc.json.seed-neu" rutschte durch ("!**/*.enc.json" passt nicht).
const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('fs')
const os = require('os')
const path = require('path')
const { spawnSync } = require('child_process')
const asar = require('@electron/asar')
const root = path.join(__dirname, '..')
const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'))
const checker = require('../scripts/check-asar.js')
const CLI = path.join(root, 'scripts', 'check-asar.js')

function tmp (p) { return fs.mkdtempSync(path.join(os.tmpdir(), p)) }
// baut ein sauberes App-Verzeichnis aus der Positivliste (+ ein kleines node_modules wie bei electron-builder)
function cleanApp (extra) {
  const d = tmp('kb-app-')
  for (const f of pkg.build.files.filter((e) => !e.startsWith('!')).concat(['package.json'])) {
    fs.mkdirSync(path.dirname(path.join(d, f)), { recursive: true })
    fs.copyFileSync(path.join(root, f), path.join(d, f))
  }
  fs.mkdirSync(path.join(d, 'node_modules', 'bip39'), { recursive: true })
  fs.writeFileSync(path.join(d, 'node_modules', 'bip39', 'index.js'), 'module.exports = {}\n')
  fs.mkdirSync(path.join(d, 'node_modules', '@bsv', 'sdk', 'dist', 'cjs', 'src', 'compat'), { recursive: true })
  fs.writeFileSync(path.join(d, 'node_modules', '@bsv', 'sdk', 'dist', 'cjs', 'src', 'compat', 'Mnemonic.js'), 'module.exports = {}\n') // legitimer Bibliotheksname
  for (const [rel, content] of Object.entries(extra || {})) {
    fs.mkdirSync(path.dirname(path.join(d, rel)), { recursive: true })
    fs.writeFileSync(path.join(d, rel), content)
  }
  return d
}
async function pack (extra) {
  const d = cleanApp(extra)
  const out = path.join(tmp('kb-asar-'), 'app.asar')
  await asar.createPackage(d, out)
  fs.rmSync(d, { recursive: true, force: true })
  return out
}
function run (asarPath) { return spawnSync(process.execPath, [CLI, asarPath], { encoding: 'utf8' }) }

test('package.json: build.files ist eine reine Positivliste (keine Muster, kein "**/*", keine Negation außer Ausschlüssen in node_modules), alle Dateien existieren', () => {
  const ex = pkg.build.files.filter((e) => e.startsWith('!'))
  for (const e of ex) assert.match(e, checker.NM_EXCLUDE_RE, 'nur Ausschlüsse innerhalb node_modules erlaubt: ' + e)
  const f = pkg.build.files.filter((e) => !e.startsWith('!'))
  assert.ok(Array.isArray(f) && f.length > 30)
  for (const e of f) {
    assert.match(e, /^[A-Za-z0-9._\-\/]+$/, 'nur Dateinamen, keine Muster: ' + e)
    assert.ok(fs.existsSync(path.join(root, e)), 'fehlt: ' + e)
  }
  assert.ok(!f.some((e) => e.includes('*') || e.startsWith('!')))
  assert.equal(new Set(f).size, f.length, 'keine Doppelten')
  // nichts Verbotenes auf der Liste (die Prüfung selbst nimmt auch die Liste aus der package.json)
  assert.ok(checker.readAllowlist(path.join(root, 'package.json')).length === f.length)
  for (const bad of ['hd-boot.js.bak', 'wallet.enc.json', 'wallet.enc.json.seed-neu', 'apply-sweep-102.js', 'step1-wallet.mjs', 'test-core.mjs', 'wallet-core.mjs']) assert.ok(!f.includes(bad), bad)
})

test('Positivliste = tatsächlich geladene Dateien: jedes require/Script/Preload ist drin, jede Quelldatei auf der Liste wird gebraucht', () => {
  const need = new Set(['main.js', 'preload.js', 'index.html'])
  const seen = new Set()
  function follow (file) {
    if (seen.has(file)) return
    seen.add(file)
    need.add(file)
    const p = path.join(root, file)
    if (!/\.(js|cjs)$/.test(file) || !fs.existsSync(p)) return
    const s = fs.readFileSync(p, 'utf8')
    for (const m of s.matchAll(/require\(\s*'(\.\.?\/[^']+)'\s*\)/g)) follow(path.posix.normalize(path.posix.join(path.posix.dirname(file), m[1])))
  }
  follow('main.js'); follow('preload.js')
  const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8')
  for (const m of html.matchAll(/<script[^>]*src="([^"]+)"/g)) follow(m[1])
  for (const m of html.matchAll(/<link[^>]*href="([^"#][^"]*)"/g)) need.add(m[1])
  need.add('logo.png') // Fenster-Symbol (main.js)
  need.add('LICENSE')
  need.add('NOTICE')
  need.add('index.html')
  const list = new Set(pkg.build.files.filter((e) => !e.startsWith('!')))
  for (const n of need) assert.ok(list.has(n), 'geladen, aber nicht auf der Positivliste: ' + n)
  for (const n of list) assert.ok(need.has(n), 'auf der Positivliste, aber von nichts geladen: ' + n)
})

test('Paket-Prüfung: das saubere Paket besteht (inkl. legitimer Bibliotheksname Mnemonic.js in node_modules)', async () => {
  const a = await pack()
  const r = run(a)
  assert.equal(r.status, 0, r.stdout + r.stderr)
  assert.match(r.stdout, /^OK:/)
})

test('Paket-Prüfung: genau die 1.0.3-Panne wird gefangen (wallet.enc.json.seed-neu im Paket → Exit 1)', async () => {
  const a = await pack({ 'wallet.enc.json.seed-neu': JSON.stringify({ v: 1, salt: 'AA', iv: 'AA', tag: 'AA', data: 'AA' }) })
  const r = run(a)
  assert.equal(r.status, 1)
  assert.match(r.stderr, /wallet\.enc\.json\.seed-neu/)
  assert.match(r.stderr, /Positivliste/)
  assert.match(r.stderr, /Inhalt: verschlüsselter Wallet-Blob/)
  assert.ok(!r.stdout.includes('"salt"') && !r.stderr.includes('"salt"'), 'Inhalt wird nie ausgegeben')
})

test('Paket-Prüfung: jede dieser Dateien lässt die Prüfung fehlschlagen', async () => {
  const cases = {
    'wallet.enc.json': '{}', 'x.enc.json': '{}', 'wallet.enc.json.seed-neu': 'x', 'mein-seed.txt': 'x', 'wallet-backup.json': '{}', 'testnet-wallet.json': '{}',
    '.env': 'A=1', '.env.local': 'A=1', 'key.pem': 'x', 'release.keystore': 'x', 'id_rsa': 'x', 'a.p12': 'x', 'a.wif': 'x',
    'hd-boot.js.bak-centbee': 'x', 'index.html.bak-102': 'x', 'main.js.bak': 'x',
    'step1-wallet.mjs': 'x', 'step3-send.mjs': 'x', 'test-core.mjs': 'x', 'wallet-core.mjs': 'x', 'apply-sweep-102.js': 'x', 'build.sh': 'x',
    'tests/a.test.js': 'x', 'scripts/b.js': 'x', 'screens-r3/a.png': 'x', 'wallets/main/a.json': '{}', 'security/deps-snapshot.json': '{}',
    'unbekannt.js': 'x', 'notizen.txt': 'x', 'README.md': 'x'
  }
  for (const [name, content] of Object.entries(cases)) {
    const r = run(await pack({ [name]: content }))
    assert.equal(r.status, 1, name + ' wurde nicht abgelehnt:\n' + r.stdout + r.stderr)
    assert.ok(r.stderr.includes(path.posix.dirname('/' + name) === '/' ? '/' + name : '/' + name.split('/')[0]), name + ' fehlt in der Meldung')
  }
})

test('Paket-Prüfung: Inhalt zählt, nicht nur der Name (umbenannter Blob, WIF, PEM, xprv in erlaubter Datei)', async () => {
  const blob = JSON.stringify({ v: 2, salt: 'AAAA', iv: 'BBBB', tag: 'CCCC', data: 'DDDD' })
  const r1 = run(await pack({ 'styles.css': blob })) // erlaubter Name, falscher Inhalt (überschreibt styles.css)
  assert.equal(r1.status, 1); assert.match(r1.stderr, /styles\.css.*verschlüsselter Wallet-Blob/)
  const wif = 'K' + 'x'.repeat(0) + 'wDiBf89QgGbjEhKnhXJuH7LrciVrZi3qYjgd9M7rFU73sVHnoWn' // gültiges Test-WIF-Muster (51 Zeichen)
  const r2 = run(await pack({ 'ui-r7.js': 'var k = "' + wif + '"' }))
  assert.equal(r2.status, 1); assert.match(r2.stderr, /ui-r7\.js.*WIF/)
  const r3 = run(await pack({ 'main.js': '-----BEGIN PRIVATE KEY-----\nabc\n-----END PRIVATE KEY-----' }))
  assert.equal(r3.status, 1); assert.match(r3.stderr, /main\.js.*PEM/)
  const r4 = run(await pack({ 'preload.js': 'var x = "xprv' + '9s21ZrQH143K3QTDL4LXw2F7HEK3wJUD2nW2nRk4stbPy6cq3jPPqjiChkVvvNKmPGJxWUtg6LnF5kejMRNNU3TGtRBeJgk33yuGBxrMPHi' + '"' }))
  assert.equal(r4.status, 1); assert.match(r4.stderr, /preload\.js.*xprv/)
  // in node_modules gilt nur das echte Geheimnis-Muster
  const r5 = run(await pack({ 'node_modules/foo/wallet.enc.json': '{}' }))
  assert.equal(r5.status, 1); assert.match(r5.stderr, /node_modules.*wallet\.enc/)
})

test('Paket-Prüfung: hd-boot.js ist erlaubt (index.html lädt es), aber nur in der kleinen 1.0.4-Fassung', async () => {
  assert.ok(pkg.build.files.includes('hd-boot.js'))
  assert.match(fs.readFileSync(path.join(root, 'index.html'), 'utf8'), /<script src="hd-boot\.js">/)
  assert.deepEqual(checker.hdBootProblems(fs.readFileSync(path.join(root, 'hd-boot.js'), 'utf8')), [])
  // alte Entwickler-Fassung (Timer, Netz, Schlüssel) fällt durch
  const dev = 'setInterval(function () { fetch("https://x.example/a"); var wif = localStorage.wif }, 800)\n' + '/* '.padEnd(5000, 'x') + ' */'
  const r = run(await pack({ 'hd-boot.js': dev }))
  assert.equal(r.status, 1); assert.match(r.stderr, /hd-boot\.js/)
})

test('Paket-Prüfung: nicht lesbar / Müll / .unpacked → Exit ≠ 0, nie stillschweigend OK', () => {
  const f = path.join(tmp('kb-bad-'), 'app.asar')
  fs.writeFileSync(f, 'das ist keine asar')
  assert.notEqual(run(f).status, 0)
  assert.notEqual(spawnSync(process.execPath, [CLI], { encoding: 'utf8' }).status, 0)
  const badPkg = path.join(tmp('kb-pkg-'), 'package.json')
  fs.writeFileSync(badPkg, JSON.stringify({ build: { files: ['**/*', '!tests/**'] } }))
  const a = path.join(tmp('kb-ok-'), 'x')
  const r = spawnSync(process.execPath, [CLI, f, '--package', badPkg], { encoding: 'utf8' })
  assert.notEqual(r.status, 0)
  assert.throws(() => checker.readAllowlist(badPkg), /keine Muster/)
})

test('Verdrahtung: afterPack prüft zuerst die asar, bricht den Build ab und setzt danach die Fuses; Skripte vorhanden', () => {
  assert.equal(pkg.build.afterPack, 'scripts/after-pack.cjs')
  const s = fs.readFileSync(path.join(root, 'scripts/after-pack.cjs'), 'utf8')
  assert.ok(s.indexOf('checkTarget(') > 0 && s.indexOf('throw new Error(\'Paket-Prüfung fehlgeschlagen') > s.indexOf('checkTarget('))
  assert.ok(s.indexOf('return fuses.default(context)') > s.indexOf('Paket-Prüfung fehlgeschlagen'), 'Fuses erst nach bestandener Prüfung')
  assert.match(s, /\.unpacked/)
  assert.equal(typeof require('../scripts/after-pack.cjs').default, 'function')
  assert.equal(typeof require('../scripts/fuses.cjs').default, 'function')
  for (const k of ['pack:linux', 'pack:win', 'pack:mac']) assert.match(pkg.scripts[k], /electron-builder/)
  assert.equal(pkg.scripts['check:asar'], 'node scripts/check-asar.js')
})

test('Verdrahtung: afterPack wirft bei einem verbotenen Inhalt, bevor Fuses gesetzt werden', async () => {
  const apDir = tmp('kb-ap-')
  const res = path.join(apDir, 'resources'); fs.mkdirSync(res)
  fs.copyFileSync(await pack({ 'wallet.enc.json.seed-neu': 'x' }), path.join(res, 'app.asar'))
  const ap = require('../scripts/after-pack.cjs')
  await assert.rejects(() => ap.default({ appOutDir: apDir, electronPlatformName: 'linux', packager: {} }), /Paket-Prüfung fehlgeschlagen[\s\S]*seed-neu/)
  // sauber: Prüfung besteht, danach geht es in die Fuses (die hier an der fehlenden Programmdatei scheitern, nicht an der Prüfung)
  const apDir2 = tmp('kb-ap2-'); fs.mkdirSync(path.join(apDir2, 'resources'))
  fs.copyFileSync(await pack(), path.join(apDir2, 'resources', 'app.asar'))
  await assert.rejects(() => ap.default({ appOutDir: apDir2, electronPlatformName: 'linux', packager: { appInfo: { productFilename: 'x' }, executableName: 'x' } }), (e) => !/Paket-Prüfung/.test(e.message))
})
