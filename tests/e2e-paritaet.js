// Vollprüfung 1.0.4 – Desktop-Parität zu den Android-Web-Journey-Schritten, die die anderen E2E-Suiten nicht genau abdecken:
// Seed zeigen (falsch → nichts, richtig → genau die 12 Wörter, Verbergen), Löschen mit falschem Passwort (nichts gelöscht),
// Senden im TESTNET (Mainnet-Adresse abgelehnt, 0/negativ/Staub/zu viel, Max, Bestätigen ohne/falsches Passwort).
// Wegwerf-HOME, Wegwerf-Seed, Netz gesperrt, nichts wird gesendet, keine Seeds in der Ausgabe.
const { app, BrowserWindow, dialog } = require('electron')
const fs = require('fs'), path = require('path'), os = require('os')
const tmpHome = fs.mkdtempSync(path.join(os.tmpdir(), 'kallubi-e2e-par-'))
process.env.HOME = tmpHome; process.env.USERPROFILE = tmpHome
app.setPath('userData', path.join(tmpHome, 'electron'))
const ROOT = path.join(__dirname, '..')
const results = []
function ok (name, cond, extra) { results.push({ name, pass: !!cond }); console.log((cond ? 'PASS ' : 'FAIL ') + name + (cond ? '' : '  → ' + JSON.stringify(extra === undefined ? '' : extra).slice(0, 400))) }
const netTries = []
globalThis.fetch = async (u) => { netTries.push(String(u && u.url || u)); throw new Error('offline e2e') }
require(path.join(ROOT, 'main.js'))
const chain = require(path.join(ROOT, 'wallet-chain.cjs'))
const derive = require(path.join(ROOT, 'wallet-derive.cjs'))
const bip39 = require('bip39')
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const S = bip39.generateMnemonic(128); const W = S.split(' ')
const PATH_T = "m/44'/236'/0'/0/0", PATH_M = "m/44'/0'/0'/0/0"
const TADDR = derive.deriveBip32(S, '', PATH_T, 'test').address
const FUND = { [TADDR]: 1000000 }
const { Transaction, P2PKH, LockingScript, Utils } = require(path.join(ROOT, 'node_modules/@bsv/sdk'))
const SRC = new Map(); const UTXO = {}
Object.keys(FUND).forEach((a, i) => {
  const t = new Transaction()
  t.addInput({ sourceTXID: Utils.toHex(Array.from(require('crypto').randomBytes(32))), sourceOutputIndex: i, unlockingScript: LockingScript.fromHex('51'), sequence: 0xffffffff })
  t.addOutput({ satoshis: FUND[a], lockingScript: new P2PKH().lock(a) })
  const id = t.id('hex'); SRC.set(id, t.toHex()); UTXO[a] = [{ tx_hash: id, tx_pos: 0, value: FUND[a], height: 880000 }]
})
chain.addressesUsed = async (a) => new Map(a.map((x) => [x, FUND[x] ? 1 : 0]))
chain.balances = async (a) => new Map(a.map((x) => [x, FUND[x] || 0]))
chain.utxosRaw = async (a) => (UTXO[a] || []).map((u) => Object.assign({}, u))
chain.rawTx = async (id) => { if (!SRC.has(id)) throw new Error('HTTP 404'); return SRC.get(id) }
let broadcasts = 0
chain.broadcast = async () => { broadcasts++; throw new Error('blocked in test') }
require(path.join(ROOT, 'wallet-node.cjs')).getSyncStatus = async () => ({ available: true, synced: true, progress: 1 })
chain.historyBulk = async (addrs) => new Map(addrs.map((a) => [a, { items: [], truncated: false }]))
chain.history = async () => []
chain.price = async () => ({ USD: 40, EUR: null, at: Date.now(), checked: true }) // RC2 (M2): bestätigter Kurs (zwei Quellen)
let dialogs = 0
dialog.showMessageBox = async () => { dialogs++; return { response: 1 } }
let win
const js = (code) => win.webContents.executeJavaScript(code, true)
const PW = 'paritaet-pw-2026-x'
const call = (expr) => js(`(${expr}).then(v=>({ok:true,v}),e=>({ok:false,e:String(e&&e.message||e)}))`)

async function run () {
  await sleep(1500)
  win = BrowserWindow.getAllWindows()[0]
  await js("document.getElementById('discModal').classList.add('hidden')")
  // --- Seed zeigen (Mainnet-Wallet, UI) ---
  let r = await call(`window.kallubi.restoreWallet({ name: 'Par', password: '${PW}', mnemonic: ${JSON.stringify(S)}, passphrase: '', network: 'main', mode: 'bip44', path: "${PATH_M}" })`)
  ok('Wegwerf-Wallet (Mainnet) angelegt', r.ok, r.e)
  const mid = r.v && r.v.id
  await js(`(function(){ selectedId = '${mid}'; var pu = document.getElementById('pwUnlock'); pu.value = '${PW}'; pu.dispatchEvent(new Event('input')); document.getElementById('btnUnlock').click() })()`)
  await sleep(3000)
  await js("showAppPage('backup')"); await sleep(400)
  const seedWordsInDom = () => js(`(function(){ var t = document.body.innerText; return ${JSON.stringify(W)}.filter(function(w){ return new RegExp('\\\\b'+w+'\\\\b').test(t) }).length })()`)
  const before = await seedWordsInDom()
  await js("document.getElementById('backupPw').value='falsch-falsch-123'; document.getElementById('btnShowSeed').click()"); await sleep(1200)
  const wrong = await js("({ err: document.getElementById('backupErr').textContent, seed: document.getElementById('backupSeed').innerText })")
  const afterWrong = await seedWordsInDom()
  ok('Seed zeigen: falsches Passwort → Fehlermeldung, kein Seed-Wort mehr im Fenster als vorher', !!wrong.err && afterWrong <= before && !W.every((w) => wrong.seed.includes(w)), { err: wrong.err, n: afterWrong })
  await js(`document.getElementById('backupPw').value='${PW}'; document.getElementById('btnShowSeed').click()`); await sleep(1500)
  const shown = await js("({ t: document.getElementById('backupSeed').innerText, pw: document.getElementById('backupPw').value, us: getComputedStyle(document.getElementById('backupSeed')).userSelect, hide: !document.getElementById('btnHideSeed').classList.contains('hidden') })")
  const shownWords = (shown.t.match(/[a-z]+/g) || [])
  ok('Seed zeigen: richtiges Passwort → genau die 12 Wörter in richtiger Reihenfolge', shownWords.length === 12 && shownWords.join(' ') === S, { n: shownWords.length })
  ok('Seed zeigen: Passwortfeld danach leer', shown.pw === '')
  ok('Seed zeigen: Wörter nicht markierbar (user-select: none)', shown.us === 'none', shown.us)
  ok('Seed zeigen: „Verbergen“-Knopf sichtbar', shown.hide)
  await js("document.getElementById('btnHideSeed').click()"); await sleep(400)
  const hidden = await js("document.getElementById('backupSeed').innerText")
  ok('Seed verbergen: keine Seed-Wörter mehr im Feld', !W.some((w) => new RegExp('\\b' + w + '\\b').test(hidden)))
  await js("document.getElementById('btnLogout').click()"); await sleep(600)
  // --- Löschen falsch / richtig (UI) ---
  await js(`(function(){ selectedId = '${mid}'; var pu = document.getElementById('pwUnlock'); pu.value = 'falsch-falsch-123'; pu.dispatchEvent(new Event('input')); document.getElementById('delYes').click() })()`); await sleep(1200)
  let lst = await call("window.kallubi.listWallets('main')")
  ok('Löschen mit falschem Passwort: Wallet bleibt, Fehlermeldung', lst.ok && lst.v.some((w) => w.id === mid) && !!(await js("document.getElementById('lockErr').textContent")), lst)
  await js(`(function(){ selectedId = '${mid}'; var pu = document.getElementById('pwUnlock'); pu.value = '${PW}'; pu.dispatchEvent(new Event('input')); document.getElementById('delYes').click() })()`); await sleep(1500)
  lst = await call("window.kallubi.listWallets('main')")
  ok('Löschen mit richtigem Passwort: Wallet weg, Passwortfeld leer', lst.ok && !lst.v.some((w) => w.id === mid) && (await js("document.getElementById('pwUnlock').value")) === '', lst)
  // --- Senden im TESTNET ---
  r = await call(`window.kallubi.restoreWallet({ name: 'ParT', password: '${PW}', mnemonic: ${JSON.stringify(S)}, passphrase: '', network: 'test', mode: 'bip44', path: "${PATH_T}" })`)
  ok('Wegwerf-Wallet (Testnet) angelegt', r.ok, r.e)
  r = await call(`window.kallubi.unlockWallet({ id: '${r.v && r.v.id}', password: '${PW}', network: 'test' })`)
  ok('Testnet-Wallet entsperrt', r.ok, r.e)
  const prep = (recips, fee) => call(`window.kallubi.prepareSend({ recipients: ${JSON.stringify(recips)}, feeRate: ${JSON.stringify(fee || 'auto')} })`)
  const T2 = 'mnfJXtP8zoqiVoYwoVc7rjXbdum38QtsA9'
  for (const [name, rc, re] of [
    ['Mainnet-Adresse im Testnet', [{ address: '1BoatSLRHtKNngkdXEeobR76b53LETtpyT', satoshis: 10000 }], /network|Netz|address|Adresse/i],
    ['0 sats', [{ address: T2, satoshis: 0 }], /amount|Betrag|invalid|ungültig/i],
    ['negativ', [{ address: T2, satoshis: -1 }], /amount|Betrag|invalid|ungültig/i],
    ['Staub (54 sats)', [{ address: T2, satoshis: 54 }], /dust|Staub|minimum|Mindest|too small|zu klein/i],
    ['zu wenig Guthaben', [{ address: T2, satoshis: 1000001 }], /insufficient|nicht genug|Guthaben|INSUFFICIENT/i],
    ['leere Adresse', [{ address: '', satoshis: 1000 }], /address|Adresse|invalid|IPC/i]
  ]) { const x = await prep(rc); ok('Testnet-Senden „' + name + '“ abgelehnt', !x.ok && re.test(x.e || ''), x) }
  let x = await prep([{ address: T2, satoshis: 55 }])
  ok('Testnet-Senden 55 sats (Staubgrenze) wird gebaut', x.ok, x)
  x = await prep([{ address: T2, satoshis: 500000 }], 110)
  ok('Testnet-Senden 500.000 sats, Gebühr 110 sat/kB: gebaut, Gebühr > 0', x.ok && x.v.fee > 0, x)
  const c1 = await call("window.kallubi.confirmSend({ password: '' })")
  const c2 = await call("window.kallubi.confirmSend({ password: 'falsch-falsch-123' })")
  ok('Bestätigen ohne Passwort → abgelehnt', !c1.ok, c1)
  ok('Bestätigen mit falschem Passwort → abgelehnt', !c2.ok, c2)
  const c3 = await call(`window.kallubi.confirmSend({ password: '${PW}' })`)
  ok('Bestätigen mit richtigem Passwort: System-Dialog „Abbrechen“ → nichts gesendet', !c3.ok || (c3.v && !c3.v.txid), c3)
  ok('Kein Broadcast im ganzen Lauf', broadcasts === 0, broadcasts)
  ok('Kein Netzwerkzugriff', netTries.length === 0, netTries.slice(0, 3))
  const failed = results.filter((y) => !y.pass)
  console.log('\nE2E-Parität: ' + (results.length - failed.length) + ' bestanden, ' + failed.length + ' fehlgeschlagen')
  fs.rmSync(tmpHome, { recursive: true, force: true })
  app.exit(failed.length ? 1 : 0)
}
app.whenReady().then(() => run().catch((e) => { console.log('E2E-FEHLER', e && e.stack || e); app.exit(2) }))
setTimeout(() => { console.log('E2E-TIMEOUT'); app.exit(3) }, 180000)
