'use strict'
// 28.11.2026 – vier Befunde aus der Prüfung vom 28.11. (Linux-Sandbox, Offline-Gebühr, Paketinhalt, Gebühren-Parität)
const test = require('node:test')
const assert = require('node:assert')
const fs = require('fs')
const path = require('path')
const ROOT = path.join(__dirname, '..')
const pkg = require(path.join(ROOT, 'package.json'))
const off = require(path.join(ROOT, 'vendor/kallubi-offline/kallubi-offline.js'))
const fee = require(path.join(ROOT, 'wallet-fee.cjs'))

test('1 Linux: keine Empfehlung für --no-sandbox; .deb mit Sandbox-Einrichtung; sandbox: true bleibt', () => {
  const readme = fs.readFileSync(path.join(ROOT, 'README.md'), 'utf8')
  const lin = fs.readFileSync(path.join(ROOT, 'LINUX-SANDBOX.txt'), 'utf8')
  assert.ok(!/needs `--no-sandbox`/.test(readme))
  assert.ok(/never start with `--no-sandbox`/.test(readme))
  assert.ok(!/Ship with\s+\.\/Kallubi.*--no-sandbox/.test(lin) && /NICHT mit --no-sandbox/.test(lin))
  assert.ok(!pkg.scripts['start:linux-nosandbox'])
  assert.deepStrictEqual(pkg.build.linux.target, ['AppImage', 'deb'])
  const ai = fs.readFileSync(path.join(ROOT, pkg.build.deb.afterInstall), 'utf8')
  assert.ok(/chmod 4755 "\$APP_DIR\/chrome-sandbox"/.test(ai) && /chown root:root/.test(ai))
  assert.ok(/userns,/.test(ai) && /apparmor_parser -r/.test(ai))
  assert.ok(/apparmor_parser -R/.test(fs.readFileSync(path.join(ROOT, pkg.build.deb.afterRemove), 'utf8')))
  assert.ok(/userns,/.test(fs.readFileSync(path.join(ROOT, 'linux/kallubi-appimage.apparmor'), 'utf8')))
  const main = fs.readFileSync(path.join(ROOT, 'main.js'), 'utf8')
  assert.ok(/sandbox: true/.test(main) && !/appendSwitch\(['"]no-sandbox/.test(main))
})

test('2 Offline-Signer: gleiche Gebührenregel wie die Wallet (100 sat/kB + 10 %, mind. 50)', () => {
  assert.strictEqual(off.DEFAULT_FEE_RATE, 'normal')
  const src = fs.readFileSync(path.join(ROOT, 'wallet-offline.cjs'), 'utf8')
  // UI-Fix 2.12.2026: Standard bleibt 'normal'; eigener Satz nur, wenn der Nutzer ihn wählt (100–1000 sat/kB)
  assert.ok(/let rate = 'normal'\n/.test(src) && /amount, rate\)/.test(src) && !/amount, 0\.25\)/.test(src))
  for (let n = 1; n <= 12; n++) {
    const size = off.estimateSize(n, 2)
    assert.strictEqual(Number(off.normalFeeSats(size)), fee.feeForSize(size, 'auto'), 'n=' + n)
  }
})

test('3 Paket: Quellcode/Tests der BSV-Bibliothek ausgeschlossen', () => {
  for (const x of ['!**/node_modules/@bsv/sdk/src/**', '!**/node_modules/**/__tests__/**', '!**/node_modules/**/*.test.*', '!**/node_modules/**/*.vectors.*']) {
    assert.ok(pkg.build.files.includes(x), x)
  }
  // __tests (ohne __) darf NICHT ausgeschlossen werden: @bsv/sdk braucht CompletedProtoWallet.js zur Laufzeit
  assert.ok(!pkg.build.files.includes('!**/node_modules/**/__tests/**'))
})

test('4 Gebühren-Parität: Desktop-Standard „Auto“ = 110 sat/kB (Android „Normal“ gleich, siehe Android-Tests)', () => {
  const cfg = require(path.join(ROOT, 'wallet-config.cjs'))
  assert.strictEqual(cfg.FEE_RATE_DEFAULT, 110)
  assert.strictEqual(fee.feeForSize(226, 'auto'), 50)
})

test('3b Paket-Prüfung meldet Bibliotheks-Quellcode/Tests (falls die Ausschlüsse fehlen)', () => {
  const checker = require(path.join(ROOT, 'scripts/check-asar.js'))
  const entries = ['/node_modules/@bsv/sdk/src/compat/__tests/Mnemonic.vectors.ts', '/node_modules/x/__tests__/a.js', '/node_modules/y/lib/a.test.js'].map((p) => ({ path: p, dir: false }))
  const pr = checker.check(entries, [], { read: () => Buffer.from('') })
  assert.strictEqual(pr.length >= 3, true)
  assert.ok(pr.some((x) => /BSV-Bibliothek/.test(x.rule)))
})

// 28.11.2026 (Nachtest): Ein Ausschluss darf nie eine Datei entfernen, die eine mitgelieferte Bibliotheksdatei lädt.
// (Fehler gefunden beim Nachtest mit dem gebauten .deb: '__tests' entfernte @bsv/sdk/.../CompletedProtoWallet.js.)
test('3c Paket: keine ausgeschlossene Datei wird von einer mitgelieferten Bibliothek geladen', () => {
  const { minimatch } = require(path.join(ROOT, 'node_modules/minimatch'))
  const excl = pkg.build.files.filter((x) => x.startsWith('!')).map((x) => x.slice(1))
  const isExcluded = (rel) => excl.some((g) => minimatch(rel, g, { dot: true }))
  // Produktions-Abhängigkeiten rekursiv (wie electron-builder sie einpackt)
  const seen = new Set()
  const stack = Object.keys(pkg.dependencies || {})
  while (stack.length) {
    const name = stack.pop()
    if (seen.has(name)) continue
    const dir = path.join(ROOT, 'node_modules', name)
    if (!fs.existsSync(path.join(dir, 'package.json'))) continue
    seen.add(name)
    const pj = JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8'))
    for (const d of Object.keys(pj.dependencies || {})) stack.push(d)
  }
  assert.ok(seen.has('@bsv/sdk'))
  const reqRe = /(?:require\(\s*|from\s+|import\(\s*)["'](\.{1,2}\/[^"']+)["']/g
  const bad = []
  let files = 0
  function walk (abs) {
    for (const e of fs.readdirSync(abs, { withFileTypes: true })) {
      const p = path.join(abs, e.name)
      const rel = path.relative(ROOT, p).split(path.sep).join('/')
      if (e.isDirectory()) { if (e.name !== 'node_modules') walk(p); continue }
      if (!/\.(c|m)?js$/.test(e.name) || isExcluded(rel)) continue
      files++
      const src = fs.readFileSync(p, 'utf8')
      let m
      while ((m = reqRe.exec(src))) {
        const base = path.resolve(path.dirname(p), m[1])
        const cand = [base, base + '.js', base + '.cjs', base + '.mjs', path.join(base, 'index.js')].find((c) => fs.existsSync(c) && fs.statSync(c).isFile())
        if (!cand) continue
        const r2 = path.relative(ROOT, cand).split(path.sep).join('/')
        if (isExcluded(r2)) bad.push(rel + ' -> ' + r2)
      }
    }
  }
  for (const n of seen) walk(path.join(ROOT, 'node_modules', n))
  assert.ok(files > 100, 'zu wenige Dateien geprüft: ' + files)
  assert.deepStrictEqual(bad, [])
})
