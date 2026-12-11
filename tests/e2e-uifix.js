// UI-Fix 2.12.2026 – Desktop: eigene Gebühr für alle + Kaufen-Auswahl (42 Coins, Suche, Gruppen, Netz, Memo-Hinweis), DE/EN, Fenstergrößen.
const { app, BrowserWindow, dialog } = require('electron')
const fs = require('fs'), path = require('path'), os = require('os')
const tmpHome = fs.mkdtempSync(path.join(os.tmpdir(), 'kallubi-e2e-uifix-'))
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
const PW = 'uifix-pw-2026-x'
const call = (expr) => js(`(${expr}).then(v=>({ok:true,v}),e=>({ok:false,e:String(e&&e.message||e)}))`)


const OUT = process.env.UF_OUT || path.join(os.tmpdir(), 'kallubi-uifix-desktop')
fs.mkdirSync(OUT, { recursive: true })
async function shot (name) { await sleep(400); fs.writeFileSync(path.join(OUT, 'desktop-' + name + '.png'), (await win.webContents.capturePage()).toPNG()) }
async function run () {
  await sleep(1500)
  win = BrowserWindow.getAllWindows()[0]
  await js("document.getElementById('discModal').classList.add('hidden')")
  let r = await call(`window.kallubi.restoreWallet({ name: 'UiFix', password: '${PW}', mnemonic: ${JSON.stringify(S)}, passphrase: '', network: 'main', mode: 'bip44', path: "${PATH_M}" })`)
  ok('Wegwerf-Wallet (Mainnet) angelegt', r.ok, r.e)
  const mid = r.v && r.v.id
  await js(`(function(){ selectedId = '${mid}'; var pu = document.getElementById('pwUnlock'); pu.value = '${PW}'; pu.dispatchEvent(new Event('input')); document.getElementById('btnUnlock').click() })()`)
  await sleep(3000)
  for (const L of ['de', 'en']) {
    await js(`setLang('${L}')`); await sleep(300)
    // ---------- Gebühr ----------
    await js("showAppPage('send')"); await sleep(400)
    ok(L + ': „Eigene Gebühr“ ohne Erweitert sichtbar', await js("(function(){var b=document.querySelector('[data-fee=custom]');return !!b && b.offsetParent!==null && !document.body.classList.contains('advanced')})()"))
    await js("document.querySelector('[data-fee=custom]').click()"); await sleep(200)
    ok(L + ': Satz-Feld sichtbar', await js("!document.getElementById('sendFee').classList.contains('hidden')"))
    const setRate = async (v) => { await js(`(function(){var i=document.getElementById('sendFee');i.value='${v}';i.dispatchEvent(new Event('input'))})()`); await sleep(150); return js("({err:document.getElementById('feeHint').classList.contains('err'),t:document.getElementById('feeHint').textContent})") }
    let h = await setRate('99'); ok(L + ': 99 sat/kB → rote Erklärung', h.err && /100/.test(h.t), h)
    h = await setRate('5001'); ok(L + ': 5001 sat/kB → rote Erklärung', h.err, h)
    h = await setRate('250.5'); ok(L + ': 250,5 → rote Erklärung (ganze Zahl)', h.err, h)
    h = await setRate('250'); ok(L + ': 250 sat/kB → Schätzung', !h.err && /250 sat\/kB/.test(h.t), h)
    await shot('gebuehr-eigene-' + L)
    // Erweitert aus → eigene Gebühr bleibt stehen
    await js("typeof setAdvanced==='function' && setAdvanced(false,false)"); await sleep(150)
    ok(L + ': eigene Gebühr bleibt beim Ausblenden von Erweitert', await js("feeChoice==='custom'"))
    await js("setFeeChoice('auto')")
    // ---------- Kaufen ----------
    await js("showAppPage('swap')"); await sleep(1500)
    const opts = await js("document.querySelectorAll('#swCoin option').length")
    const groups = await js("[...document.querySelectorAll('#swCoin optgroup')].map(g=>g.label)")
    ok(L + ': Auswahl mit 42 Coins in 3 Gruppen', opts === 42 && groups.length === 3, { opts, groups })
    ok(L + ': Gruppen übersetzt', L === 'de' ? groups[0] === 'Beliebt' : groups[0] === 'Popular', groups)
    const search = async (q) => { await js(`(function(){var s=document.getElementById('swCoinSearch');s.value=${JSON.stringify(q)};s.dispatchEvent(new Event('input'))})()`); await sleep(150); return js("[...document.querySelectorAll('#swCoin option')].map(o=>o.value)") }
    let ids = await search('usdc'); const usdc = ids.filter((x) => x.startsWith('usdc-'))
    ok(L + ': Suche „usdc“ → 8 USDC-Netze (+ gewählte Coin bleibt)', usdc.length === 8, ids)
    ids = await search('tron'); ok(L + ': Suche „tron“ findet USDT TRC20', ids.includes('usdt-trc20'), ids)
    ids = await search('gibtsnicht'); ok(L + ': Suche ohne Treffer → Hinweis', await js("!document.getElementById('swCoinNoHit').classList.contains('hidden')"), ids)
    await search('xrp'); await js("(function(){var s=document.getElementById('swCoin');s.value='xrp';s.dispatchEvent(new Event('change'))})()"); await sleep(300)
    ok(L + ': XRP gewählt → Netz-Zeile + Rückerstattungs-Hinweis (Memo)', await js("!document.getElementById('swRefundMemo').classList.contains('hidden') && /XRP/.test(document.getElementById('swRefundMemoTxt').textContent) && /XRP Ledger/.test(document.getElementById('swCoinNet').textContent)"))
    await shot('kaufen-xrp-' + L)
    await search(''); await js("(function(){var s=document.getElementById('swCoin');s.value='usdt-trc20';s.dispatchEvent(new Event('change'))})()"); await sleep(300)
    ok(L + ': USDT TRC20 → kein Memo-Hinweis, Bezeichnung mit Netz', await js("document.getElementById('swRefundMemo').classList.contains('hidden') && /USDT · Tron/.test(document.getElementById('swRefundLbl').textContent)"), await js("document.getElementById('swRefundLbl').textContent"))
    await shot('kaufen-usdt-' + L)
  }
  // ---------- Fenstergrößen (Desktop-Layout) ----------
  for (const [w, h] of [[900, 640], [1280, 800], [1920, 1080]]) {
    win.setContentSize(w, h); await sleep(500)
    await js("showAppPage('swap')"); await sleep(400)
    const over = await js("(function(){var W=innerWidth,o=[];document.querySelectorAll('#pageSwap *').forEach(function(e){var r=e.getBoundingClientRect();if(r.width>0&&e.offsetParent&&r.right>W+1)o.push(e.id||e.tagName)});return o.slice(0,5)})()")
    ok('Kaufen ' + w + '×' + h + ': kein Überlauf', over.length === 0, over)
    await shot('kaufen-' + w + 'x' + h)
    await js("showAppPage('send')"); await sleep(300); await shot('senden-' + w + 'x' + h)
  }
  ok('Kein Broadcast im ganzen Lauf', broadcasts === 0, broadcasts)
  const failed = results.filter((y) => !y.pass)
  console.log('\nE2E-UI-Fix: ' + (results.length - failed.length) + ' bestanden, ' + failed.length + ' fehlgeschlagen')
  fs.rmSync(tmpHome, { recursive: true, force: true })
  app.exit(failed.length ? 1 : 0)
}
app.whenReady().then(() => run().catch((e) => { console.log('E2E-FEHLER', e && e.stack || e); app.exit(2) }))
setTimeout(() => { console.log('E2E-TIMEOUT'); app.exit(3) }, 240000)
