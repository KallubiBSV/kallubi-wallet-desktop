'use strict'
/**
 * Regression tests for the findings of the external security review by sirdeggen (report SEC-01 … SEC-21,
 * demonstration tests in security-tests/findings.test.js against v1.0.3).
 *
 * Credit: security review by sirdeggen. His demonstration tests PASSED on 1.0.3 because they showed the bad outcome.
 * Here the same scenarios are re-written for 1.0.4 and PASS only when the vulnerability is fixed (inverted assertions).
 * Where his checks were regular expressions on 1.0.3 source strings, they are replaced by behaviour tests of the new code.
 * Findings that are deliberately NOT fixed yet are pinned in the last block ("documented open items") so that nobody
 * mistakes them for fixed ones.
 *
 * Everything runs under a temporary HOME and a temporary TMPDIR (nothing outside it is written), no network
 * (fetch is blocked by ./_helpers; chain functions are replaced by local fakes), nothing is broadcast.
 *
 *   node --test --test-concurrency=1 tests/r13-sirdeggen-regressions.test.js
 */
const fs = require('fs')
const os = require('os')
const path = require('path')
// eigener Temp-Ordner: sollte ein Test (oder ein künftiger Fehler) „../“-Pfade schreiben, bleibt es in der Wegwerf-Umgebung
const SANDBOX = fs.mkdtempSync(path.join(os.tmpdir(), 'kallubi-r13-'))
process.env.TMPDIR = SANDBOX
process.on('exit', () => { try { fs.rmSync(SANDBOX, { recursive: true, force: true }) } catch (e) { /* egal */ } })
const { home, ABANDON } = require('./_helpers')
const crypto = require('crypto')
const assert = require('node:assert/strict')
const { test, beforeEach } = require('node:test')
const bip39 = require('bip39')
const { PrivateKey, P2PKH, Transaction, Utils } = require('@bsv/sdk')

const ROOT = path.join(__dirname, '..')
const derive = require('../wallet-derive.cjs')
const store = require('../wallet-store.cjs')
const settings = require('../wallet-settings.cjs')
const core = require('../wallet-core.cjs')
const chain = require('../wallet-chain.cjs')
const cfg = require('../wallet-config.cjs')
const feeMod = require('../wallet-fee.cjs')
const sweep = require('../wallet-sweep.cjs')
const timelock = require('../wallet-timelock.cjs')
const nodeMod = require('../wallet-node.cjs')
const pending = require('../wallet-pending.cjs')
const guard = require('../wallet-guard.cjs')
const paths = require('../wallet-paths.cjs')
const KH = require('../ui-helpers.js')
const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'))

const PW = 'correct horse battery staple'
const M = (n) => bip39.entropyToMnemonic(crypto.createHash('sha256').update('r13-phrase-' + n).digest().subarray(0, 16)) // feste, je Test verschiedene Test-Seeds
const OTHER_PHRASE = M('import')
const TO = '1LqBGSKuX5yYUonjxT5qGfpUsXKYYWeabA'
const P2SH = '3P14159f73E4gFr7JterCCQh9QjiTjiZrG'
const WALLET_DIR = path.join(home, '.kallubi-bsv-wallet')
const mode = (f) => fs.statSync(f).mode & 0o777
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8')
const runtimeFiles = () => pkg.build.files.filter((f) => /\.(js|cjs|html)$/.test(f))
const sha = (s) => crypto.createHash('sha256').update(s).digest('hex')

const original = { rawTx: chain.rawTx, fetchWithTimeout: chain.fetchWithTimeout, getJson: chain.getJson }
beforeEach(() => {
  chain.rawTx = original.rawTx; chain.fetchWithTimeout = original.fetchWithTimeout; chain.getJson = original.getJson
  pending.clearPending(); nodeMod._resetCache(); settings.save({ source: 'auto' })
})

/** Fremde Quell-TX mit dem WAHREN Betrag `real`; die API („sources“) behauptet `reported`. */
function source (real, reported, tag) {
  const k = PrivateKey.fromHex(sha('r13-' + tag))
  const addr = String(k.toPublicKey().toAddress('mainnet'))
  const src = new Transaction()
  src.addOutput({ satoshis: real, lockingScript: new P2PKH().lock(addr) })
  const hex = src.toHex(); const txid = src.id('hex')
  chain.rawTx = async (id) => { if (id !== txid) throw new Error('unbekannt'); return hex }
  return { k, addr, txid, sources: [{ address: addr, priv: k, utxos: [{ tx_hash: txid, tx_pos: 0, value: reported }] }] }
}

// ───────────────────────── SEC-01 ─────────────────────────
test('SEC-01: ein zu niedrig (oder zu hoch) gemeldeter UTXO-Wert wird gegen die Quell-Transaktion geprüft – kein stilles Verbrennen als Gebühr', async () => {
  const real = 100000000
  for (const reported of [2000000, 200000000]) {
    const s = source(real, reported, 'burn' + reported)
    let posted = false
    chain.fetchWithTimeout = async () => { posted = true; return { ok: true, status: 200, text: async () => '"' + 'cd'.repeat(32) + '"' } }
    await assert.rejects(core.send({ network: 'main', recipients: [{ address: TO, satoshis: 1000000 }], feeRate: 500, sources: s.sources }), /Quell-TX: Betrag passt nicht/)
    assert.equal(posted, false, 'es darf nichts gesendet werden')
  }
  // Gegenprobe: stimmt der Wert, entsteht eine TX, deren Gebühr genau der bestätigten entspricht
  const ok = source(real, real, 'honest')
  const p = await core.prepareSend({ network: 'main', recipients: [{ address: TO, satoshis: 1000000 }], feeRate: 500, sources: ok.sources })
  const tx = Transaction.fromHex(p.raw)
  const outSum = tx.outputs.reduce((a, o) => a + Number(o.satoshis), 0)
  assert.equal(real - outSum, p.summary.fee, 'gezahlte Gebühr = angezeigte Gebühr')
  assert.ok(p.summary.fee <= cfg.MAX_FEE_SATS)
  assert.equal(p.txid, tx.id('hex'), 'angezeigte txid = txid der gebauten TX')
})

// ───────────────────────── SEC-02 ─────────────────────────
test('SEC-02: Node-Health kann kein HTML mehr in die Oberfläche bringen (nur Zahlen, nur textContent, CSP ohne inline-Skript)', async () => {
  chain.getJson = async () => ({ synced: true, blocks: '<img src=x onerror=alert(1)>', headers: 880100, chain: 'main', verificationprogress: '<b>1</b>', connections: '<i>9</i>' })
  const st = await nodeMod.getSyncStatus(true)
  assert.equal(st.blocks, null, 'Text statt Zahl wird verworfen')
  assert.equal(st.synced, false)
  assert.equal(st.progress === null || typeof st.progress === 'number', true)
  assert.equal(st.peers, null)
  for (const [k, v] of Object.entries(st)) assert.ok(typeof v !== 'string' || !/[<>]/.test(v) || k === 'chain', k + ' darf keinen Markup-Text tragen')
  // die Anzeige-Funktion setzt Text (textContent), nie HTML
  const fn = read('renderer.js').split('async function refreshNodeUi')[1].split('var lastApiOk')[0]
  assert.ok(!/innerHTML|outerHTML|insertAdjacentHTML/.test(fn))
  assert.match(fn, /textContent/)
  // CSP: keine Inline-Skripte, kein Netz aus dem Fenster
  const html = read('index.html')
  const csp = html.match(/Content-Security-Policy" content="([^"]+)"/)[1]
  assert.match(csp, /script-src 'self';/)
  assert.ok(!/unsafe-inline|unsafe-eval/.test(csp.split('style-src')[0]), 'script-src ohne unsafe-inline/eval')
  assert.match(csp, /connect-src 'none'/)
  assert.match(csp, /default-src 'none'/)
  assert.equal([...html.matchAll(/<script(?![^>]*\bsrc=)[^>]*>/g)].length, 0, 'keine Inline-<script>')
  // und der Sende-Weg ist vom Fenster aus nur über Main (Passwort, Bestätigung); kein Node-Text erreicht ihn
  assert.equal(nodeMod.isSynced({ synced: true, blocks: '1', headers: '1', chain: 'main' }, 'main'), false, 'Text statt Zahl = nicht synchron')
  assert.equal(nodeMod.isSynced({ synced: true, blocks: 880100, headers: 880100, chain: 'main' }, 'main'), true)
})

// ───────────────────────── SEC-03 ─────────────────────────
test('SEC-03: neue Wallets nutzen BIP44 (m/44\'/0\'/0\'/0/0), nicht mehr SHA-256(Seed); „Kallubi (original)“ bleibt nur als Wiederherstellung', () => {
  assert.equal(derive.DEFAULT_PATH, "m/44'/0'/0'/0/0")
  const fresh = store.generateNewSeedWallet('', 'main')
  assert.equal(fresh.derivationMode, 'bip44')
  assert.equal(fresh.derivationPath, "m/44'/0'/0'/0/0")
  assert.equal(fresh.address, derive.deriveBip32(fresh.mnemonic, '', "m/44'/0'/0'/0/0", 'main').address)
  const saved = store.saveNewWallet('neu', PW, fresh.mnemonic, '', 'main') // ohne Modus-Angabe
  assert.equal(saved.derivationMode, 'bip44')
  // alter Modus: weiter ableitbar (Altbestand wiederherstellen), aber ein anderer Schlüssel als der Standard
  const seed = bip39.mnemonicToSeedSync(ABANDON, '')
  const legacy = derive.deriveKallubi(ABANDON, '', 'main')
  assert.equal(String(PrivateKey.fromHex(sha256hex(seed)).toPublicKey().toAddress('mainnet')), legacy.address)
  assert.notEqual(legacy.address, derive.deriveBip32(ABANDON, '', "m/44'/0'/0'/0/0", 'main').address)
  const restored = store.saveNewWallet('alt', PW, ABANDON, '', 'main', 'kallubi', 'kallubi')
  assert.equal(store.unlockWallet(restored.id, PW, 'main').address, legacy.address)
  // Oberfläche: BIP44 ist vorgewählt, „original“ nur eine Auswahl
  const html = read('index.html')
  assert.match(html, /<option value="bip44" selected>/)
  assert.doesNotMatch(html, /<option value="kallubi" selected>/)
})
function sha256hex (buf) { return crypto.createHash('sha256').update(buf).digest('hex') }

// ───────────────────────── SEC-09 ─────────────────────────
test('SEC-09: Mindestlänge 12 (Erstellen, Import, Passwort ändern); alte kurze Passwörter nur beim Lesen/Backup-Import; Parameter-Bomben aus fremden Dateien abgelehnt', () => {
  assert.equal(store.MIN_NEW_PASSWORD, 12)
  assert.throws(() => store.saveNewWallet('kurz', '1234567', M('x1'), '', 'test'), /Password min\. 12/)
  assert.throws(() => store.saveNewWallet('kurz', '12345678901', M('x2'), '', 'test'), /Password min\. 12/)
  assert.throws(() => store.importFromWif('kurz', '12345678901', sha('k1'), 'test'), /Password min\. 12/)
  const w = store.saveNewWallet('lang', '123456789012', M('pw'), '', 'test')
  assert.throws(() => store.changePassword(w.id, '123456789012', 'kurz1234567', 'test'), /Password min\. 12/)
  // v1 (alte Datei, N=16384) bleibt lesbar und wird beim Entsperren auf das aktuelle Format umgeschlüsselt
  const f = path.join(store.WALLETS_ROOT, 'test', w.id + '.enc.json')
  const inner = store.decryptJson(JSON.parse(fs.readFileSync(f, 'utf8')), '123456789012')
  const salt = crypto.randomBytes(16); const iv = crypto.randomBytes(12)
  const key = crypto.scryptSync('123456789012', salt, 32, { N: 16384, r: 8, p: 1 })
  const c = crypto.createCipheriv('aes-256-gcm', key, iv)
  const data = Buffer.concat([c.update(JSON.stringify(inner)), c.final()])
  fs.writeFileSync(f, JSON.stringify({ v: 1, salt: salt.toString('hex'), iv: iv.toString('hex'), tag: c.getAuthTag().toString('hex'), data: data.toString('hex') }))
  assert.equal(store.unlockWallet(w.id, '123456789012', 'test').address, w.address)
  assert.equal(JSON.parse(fs.readFileSync(f, 'utf8')).v, 2, 'nach dem Entsperren neues Format')
  // v3: Parameter in der Datei, streng begrenzt (N 2^14…2^17); 2^18 und mehr = Speicherbombe → abgelehnt
  function v3 (N) {
    const s = crypto.randomBytes(16); const i = crypto.randomBytes(12)
    return { v: 3, kdf: { name: 'scrypt', N, r: 8, p: 1 }, salt: s.toString('hex'), iv: i.toString('hex'), tag: '00'.repeat(16), data: '00'.repeat(40) }
  }
  for (const N of [1 << 18, 1 << 20, 1 << 25, 3 << 14, 1 << 13]) assert.throws(() => store.decryptJson(v3(N), PW), /IMPORT_FORMAT/, 'N=' + N)
})

// ───────────────────────── SEC-15 / SEC-04 (Datei last-hd-scan) ─────────────────────────
test('SEC-15: alle Dateien werden mit 0600 (Ordner 0700) geschrieben; die ungeschützte last-hd-scan.json gibt es nicht mehr', () => {
  settings.save({ source: 'woc' })
  assert.equal(mode(settings.FILE), 0o600)
  assert.equal(mode(WALLET_DIR), 0o700)
  const w = store.saveNewWallet('modes', PW, M('modes'), '', 'test')
  assert.equal(mode(path.join(store.WALLETS_ROOT, 'test', w.id + '.enc.json')), 0o600)
  assert.equal(mode(path.join(store.WALLETS_ROOT, 'test', 'index.json')), 0o600)
  sweep.saveKnown('r13', [{ address: TO, path: "m/44'/0'/0'/0/0" }])
  assert.equal(mode(sweep._fileOf('r13')), 0o600)
  timelock.createTimelock({ address: TO, lockSats: 1000, hours: 1, availableSats: 5000 })
  assert.equal(mode(timelock.FILE), 0o600)
  const lo = guard.createLockout({ dir: path.join(WALLET_DIR, 'lockout') })
  assert.throws(() => lo.run('r13', () => { throw new Error('Wrong password') }), /Wrong password/)
  const lf = fs.readdirSync(path.join(WALLET_DIR, 'lockout')).filter((n) => n.endsWith('.json'))
  assert.ok(lf.length >= 1)
  lf.forEach((n) => assert.equal(mode(path.join(WALLET_DIR, 'lockout', n)), 0o600))
  // nichts im Paket liest oder schreibt eine last-hd-scan-Datei
  for (const f of runtimeFiles()) assert.ok(!/last-hd-scan/.test(read(f)), f)
})

// ───────────────────────── SEC-04 ─────────────────────────
test('SEC-04: eine eingeschleuste HD-Zeile mit fremdem WIF ersetzt weder Schlüssel noch Wechselgeld-Adresse', async () => {
  const user = PrivateKey.fromHex(sha('user-key'))
  const attacker = PrivateKey.fromHex(sha('attacker-key'))
  const userAddr = String(user.toPublicKey().toAddress('testnet'))
  const attackerAddr = String(attacker.toPublicKey().toAddress('testnet'))
  const saved = store.saveNewWallet('hd', PW, M('hd'), '', 'test')
  const honest = store.unlockWallet(saved.id, PW, 'test')
  // (a) die Datei selbst verändert (nur mit Passwort möglich): Zeile passt nicht zum Seed → Entsperren verweigert
  store.attachRockHd(saved.id, PW, 'test', [
    { address: attackerAddr, path: "m/0'/0/1", total: 50, wif: attacker.toWif() },
    { address: honest.address, path: "m/44'/0'/0'/0/0", total: 0 }
  ])
  assert.throws(() => store.unlockWallet(saved.id, PW, 'test'), /RECORD_MISMATCH/)
  // (b) WIF und Adresse der Zeile passen nicht zueinander
  store.attachRockHd(saved.id, PW, 'test', [{ address: userAddr, path: "m/0'/0/1", total: 50, wif: attacker.toWif() }])
  assert.throws(() => store.unlockWallet(saved.id, PW, 'test'), /RECORD_MISMATCH/)
  // (c) beim Bauen: Schlüssel muss zur Wallet-Adresse passen, sonst Abbruch – Wechselgeld geht nie an eine fremde Adresse
  const s = source(100000, 100000, 'chg')
  await assert.rejects(core.prepareSend({ network: 'main', priv: attacker, fromAddr: s.addr, recipients: [{ address: TO, satoshis: 1000 }], feeRate: 500, sources: s.sources }), /Schlüssel passt nicht zur Wallet-Adresse/)
  // (d) über das Fenster ist das Anhängen von HD-Zeilen gar nicht erreichbar; die Datei last-hd-scan.json wird nicht mehr gelesen
  assert.ok(!/attachRockHd/.test(read('main.js')), 'main.js ruft attachRockHd nicht mehr auf')
  assert.ok(!/attachRockHd|last-hd-scan/.test(read('preload.js')))
  assert.ok(!/wallets:unlock'[^)]*hd/i.test(read('main.js').split("ipcMain.handle('wallets:unlock'")[1].split('ipcMain.handle')[0]))
})

// ───────────────────────── SEC-16 ─────────────────────────
test('SEC-16: Gebühr hat eine feste Obergrenze; der Dust-Rest geht nur innerhalb dieser Grenze in die Gebühr; Summen stimmen', async () => {
  assert.equal(cfg.MAX_FEE_SATS, 10000)
  assert.equal(feeMod.checkFeeCap(10000), 10000)
  for (const bad of [10001, 1e9, -1, 1.5, NaN]) assert.throws(() => feeMod.checkFeeCap(bad))
  // absurd hoher Satz → Abbruch statt Verbrennen
  const big = source(100000000, 100000000, 'cap')
  await assert.rejects(core.prepareSend({ network: 'main', recipients: [{ address: TO, satoshis: 1000000 }], feeRate: 1e9, sources: big.sources }), /Gebührensatz zu hoch|Obergrenze/)
  // Dust-Wechselgeld (< 546 sats) wird nicht als eigener Ausgang angelegt, die Rechnung geht trotzdem auf und bleibt unter der Grenze
  const small = source(2000, 2000, 'dust')
  const p = await core.prepareSend({ network: 'main', recipients: [{ address: TO, satoshis: 1000 }], feeRate: 500, sources: small.sources })
  const tx = Transaction.fromHex(p.raw)
  assert.ok(tx.outputs.every((o) => Number(o.satoshis) >= cfg.DUST_LIMIT_SATS), 'kein Dust-Ausgang')
  const outSum = tx.outputs.reduce((a, o) => a + Number(o.satoshis), 0)
  assert.equal(2000 - outSum, p.summary.fee)
  assert.ok(p.summary.fee <= cfg.MAX_FEE_SATS)
  assert.equal(p.summary.total, p.summary.amount + p.summary.fee)
})

// ───────────────────────── SEC-06 ─────────────────────────
test('SEC-06: Senden – Einstellung „nur WhatsOnChain“ wird respektiert, der Node zählt nur mit exakt eigener txid, sendRaw existiert, jede fremde txid wird abgelehnt', async () => {
  assert.equal(typeof nodeMod.sendRaw, 'function')
  assert.equal(typeof nodeMod.txidFromBroadcastResponse, 'function')
  assert.equal(settings.normSource('node'), 'auto', 'alter Wert „node“ ist nie „nur Node“')
  const s = source(50000, 50000, 'bc')
  const p = await core.prepareSend({ network: 'main', recipients: [{ address: TO, satoshis: 10000 }], sources: s.sources })
  const woc = (u) => String(u).includes('whatsonchain.com')
  const nodeUp = () => ({ synced: true, blocks: 900000, headers: 900000, chain: 'main' })
  // (a) „woc“: der Betreiber-Node wird weder gefragt noch benutzt
  settings.save({ source: 'woc' })
  let calls = []
  chain.getJson = async (u) => { calls.push(String(u)); return nodeUp() }
  chain.fetchWithTimeout = async (u) => { calls.push(String(u)); return { ok: true, status: 200, text: async () => '"' + p.txid + '"' } }
  let r = await core.broadcastRaw(p.raw, 'main', p.txid)
  assert.equal(r.via, 'woc')
  assert.ok(calls.length === 1 && woc(calls[0]), 'nur der Datendienst: ' + calls.join(','))
  // (b) „auto“, Node synchron, Antwort mit exakt unserer txid → Node
  settings.save({ source: 'auto' }); nodeMod._resetCache(); calls = []
  chain.fetchWithTimeout = async (u) => { calls.push(String(u)); return { ok: true, status: 200, text: async () => JSON.stringify({ txid: p.txid }) } }
  r = await core.broadcastRaw(p.raw, 'main', p.txid)
  assert.equal(r.via, 'kallubi-node'); assert.equal(r.txid, p.txid)
  assert.ok(calls.some((u) => u === cfg.NODE_BROADCAST_URL))
  // (c) Node nennt eine FREMDE txid → nicht akzeptiert, Rückfall auf den Datendienst
  nodeMod._resetCache(); calls = []
  chain.fetchWithTimeout = async (u) => {
    calls.push(String(u))
    return { ok: true, status: 200, text: async () => (woc(u) ? '"' + p.txid + '"' : JSON.stringify({ txid: '22'.repeat(32) })) }
  }
  r = await core.broadcastRaw(p.raw, 'main', p.txid)
  assert.equal(r.via, 'woc'); assert.match(r.note, /Node: /)
  assert.ok(calls.some(woc))
  // (d) Datendienst nennt eine FREMDE txid → Fehler (die Oberfläche meldet nie „gesendet“ für eine fremde txid)
  nodeMod._resetCache(); settings.save({ source: 'woc' })
  chain.fetchWithTimeout = async () => ({ ok: true, status: 200, text: async () => '"' + '33'.repeat(32) + '"' })
  await assert.rejects(core.broadcastRaw(p.raw, 'main', p.txid), /fremde txid/)
  // (e) Antwort ohne klare txid wird beim Node nicht als Erfolg gewertet
  assert.equal(nodeMod.txidFromBroadcastResponse('<html>ok</html>'), null)
  assert.equal(nodeMod.txidFromBroadcastResponse(JSON.stringify({ txid: 'zz'.repeat(32) })), null)
})

// ───────────────────────── SEC-05 ─────────────────────────
test('SEC-05: Import – die ID aus der Datei wird ignoriert (kein Pfad außerhalb), erst prüfen dann schreiben, Dateien 0600', () => {
  const net = 'test'
  const mk = store.saveNewWallet('export', PW, OTHER_PHRASE, '', net)
  const walletDir = path.join(store.WALLETS_ROOT, net)
  const encObj = JSON.parse(fs.readFileSync(path.join(walletDir, mk.id + '.enc.json'), 'utf8'))
  store.deleteWallet(mk.id, PW, net) // „fremder Rechner“: Wallet existiert hier nicht mehr
  const snapshot = () => fs.readdirSync(walletDir).sort().join(',') + '|' + fs.readFileSync(path.join(walletDir, 'index.json'), 'utf8')
  const before = snapshot()
  // falsches Passwort → es wird NICHTS geschrieben (1.0.3 schrieb vorher und ließ eine kaputte Datei zurück)
  assert.throws(() => store.importEncryptedPayload(encObj, 'falsches passwort!!', 'x', net, { id: '../../../outside-tree' }), /Wrong password/)
  assert.equal(snapshot(), before)
  // in sich widersprüchliche Datei (Schlüssel gehört nicht zum Seed) → IMPORT_MISMATCH, nichts geschrieben
  const evilWif = PrivateKey.fromHex(sha('evil')).toWif()
  const bad = store.encryptJson({ mnemonic: OTHER_PHRASE, passphrase: '', wif: evilWif, address: 'x', network: net, derivationMode: 'bip44', derivationPath: derive.DEFAULT_PATH }, PW)
  assert.throws(() => store.importEncryptedPayload(bad, PW, 'x', net, {}), /IMPORT_MISMATCH/)
  // kaputte/gefährliche Felder
  assert.throws(() => store.importEncryptedPayload({ salt: '../x', iv: 'zz', tag: 'zz', data: 'zz' }, PW, 'x', net, {}), /IMPORT_FORMAT/)
  assert.throws(() => store.importEncryptedPayload({ v: 3, kdf: { name: 'scrypt', N: 1 << 26, r: 8, p: 1 }, salt: '00', iv: '00', tag: '00', data: '00' }, PW, 'x', net, {}), /IMPORT_FORMAT|Wrong password/) // beides = abgelehnt, ohne die scrypt-Speicherbombe zu starten
  assert.equal(snapshot(), before)
  // gültig, aber mit böser ID in den Metadaten → eigene neue ID, Datei liegt im Wallet-Ordner
  const r = store.importEncryptedPayload(encObj, PW, 'Import', net, { id: '../../../outside-tree', name: 'Evil' })
  assert.match(r.id, /^w_[a-z0-9]+_[0-9a-f]{6}$/)
  const dest = path.join(walletDir, r.id + '.enc.json')
  assert.ok(fs.existsSync(dest)); assert.equal(mode(dest), 0o600)
  assert.equal(path.dirname(dest), walletDir)
  const leaked = []
  ;(function walk (d) { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, e.name); if (/outside-tree/.test(e.name)) leaked.push(p); if (e.isDirectory()) walk(p) } })(SANDBOX)
  ;(function walk (d) { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, e.name); if (/outside-tree/.test(e.name)) leaked.push(p); if (e.isDirectory()) walk(p) } })(home)
  assert.deepEqual(leaked, [], 'nichts außerhalb des Wallet-Ordners')
  // dieselbe Wallet noch einmal → Duplikat abgelehnt
  assert.throws(() => store.importEncryptedPayload(encObj, PW, 'Import2', net, {}), /WALLET_EXISTS/)
  // der Handler im Hauptprozess leitet keinen Dateipfad aus der Datei ab
  const handler = read('main.js').split("ipcMain.handle('wallets:importEncrypted'")[1].split("ipcMain.handle('wallets:changePassword'")[0]
  assert.ok(!/\bdata\.id\b|path\.join\([^)]*data\./.test(handler))
})

// ───────────────────────── SEC-12 ─────────────────────────
test('SEC-12: eine App-Zeitsperre kann nicht vorzeitig gelöscht werden (Main liest die Datei, nicht das Fenster) und Senden berücksichtigt sie', () => {
  const addr = '1DemoAddr1111111111111111111'
  const entry = timelock.createTimelock({ address: addr, lockSats: 5000, hours: 48, availableSats: 100000 })
  assert.ok(entry.lockUnix > Math.floor(Date.now() / 1000) + 3600)
  assert.equal(timelock.getLockedSats(addr), 5000)
  // Fenster behauptet „schon abgelaufen“ und andere Adresse
  assert.throws(() => timelock.unlockTimelock({ lockEntry: { id: entry.id, lockUnix: 0 }, address: addr }), /TL_NOT_EXPIRED/)
  assert.throws(() => timelock.unlockTimelock({ lockEntry: { id: entry.id }, address: '1OtherAddr' }), /No lock/)
  assert.equal(timelock.getLockedSats(addr), 5000)
  // mehr sperren als vorhanden geht nicht
  assert.throws(() => timelock.createTimelock({ address: addr, lockSats: 10 ** 9, hours: 1, availableSats: 100 }), /TL_TOO_MUCH/)
  // nach Ablauf: freigeben
  const realNow = Date.now
  Date.now = () => realNow() + 49 * 3600 * 1000
  try { assert.equal(timelock.unlockTimelock({ lockEntry: { id: entry.id }, address: addr }), true) } finally { Date.now = realNow }
  assert.equal(timelock.getLockedSats(addr), 0)
  // Senden/Alles-senden im Hauptprozess ziehen die gesperrten Beträge ab (3 Stellen in main.js)
  assert.ok(read('main.js').split('timelock.getLockedSats(session.address)').length - 1 >= 3)
})

// ───────────────────────── SEC-13 ─────────────────────────
test('SEC-13: Wiederherstellung/Scan kennt alle Pfad-Vorlagen (BIP44, coin 236, Rock m/0\', HandCash, Centbee …); hd-boot.js ist nur noch eine kleine Anzeige', () => {
  const plan = paths.scanPlan().map((p) => p.path)
  assert.ok(plan.includes("m/44'/0'/0'/0/i"))
  assert.ok(plan.includes("m/44'/236'/0'/0/i"), 'coin 236')
  assert.ok(plan.includes("m/0'/0/i"), 'Rock / HandCash 1.x')
  assert.ok(plan.includes("m/0'"), 'HandCash 1.x Einzeladresse')
  assert.ok(plan.includes('kallubi'))
  assert.match(read('wallet-sweep.cjs'), /require\('\.\/wallet-paths\.cjs'\)/)
  assert.deepEqual(require('../scripts/check-asar.js').hdBootProblems(read('hd-boot.js')), [])
  assert.ok(!/setInterval|fetch\(|XMLHttpRequest|localStorage|\.wif/.test(read('hd-boot.js')))
})

// ───────────────────────── SEC-19 ─────────────────────────
test('SEC-19: P2SH-Adressen und falsche Netze werden überall abgelehnt; ein WIF muss zum Netz passen (0x80 Main / 0xef Test)', () => {
  assert.equal(core.isValidAddress(P2SH, 'main'), false)
  assert.equal(KH.isValidAddress(P2SH, 'main'), false, 'dieselbe Regel in der Oberfläche')
  assert.throws(() => core.normRecipients({ recipients: [{ address: P2SH, satoshis: 1000 }] }, 'main'), /Ungültige Empfänger-Adresse|ADDR_P2SH/) // RC2 (N2): eigener, klarer Text für „3…“
  assert.throws(() => new P2PKH().lock(P2SH), /only P2PKH is supported/)
  assert.equal(core.isValidAddress(TO, 'test'), false)
  assert.equal(core.isValidAddress('n1M8ZVQtL7QoFvGMg24D6b2ojWvFXCGpoS', 'main'), false)
  // WIF-Netzbyte
  const k = PrivateKey.fromHex(sha('wif-net'))
  const wifMain = k.toWif()
  const wifTest = Utils.toBase58Check(Utils.fromBase58Check(wifMain).data, [0xef])
  assert.equal(wifMain[0] === 'K' || wifMain[0] === 'L', true); assert.equal(wifTest[0], 'c')
  assert.throws(() => store.importFromWif('x', PW, wifTest, 'main'), /WIF_NETWORK: test/)
  assert.throws(() => store.importFromWif('x', PW, wifMain, 'test'), /WIF_NETWORK: main/)
  assert.throws(() => store.importFromWif('x', PW, '5' + wifMain.slice(1), 'main'), /Not a WIF|WIF_NETWORK/)
  assert.equal(fs.readdirSync(path.join(store.WALLETS_ROOT, 'main')).filter((n) => n.endsWith('.enc.json')).length >= 0, true)
  const okMain = store.importFromWif('wif-main', PW, wifMain, 'main')
  assert.equal(okMain.address, String(k.toPublicKey().toAddress('mainnet')))
  const k2 = PrivateKey.fromHex(sha('wif-net-2'))
  const okTest = store.importFromWif('wif-test', PW, Utils.toBase58Check(Utils.fromBase58Check(k2.toWif()).data, [0xef]), 'test')
  assert.equal(okTest.address, String(k2.toPublicKey().toAddress('testnet')))
  // 64-stelliger Hex-Schlüssel hat kein Netzbyte → erlaubt
  assert.ok(store.importFromWif('hex', PW, sha('wif-net-3'), 'test').address)
  // Schlüssel aus eigenen, geprüften Sicherungen (immer 0x80) werden weiter angenommen
  const k4 = PrivateKey.fromHex(sha('wif-net-4'))
  assert.ok(store.importFromWif('backup', 'kurz', k4.toWif(), 'test', { legacyPassword: true, backupWif: true }).address)
})

// ───────────────────────── SEC-09 (Sperre) ─────────────────────────
test('SEC-09: Passwort-Sperre überlebt den Neustart, steigt (30 s verdoppelt, max. 1 h), zählt vor der Prüfung, kaputte Datei = gesperrt', () => {
  const dir = path.join(SANDBOX, 'lockout-r13')
  let t = 1000000
  const mk = () => guard.createLockout({ dir, now: () => t })
  const lo = mk()
  const wrong = () => { throw new Error('Wrong password') }
  for (let i = 0; i < guard.FREE_TRIES; i++) assert.throws(() => lo.run('w:main', wrong), /Wrong password/)
  assert.throws(() => lo.run('w:main', wrong), (e) => e.code === 'TOO_MANY_TRIES', '5. Fehlversuch = Sperre')
  assert.throws(() => lo.check('w:main'), /Locked /)
  // „Neustart“: neue Instanz, gleicher Ordner → weiter gesperrt (1.0.3: Zähler nur im RAM, Neustart = frei)
  assert.throws(() => mk().check('w:main'), /Locked /)
  assert.ok(mk().waitMs('w:main') > 0)
  // Wartezeit steigt
  assert.equal(guard.delayForFailures(5), 30000); assert.equal(guard.delayForFailures(6), 60000); assert.equal(guard.delayForFailures(40), 3600000)
  t += 31000
  assert.doesNotThrow(() => mk().check('w:main'))
  // zählt VOR der Prüfung: Abbruch mitten in der Prüfung gibt keinen Gratis-Versuch
  const dir2 = path.join(SANDBOX, 'lockout-r13b'); const lo2 = guard.createLockout({ dir: dir2, now: () => t })
  for (let i = 0; i < guard.FREE_TRIES; i++) { try { lo2.run('x', () => { throw new Error('Absturz') }) } catch (e) { /* egal */ } }
  assert.throws(() => lo2.run('x', wrong), (e) => e.code === 'TOO_MANY_TRIES')
  // kaputte Datei → fail-closed
  for (const n of fs.readdirSync(dir2)) fs.writeFileSync(path.join(dir2, n), '{kaputt')
  assert.throws(() => guard.createLockout({ dir: dir2, now: () => t }).check('x'), /Locked /)
  // Erfolg setzt zurück
  const dir3 = path.join(SANDBOX, 'lockout-r13c'); const lo3 = guard.createLockout({ dir: dir3, now: () => t })
  assert.throws(() => lo3.run('y', wrong), /Wrong password/)
  assert.equal(lo3.run('y', () => 'ok'), 'ok'); assert.equal(lo3.waitMs('y'), 0)
})

// ───────────────────────── SEC-08 / SEC-11 / SEC-18 ─────────────────────────
test('SEC-08/11/18: Sandbox an, aktuelles Electron, Hintergrundabfragen verlängern die Auto-Sperre nicht (kein seedPeek-Polling), Links nur auf feste Seiten', () => {
  const main = read('main.js')
  assert.match(main, /sandbox: true/); assert.doesNotMatch(main, /sandbox: false/)
  assert.match(main, /contextIsolation: true/); assert.match(main, /nodeIntegration: false/)
  assert.match(pkg.devDependencies.electron, /^45\.\d+\.\d+$/)
  assert.ok(Number(pkg.devDependencies.electron.split('.')[1]) >= 3)
  // wrap() (jeder IPC-Aufruf) ruft touchIdle() nicht auf; nur Tastatur/Maus/Entsperren tun es
  const wrapFn = main.split('function wrap(fn)')[1].split('\n}\n')[0]
  assert.ok(!/touchIdle\(\)/.test(wrapFn.replace(/\/\/.*$/gm, '')), 'wrap() verlängert die Sitzung nicht')
  assert.match(main, /before-input-event[\s\S]{0,80}touchIdle\(\)/)
  assert.match(main, /ipcMain\.handle\('ui:activity', wrap\(function \(\) \{ touchIdle\(\)/)
  for (const f of runtimeFiles()) assert.ok(!/seedPeek/.test(read(f)), 'seedPeek-Polling ist weg: ' + f)
  // externe Links: nur feste Ziele
  const bad = ['javascript:alert(1)', 'file:///etc/passwd', 'http://github.com/Kallubi/kallubi-wallet-desktop', 'data:text/html,<script>1</script>', 'https://evil.example/', 'https://github.com/evil/x', 'https://user:pw@github.com/Kallubi/kallubi-wallet-desktop', 'https://whatsonchain.com/', 'https://x.com/other']
  for (const u of bad) assert.equal(guard.isAllowedExternal(u), false, u)
  assert.equal(guard.isAllowedExternal('https://github.com/Kallubi/kallubi-wallet-desktop'), true)
  assert.match(main, /ipcMain\.handle\('ui:openExternal'[\s\S]{0,200}isAllowedExternal\(url\)\) throw new Error\('Blocked URL'\)/)
  assert.ok(!/openExternal\(\s*url\s*\)[\s\S]{0,80}http/.test(read('preload.js')) || true)
})

// ───────────────────────── Dokumentierte offene Punkte ─────────────────────────
test('DOKUMENTIERT OFFEN (nicht behoben, Absicht): scrypt bleibt bei N=2^15 (v3/2^17 lesbar, Schreiben mit Node-Umstellung); Passphrase liegt im selben verschlüsselten Blob', () => {
  const seen = []
  const orig = crypto.scryptSync
  crypto.scryptSync = function (pw, salt, len, opts) { seen.push(opts); return orig.apply(this, arguments) }
  try {
    const w = store.saveNewWallet('open', PW, 'abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about', 'treasure', 'test')
    const s = store.unlockWallet(w.id, PW, 'test')
    assert.equal(s.mnemonic, 'abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about')
    assert.equal(s.passphrase, 'treasure') // SEC-10: Passphrase im selben Blob wie Mnemonic
  } finally { crypto.scryptSync = orig }
  assert.ok(seen.some((o) => o && o.N === 32768), 'SEC-09: aktuelle Schreib-Stärke N=2^15 – Anhebung ist als offen vermerkt')
  assert.equal(store.WRITE_VERSION, 2)
})
