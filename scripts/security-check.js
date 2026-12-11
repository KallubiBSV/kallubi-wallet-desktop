#!/usr/bin/env node
'use strict'
/**
 * Kallubi Sicherheits-Check (ohne zusätzliche Abhängigkeiten, ohne Netzwerk).
 *
 *   node scripts/security-check.js                  → prüfen (Exit-Code 1 bei Problemen)
 *   node scripts/security-check.js --update-snapshot → security/deps-snapshot.json neu schreiben
 *
 * Prüft:
 *  1. Netzwerk: jede URL im Quellcode muss in security/allowed-domains.txt stehen
 *  2. Gefährliche Muster: eval, new Function, innerHTML, child_process, http:// …
 *  3. Electron-Einstellungen: sandbox, contextIsolation, nodeIntegration, CSP
 *  4. Abhängigkeiten: package.json + package-lock.json gegen security/deps-snapshot.json
 *  5. Geheimnisse: verdächtige Dateinamen und WIF-/Seed-ähnliche Inhalte
 */
const fs = require('fs')
const path = require('path')
const crypto = require('crypto')

const ROOT = path.resolve(__dirname, '..')
const SKIP_DIRS = new Set(['node_modules', '.git', 'dist', 'out', 'linux-unpacked', 'win-unpacked', 'mac'])
const problems = []
const notes = []
function fail (msg) { problems.push(msg) }
function note (msg) { notes.push(msg) }
function rel (f) { return path.relative(ROOT, f) }

function walk (dir, out) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (e.isDirectory()) { if (!SKIP_DIRS.has(e.name)) walk(path.join(dir, e.name), out) } else out.push(path.join(dir, e.name))
  }
  return out
}
const files = walk(ROOT, [])
const CODE_EXT = new Set(['.js', '.cjs', '.mjs', '.html'])
// App-Code = alles, was in die App kommt (keine Tests/Werkzeuge)
const appCode = files.filter(function (f) {
  const r = rel(f)
  return CODE_EXT.has(path.extname(f)) && !/^(tests|scripts|security)\//.test(r)
})

/* ---------- 1. Netzwerk-Domains ---------- */
function loadAllowed () {
  return fs.readFileSync(path.join(ROOT, 'security', 'allowed-domains.txt'), 'utf8')
    .split(/\r?\n/).map(function (l) { return l.trim() }).filter(function (l) { return l && l[0] !== '#' })
}
const allowed = loadAllowed()
function hostAllowed (host) {
  host = host.toLowerCase()
  return allowed.some(function (a) {
    if (a.indexOf('*.') === 0) { const base = a.slice(2); return host === base || host.endsWith('.' + base) || host === a }
    return host === a
  })
}
const URL_RE = /\b(https?|wss?):\/\/([a-zA-Z0-9.*-]+)/g
for (const f of files) {
  const ext = path.extname(f)
  if (!CODE_EXT.has(ext) && ext !== '.md' && ext !== '.json') continue
  // vendor/kallubi-offline = gemeinsamer Protokollcode (kallubi-sign): Byte-Gleichheit per MANIFEST (Abschnitt 9), Quellkommentare der Krypto-Bibliotheken nennen Papier-URLs
  if (/^(security|tests)\//.test(rel(f)) || /^vendor\/kallubi-offline\//.test(rel(f)) || /package-lock\.json$/.test(f)) continue
  const txt = fs.readFileSync(f, 'utf8')
  let m
  while ((m = URL_RE.exec(txt))) {
    const scheme = m[1]; const host = m[2]
    if (host === 'localhost' || host === '127.0.0.1') { fail(rel(f) + ': lokale URL ' + m[0]); continue }
    if (!hostAllowed(host)) fail(rel(f) + ': Domain nicht erlaubt: ' + host)
    if ((scheme === 'http' || scheme === 'ws') && CODE_EXT.has(ext)) fail(rel(f) + ': unverschlüsselt (' + scheme + '://) ' + host)
  }
}

/* ---------- 2. Gefährliche Muster im App-Code ---------- */
const BAD = [
  [/\beval\s*\(/, 'eval()'],
  [/\bnew\s+Function\s*\(/, 'new Function()'],
  [/\.innerHTML\s*[+]?=/, 'innerHTML-Zuweisung'],
  [/\.outerHTML\s*=/, 'outerHTML-Zuweisung'],
  [/insertAdjacentHTML\s*\(/, 'insertAdjacentHTML()'],
  [/document\.write\s*\(/, 'document.write()'],
  [/require\(\s*['"](node:)?child_process['"]\s*\)/, 'child_process (Programme starten)'],
  [/require\(\s*['"](node:)?(net|dgram|tls|http|https)['"]\s*\)/, 'direkter Netzwerk-Socket'],
  [/nodeIntegration\s*:\s*true/, 'nodeIntegration:true'],
  [/contextIsolation\s*:\s*false/, 'contextIsolation:false'],
  [/sandbox\s*:\s*false/, 'sandbox:false'],
  [/webSecurity\s*:\s*false/, 'webSecurity:false'],
  [/allowRunningInsecureContent\s*:\s*true/, 'allowRunningInsecureContent'],
  [/enableRemoteModule/, 'remote-Modul'],
  [/setTimeout\(\s*['"]/, 'setTimeout mit String'],
  [/console\.(log|info|warn|error|debug)\([^)]*\b(mnemonic|seed|priv|wif|password|passphrase)\b/i, 'Log mit möglichem Geheimnis']
]
for (const f of appCode) {
  const lines = fs.readFileSync(f, 'utf8').split('\n')
  lines.forEach(function (line, i) {
    const code = line.replace(/^\s*(\/\/|\*).*$/, '') // reine Kommentarzeilen ignorieren
    BAD.forEach(function (b) { if (b[0].test(code)) fail(rel(f) + ':' + (i + 1) + ': ' + b[1]) })
  })
}

/* ---------- 3. Electron-Einstellungen + CSP ---------- */
const mainJs = fs.readFileSync(path.join(ROOT, 'main.js'), 'utf8')
;[[/sandbox\s*:\s*true/, 'sandbox:true'], [/contextIsolation\s*:\s*true/, 'contextIsolation:true'], [/nodeIntegration\s*:\s*false/, 'nodeIntegration:false'],
  [/setWindowOpenHandler/, 'setWindowOpenHandler'], [/will-navigate/, 'will-navigate-Schutz']].forEach(function (c) {
  if (!c[0].test(mainJs)) fail('main.js: ' + c[1] + ' fehlt')
})
const netHardJs = fs.readFileSync(path.join(ROOT, 'wallet-chromium-net.cjs'), 'utf8')
;['disable-background-networking', 'disable-component-update', 'disable-domain-reliability', 'disable-sync', 'no-pings', 'disable-quic', 'disable-crash-reporter', 'disable-breakpad', 'setSpellCheckerEnabled'].forEach(function (s) {
  if (netHardJs.indexOf(s) < 0) fail('wallet-chromium-net.cjs: ' + s + ' fehlt')
})
if (!/applyCommandLine\s*\(\s*app\s*\)/.test(mainJs)) fail('main.js: netHard.applyCommandLine(app) fehlt')
if (!/hardenSession\s*\(/.test(mainJs)) fail('main.js: netHard.hardenSession fehlt')
const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8')
const csp = (/http-equiv=["']Content-Security-Policy["']\s+content="([^"]+)"/i.exec(html) || [])[1]
if (!csp) fail('index.html: Content-Security-Policy fehlt')
else {
  const dir = {}
  csp.split(';').forEach(function (d) { const p = d.trim().split(/\s+/); if (p[0]) dir[p[0]] = p.slice(1) })
  if (!dir['default-src'] || dir['default-src'].join(' ') !== "'none'") fail("CSP: default-src muss 'none' sein")
  const sc = dir['script-src'] || []
  if (sc.join(' ') !== "'self'") fail("CSP: script-src muss genau 'self' sein (ist: " + sc.join(' ') + ')')
  if (!dir['connect-src'] || dir['connect-src'].join(' ') !== "'none'") fail("CSP: connect-src muss 'none' sein (Netzwerk nur im Main-Prozess)")
  if (/unsafe-eval/.test(csp)) fail('CSP: unsafe-eval')
  if ((dir['style-src'] || []).indexOf("'unsafe-inline'") >= 0) note("CSP: style-src erlaubt noch 'unsafe-inline' (nur Styles, kein Skript – bekannt)")
}
if (/<script(?![^>]*\bsrc=)[^>]*>/i.test(html)) fail('index.html: Inline-<script> gefunden')
const onAttr = html.match(/\son[a-z]+\s*=\s*["']/gi)
if (onAttr) fail('index.html: Inline-Event-Handler ' + onAttr.join(','))

/* ---------- 9. Offline senden (Beta, nur Testnet): gemeinsamer Protokollcode unverändert, Watch-only ohne Geheimnisse, Mainnet aus ---------- */
{
  const vend = path.join(ROOT, 'vendor', 'kallubi-offline')
  const lines = fs.readFileSync(path.join(vend, 'MANIFEST.sha256'), 'utf8').trim().split('\n')
  lines.forEach(function (line) {
    const parts = line.trim().split(/\s+/)
    const p = path.join(vend, parts[1])
    if (!fs.existsSync(p) || crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex') !== parts[0]) fail('Offline-Protokollcode weicht vom MANIFEST ab: ' + parts[1])
  })
  const bundle = fs.readFileSync(path.join(vend, 'kallubi-offline.js'), 'utf8')
  if (!/MAINNET_ENABLED\s*=\s*true/.test(bundle) || /MAINNET_ENABLED\s*=\s*false/.test(bundle)) fail('MAINNET_ENABLED ist nicht true (Freigabe Kallubi 2.12.2026: Mainnet mit PC-Signer)')
  bundle.split('\n').forEach(function (line, i) {
    const code = line.replace(/^\s*(\/\/|\*|\/\*).*$/, '')
    if (/\bfetch\s*\(|XMLHttpRequest|WebSocket|\brequire\s*\(|process\.env|\bimport\s*\(/.test(code)) fail('vendor/kallubi-offline/kallubi-offline.js:' + (i + 1) + ': Netz-/System-Zugriff im Protokollcode')
  })
  const own = ['wallet-offline.cjs', 'ui-offline.js'].map(function (f) { return path.join(ROOT, f) })
  own.forEach(function (f) {
    if (!fs.existsSync(f)) { fail('Offline-Datei fehlt: ' + rel(f)); return }
    const txt = fs.readFileSync(f, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '')
    if (/mnemonic|wallet-store|wallet-derive|PrivateKey|decryptSeed|passphrase|\bseed\b|\bWIF\b/i.test(txt)) fail('Offline-Code berührt Seed/Schlüssel-Funktionen: ' + rel(f))
    if (/whatsonchain/i.test(txt)) fail('Dienstname im Offline-Code: ' + rel(f))
    if (/clipboard|openExternal|navigator\.share|window\.open|localStorage|sessionStorage/.test(txt)) fail('Offline-Code nutzt Zwischenablage/Links/Browser-Speicher: ' + rel(f))
  })
  const uiTxt = fs.existsSync(path.join(ROOT, 'ui-offline.js')) ? fs.readFileSync(path.join(ROOT, 'ui-offline.js'), 'utf8') : ''
  if (/\.innerHTML|insertAdjacentHTML/.test(uiTxt)) fail('ui-offline.js: HTML-Einfügung')
  // Die Kamera ist die EINZIGE Browser-Berechtigung: nur Video, nur Hauptfenster, zeitlich begrenzt
  if (!/function cameraPermitted/.test(mainJs) || !/perm !== 'media'/.test(mainJs) || !/cameraUntil/.test(mainJs)) fail('main.js: Kamera-Ausnahme fehlt oder ist nicht eingegrenzt')
  if ((mainJs.match(/setPermission(Request|Check)Handler\(\s*function \(\w+, \w+, (cb|_origin), details\)/g) || []).length !== 2) fail('main.js: Berechtigungs-Handler weichen vom geprüften Muster ab')
  const wo = fs.readFileSync(path.join(ROOT, 'wallet-offline.cjs'), 'utf8')
  if (!/off\.limitsFor\(/.test(wo) || /BETA_MAX_SEND_SATS/.test(wo)) fail('wallet-offline.cjs: Betragsgrenze je Netz (limitsFor) fehlt')
  if (!/off\.assertNetworkAllowed\(/.test(wo) || !/NET_MISMATCH/.test(wo) || !/getWalletNet\(\) !== n/.test(wo)) fail('wallet-offline.cjs: Netz-Bindung (Freigabe + gleiches Netz wie die Wallet) fehlt')
  if (/MAINNET_ENABLED\s*=[^=]/.test(wo) || /MAINNET_ENABLED\s*=[^=]/.test(uiTxt)) fail('wallet-offline.cjs/ui-offline.js: Freigabe-Schalter darf nur im gemeinsamen Protokollcode stehen')
}

/* ---------- 10. Keine Anbieternamen in sichtbaren Texten (UI, Fehlertexte) ---------- */
{
  const uiFiles = ['index.html', 'renderer.js', 'offline-strings.js', 'ui-offline.js'].concat(fs.readdirSync(ROOT).filter(function (f) { return /^ui-.*\.js$/.test(f) }))
  Array.from(new Set(uiFiles)).forEach(function (f) {
    const p = path.join(ROOT, f)
    if (!fs.existsSync(p)) return
    fs.readFileSync(p, 'utf8').split('\n').forEach(function (line, i) {
      if (/^\s*(\/\/|\*|\/\*)/.test(line) || /https?:\/\//.test(line)) return // Kommentare und reine Link-Ziele
      if (/whatsonchain|\bWoC\b/i.test(line.replace(/\/\/.*$/, '').replace(/['"]woc['"]/g, '')) && !/^\s*<option value="woc"/.test(line)) fail(f + ':' + (i + 1) + ': Anbietername in sichtbarem Text')
    })
  })
  ;['wallet-chain.cjs', 'wallet-core.cjs', 'wallet-offline.cjs'].forEach(function (f) {
    fs.readFileSync(path.join(ROOT, f), 'utf8').split('\n').forEach(function (line, i) {
      if (/^\s*(\/\/|\*|\/\*)/.test(line)) return
      if (/new Error\([^)]*(whatsonchain|\bwoc\b)/i.test(line) || /['"`][^'"`]*\(WhatsOnChain/i.test(line)) fail(f + ':' + (i + 1) + ': Anbietername in Fehlertext')
    })
  })
}

/* ---------- 4. Abhängigkeiten ---------- */
function depsState () {
  const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'))
  const lockFile = path.join(ROOT, 'package-lock.json')
  const lock = JSON.parse(fs.readFileSync(lockFile, 'utf8'))
  const packages = {}
  const hosts = new Set()
  Object.keys(lock.packages || {}).sort().forEach(function (k) {
    if (!k) return
    const p = lock.packages[k]
    packages[k.replace(/^node_modules\//, '')] = { version: p.version, integrity: p.integrity || null, dev: !!p.dev, hasInstallScript: !!p.hasInstallScript }
    if (p.resolved) hosts.add(new URL(p.resolved).host)
  })
  return {
    dependencies: pkg.dependencies || {},
    devDependencies: pkg.devDependencies || {},
    scripts: pkg.scripts || {},
    lockSha256: crypto.createHash('sha256').update(fs.readFileSync(lockFile)).digest('hex'),
    registryHosts: Array.from(hosts).sort(),
    installScripts: Object.keys(packages).filter(function (k) { return packages[k].hasInstallScript }),
    packageCount: Object.keys(packages).length,
    packages: packages
  }
}
const snapFile = path.join(ROOT, 'security', 'deps-snapshot.json')
const cur = depsState()
if (process.argv.indexOf('--update-snapshot') >= 0) {
  fs.writeFileSync(snapFile, JSON.stringify(Object.assign({ note: 'Nur nach Review aktualisieren: node scripts/security-check.js --update-snapshot' }, cur), null, 2) + '\n')
  console.log('Snapshot geschrieben: ' + rel(snapFile) + ' (' + cur.packageCount + ' Pakete)')
}
cur.registryHosts.forEach(function (h) { if (h !== 'registry.npmjs.org') fail('package-lock: Paketquelle nicht npmjs: ' + h) })
if (!fs.existsSync(snapFile)) fail('security/deps-snapshot.json fehlt (einmal mit --update-snapshot erzeugen)')
else {
  const snap = JSON.parse(fs.readFileSync(snapFile, 'utf8'))
  ;['dependencies', 'devDependencies', 'scripts'].forEach(function (key) {
    const a = snap[key] || {}; const b = cur[key]
    new Set(Object.keys(a).concat(Object.keys(b))).forEach(function (n) {
      if (a[n] !== b[n]) fail('package.json ' + key + ': ' + n + ' ' + (a[n] || '(neu)') + ' → ' + (b[n] || '(entfernt)'))
    })
  })
  const sp = snap.packages || {}
  new Set(Object.keys(sp).concat(Object.keys(cur.packages))).forEach(function (n) {
    const a = sp[n]; const b = cur.packages[n]
    if (!a) fail('Neues Paket im Lockfile: ' + n + '@' + b.version)
    else if (!b) fail('Paket entfernt: ' + n)
    else if (a.version !== b.version || a.integrity !== b.integrity) fail('Paket geändert: ' + n + ' ' + a.version + ' → ' + b.version)
  })
  if (snap.lockSha256 !== cur.lockSha256 && !problems.some(function (p) { return /Paket|package\.json/.test(p) })) note('package-lock.json geändert (nur Formatierung/Metadaten)')
}
if (cur.installScripts.length) note('Pakete mit Installations-Skript: ' + cur.installScripts.join(', '))

/* ---------- 5. Geheimnisse ---------- */
const SECRET_NAME = /(\.wif$|seed|mnemonic|\.env($|\.)|\.pem$|\.key$|id_rsa|token|secret|\.enc\.json$|wallets-index.*\.json$|testnet-wallet\.json$|timelocks\.json$)/i
for (const f of files) {
  const r = rel(f)
  if (/^(tests|scripts|security)\//.test(r) && !/\.(wif|pem|key|env)$/i.test(r)) continue
  // r5: Quellcode-Datei mit „seed“ im Namen (nur Prüf-Logik, keine Daten) – genau diese eine, als .cjs-Code
  if (r === 'wallet-seedcheck.cjs') continue
  if (SECRET_NAME.test(path.basename(f))) fail('Verdächtige Datei (Geheimnis?): ' + r)
}
const WIF_RE = /\b[5KLc][1-9A-HJ-NP-Za-km-z]{50,51}\b/
const HEX64_RE = /\b[0-9a-f]{64}\b/i
for (const f of files) {
  if (!CODE_EXT.has(path.extname(f)) && path.extname(f) !== '.json' && path.extname(f) !== '.txt') continue
  if (/package-lock\.json$|deps-snapshot\.json$/.test(f)) continue
  const txt = fs.readFileSync(f, 'utf8')
  if (WIF_RE.test(txt)) fail(rel(f) + ': enthält etwas, das wie ein WIF-Schlüssel aussieht')
  if (/^(tests)\//.test(rel(f))) continue
  const m = HEX64_RE.exec(txt)
  if (m) note(rel(f) + ': 64-stelliger Hex-Wert (txid oder Schlüssel?) – bitte prüfen')
}

/* ---------- Ergebnis ---------- */
console.log('Kallubi Sicherheits-Check')
console.log('  Dateien geprüft: ' + files.length + ' (App-Code: ' + appCode.length + ')')
console.log('  Erlaubte Domains: ' + allowed.join(', '))
console.log('  Pakete im Lockfile: ' + cur.packageCount)
notes.forEach(function (n) { console.log('  Hinweis: ' + n) })
if (problems.length) {
  console.log('\nPROBLEME (' + problems.length + '):')
  problems.forEach(function (p) { console.log('  ✗ ' + p) })
  process.exit(1)
}
console.log('\n  ✓ keine Probleme gefunden')
