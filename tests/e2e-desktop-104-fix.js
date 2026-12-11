// Launch-Fix 11.12.2026 – Desktop 1.0.4: Senden (QR-Bild/Kontakte), Tresor-Abstand unten, Ueber Kallubi: Update-Pruefung; DE/EN, Fenstergroessen, Screenshots.
const { app, BrowserWindow, dialog } = require('electron')
const fs = require('fs'), path = require('path'), os = require('os')
const tmpHome = fs.mkdtempSync(path.join(os.tmpdir(), 'kallubi-e2e-fix104-'))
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



const OUT = process.env.FX_OUT || path.join(os.tmpdir(), 'kallubi-desktop-104-fix')
fs.mkdirSync(OUT, { recursive: true })
async function shot (name) { await sleep(500); fs.writeFileSync(path.join(OUT, name + '.png'), (await win.webContents.capturePage()).toPNG()) }
async function run () {
  app.getVersion = () => '1.0.4' // ungepackter Start meldet sonst die Electron-Version; gepackt ist es package.json (1.0.4)
  await sleep(1500)
  win = BrowserWindow.getAllWindows()[0]
  await js("document.getElementById('discModal').classList.add('hidden')")
  let r = await call("window.kallubi.restoreWallet({ name: 'Fix104', password: '" + PW + "', mnemonic: " + JSON.stringify(S) + ", passphrase: '', network: 'main', mode: 'bip44', path: \"" + PATH_M + "\" })")
  ok('Wegwerf-Wallet angelegt', r.ok, r.e)
  const mid = r.v && r.v.id
  await js("(function(){ selectedId = '" + mid + "'; var pu = document.getElementById('pwUnlock'); pu.value = '" + PW + "'; pu.dispatchEvent(new Event('input')); document.getElementById('btnUnlock').click() })()")
  await sleep(3000)
  win.setContentSize(1280, 800); await sleep(400)
  // ---------- 1) Senden Schritt 1 ----------
  for (const L of ['de', 'en']) {
    await js("setLang('" + L + "')"); await sleep(300)
    await js("showAppPage('send')"); await sleep(500)
    const g = await js("(function(){function b(id){var r=document.getElementById(id).getBoundingClientRect();return {l:r.left,r:r.right,t:r.top,b:r.bottom,h:r.height,w:r.width}};var a=b('sendAddr'),q=b('btnPickQr'),c=b('btnPickContact'),w=document.querySelector('.inWrap').getBoundingClientRect(),inb=document.querySelector('.inBtns');return {a:a,q:q,c:c,wr:w.right,inbPos:getComputedStyle(inb).position,cParent:document.getElementById('btnPickContact').parentNode===inb,qParent:document.getElementById('btnPickQr').parentNode===inb,recentHasBtn:!!document.querySelector('.recentRow #btnPickContact')}})()")
    ok(L + ': beide Knoepfe in .inBtns (static), Kontakte nicht mehr in Zuletzt-Zeile', g.cParent && g.qParent && g.inbPos === 'static' && !g.recentHasBtn, g)
    ok(L + ': Knoepfe gleich hoch wie das Adressfeld', Math.abs(g.q.h - g.a.h) < 1.5 && Math.abs(g.c.h - g.a.h) < 1.5, [g.a.h, g.q.h, g.c.h])
    ok(L + ': Oberkante/Unterkante buendig mit Feld', Math.abs(g.q.t - g.a.t) < 1.5 && Math.abs(g.c.t - g.a.t) < 1.5 && Math.abs(g.q.b - g.a.b) < 1.5 && Math.abs(g.c.b - g.a.b) < 1.5, g)
    ok(L + ': gleich breit, nebeneinander, Feld endet vor QR, Kontakte rechtsbuendig, keine Ueberlappung', Math.abs(g.q.w - g.c.w) < 1.5 && g.a.r <= g.q.l + 0.5 && g.q.r <= g.c.l + 0.5 && Math.abs(g.c.r - g.wr) < 1.5, g)
    await js("document.getElementById('btnPickContact').click()"); await sleep(200)
    ok(L + ': Kontakte-Knopf oeffnet Auswahl', await js("!document.getElementById('contactPick').classList.contains('hidden')"))
    await js("document.getElementById('btnPickContact').click()"); await sleep(100)
    ok(L + ': Kontakte-Knopf schliesst Auswahl', await js("document.getElementById('contactPick').classList.contains('hidden')"))
    let clicked = false
    await js("(function(){var f=document.getElementById('qrFile');f.addEventListener('click',function(e){e.preventDefault();window.__qrClicked=true},{once:true});document.getElementById('btnPickQr').click()})()")
    ok(L + ': QR-Knopf loest Dateiauswahl aus', await js("window.__qrClicked===true"))
    await shot(L === 'de' ? 'send-fixed' : 'send-fixed-en')
  }
  for (const [w, h] of [[1100, 600], [900, 640], [800, 600]]) {
    win.setContentSize(w, h); await sleep(400)
    await js("showAppPage('send')"); await sleep(300)
    const ov = await js("(function(){var W=innerWidth,i=document.querySelector('.inWrap').getBoundingClientRect(),c=document.getElementById('btnPickContact').getBoundingClientRect();return {over:c.right>W-1||i.right>W+1,addrW:document.getElementById('sendAddr').getBoundingClientRect().width}})()")
    ok('Senden ' + w + 'x' + h + ': nichts ragt aus dem Fenster, Adressfeld >= 150 px', !ov.over && ov.addrW >= 150, ov)
    if (w === 800) await shot('send-fixed-800x600')
  }
  // ---------- 2) Tresor ----------
  win.setContentSize(1100, 600); await sleep(400)
  for (const L of ['de', 'en']) {
    await js("setLang('" + L + "')"); await sleep(300)
    await js("showAppPage('timelock')"); await sleep(500)
    for (const [w, h] of [[1100, 600], [800, 600]]) {
      win.setContentSize(w, h); await sleep(400)
      await js("document.getElementById('netBanner').classList.remove('hidden')"); await sleep(400)
      await js("(function(){var m=document.querySelector('main.main');m.scrollTop=m.scrollHeight})()"); await sleep(300)
      const v = await js("(function(){var bn=document.getElementById('netBanner').getBoundingClientRect();function r(id){var x=document.getElementById(id).getBoundingClientRect();return {t:x.top,b:x.bottom,h:x.height}};return {banner:bn.top,date:r('tlDate'),time:r('tlTime'),lock:r('btnTlLock'),vis:['tlDate','tlTime','btnTlLock'].map(function(i){return document.getElementById(i).offsetParent!==null})}})()")
      ok(L + ' Tresor ' + w + 'x' + h + ' (Hinweis sichtbar, ganz nach unten gescrollt): Datum, Uhrzeit, Tresor-anlegen-Knopf sichtbar und ueber dem Hinweis', v.vis.every(Boolean) && v.date.b <= v.banner && v.time.b <= v.banner && v.lock.b <= v.banner && v.lock.t >= 0, v)
      if (L === 'de' && w === 1100) await shot('vault-fixed')
      if (L === 'en' && w === 800) await shot('vault-fixed-800x600-en')
      await js("document.getElementById('netBanner').classList.add('hidden')")
    }
  }
  // ---------- 3) Ueber Kallubi: Update-Pruefung ----------
  win.setContentSize(1280, 800); await sleep(400)
  const FUT = (body, okk) => { globalThis.fetch = async (u, init) => { netTries.push(String(u)); if (body === null) throw new Error('offline'); return { ok: okk !== false, status: okk === false ? 404 : 200, text: async () => body } } }
  for (const L of ['de', 'en']) {
    await js("setLang('" + L + "')"); await sleep(300)
    await js("showAppPage('settings')"); await sleep(600)
    const btnTxt = await js("document.getElementById('btnCheckUpd').textContent.trim()")
    ok(L + ': Knopf-Text', btnTxt === (L === 'de' ? 'Auf Updates prüfen' : 'Check for updates'), btnTxt)
    await js("document.getElementById('aboutCard').scrollIntoView({block:'end'})"); await sleep(300)
    const click = async () => { await js("document.getElementById('btnCheckUpd').click()"); await sleep(700); return js("({m:document.getElementById('updMsg').textContent,l:!document.getElementById('updLink').classList.contains('hidden'),lt:document.getElementById('updLink').textContent.trim(),dis:document.getElementById('btnCheckUpd').disabled})") }
    netTries.length = 0
    FUT('{"version":"1.0.4"}'); let x = await click()
    ok(L + ': aktuell → Meldung', x.m === (L === 'de' ? 'Du nutzt die neueste Version (1.0.4).' : 'You are on the latest version (1.0.4).') && !x.l && !x.dis, x)
    ok(L + ': Pruefung nutzt genau die feste URL', netTries.length === 1 && netTries[0] === 'https://kallubi-bsv-explorer.de/wallet-version.json', netTries)
    if (L === 'de') await shot('about-fixed')
    if (L === 'en') await shot('about-fixed-en')
    FUT('{"version":"1.0.5"}'); x = await click()
    ok(L + ': neue Version → Meldung + Link', x.m === (L === 'de' ? 'Neue Version 1.0.5 verfügbar' : 'New version 1.0.5 available') && x.l && x.lt === (L === 'de' ? 'Download-Seite öffnen' : 'Open download page'), x)
    await shot('about-update-available-' + L)
    FUT('', false); x = await click()
    ok(L + ': 404 (noch nicht veroeffentlicht) → Fehler-Meldung + Link', x.m === (L === 'de' ? 'Prüfung gerade nicht möglich —' : 'Could not check right now —') && x.l, x)
    FUT(null); x = await click()
    ok(L + ': Netzfehler → Fehler-Meldung + Link', x.m === (L === 'de' ? 'Prüfung gerade nicht möglich —' : 'Could not check right now —') && x.l, x)
    await shot('about-update-error-' + L)
    FUT('<html>404</html>'); x = await click()
    ok(L + ': Muell-Antwort → Fehler-Meldung', /—$/.test(x.m) && x.l, x)
    // Link oeffnet nur die Download-Seite (shell.openExternal abfangen)
    const { shell: eshell } = require('electron'); const opened = []; const orig = eshell.openExternal; eshell.openExternal = async (u) => { opened.push(u) }
    await js("document.getElementById('updLink').click()"); await sleep(300); eshell.openExternal = orig
    ok(L + ': Link oeffnet https://kallubi-bsv-explorer.de', opened.length === 1 && opened[0] === 'https://kallubi-bsv-explorer.de', opened)
  }
  ok('Kein Broadcast im ganzen Lauf', broadcasts === 0, broadcasts)
  const failed = results.filter((y) => !y.pass)
  console.log('\nE2E-Desktop-104-Fix: ' + (results.length - failed.length) + ' bestanden, ' + failed.length + ' fehlgeschlagen')
  fs.rmSync(tmpHome, { recursive: true, force: true })
  app.exit(failed.length ? 1 : 0)
}
app.whenReady().then(() => run().catch((e) => { console.log('E2E-FEHLER', e && e.stack || e); app.exit(2) }))
setTimeout(() => { console.log('E2E-TIMEOUT'); app.exit(3) }, 240000)
