// Bildschirmfotos der Hauptseiten im echten Electron-Fenster (Wegwerf-HOME, gefälschte Kette, nichts wird gesendet).
// Aufruf: SHOT_DIR=screens-r3 SHOT_PREFIX=before SHOT_PAGES=overview,send,... xvfb-run -a node_modules/.bin/electron --no-sandbox tests/shots.js
const { app, BrowserWindow } = require('electron')
const fs = require('fs'), path = require('path'), os = require('os')
const tmpHome = fs.mkdtempSync(path.join(os.tmpdir(), 'kallubi-shots-'))
process.env.HOME = tmpHome; process.env.USERPROFILE = tmpHome
app.setPath('userData', path.join(tmpHome, 'electron'))
const ROOT = path.join(__dirname, '..')
globalThis.fetch = async function () { throw new Error('offline shots') }
require(path.join(ROOT, 'main.js'))
const chain = require(path.join(ROOT, 'wallet-chain.cjs'))
const nodeMod = require(path.join(ROOT, 'wallet-node.cjs'))
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const ADDR = '1LqBGSKuX5yYUonjxT5qGfpUsXKYYWeabA'
const ABANDON = 'abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about'
const OTHER = '1BoatSLRHtKNngkdXEeobR76b53LETtpyT'
chain.addressesUsed = async (a) => { const m = new Map(); a.forEach((x) => { m.set(x, x === ADDR ? 1 : 0) }); return m }
chain.balances = async (a) => { const m = new Map(); a.forEach((x) => m.set(x, x === ADDR ? 40000000 : 0)); return m }
chain.utxosRaw = async (a) => a === ADDR ? [{ tx_hash: 'e'.repeat(64), tx_pos: 0, value: 40000000, height: 880000 }] : []
chain.price = async () => 41.37
chain.history = async () => [
  { txid: 'a'.repeat(64), height: 880001, time: Math.floor(Date.now() / 1000) - 3600, delta: 40000000 },
  { txid: 'b'.repeat(64), height: 880002, time: Math.floor(Date.now() / 1000) - 600, delta: -150000 }
]
nodeMod.getSyncStatus = async () => ({ available: true, synced: false, progress: 0.5 })
const DIR = path.resolve(ROOT, process.env.SHOT_DIR || 'screens-r3'), PFX = process.env.SHOT_PREFIX || 'shot'
const PAGES = (process.env.SHOT_PAGES || 'overview,send,receive,history,contacts,swap,timelock,backup,settings').split(',')
fs.mkdirSync(DIR, { recursive: true })
let win
const js = (c) => win.webContents.executeJavaScript(c, true)
async function shot (name) { await sleep(500); fs.writeFileSync(path.join(DIR, PFX + '-' + name + '.png'), (await win.webContents.capturePage()).toPNG()); console.log('shot', name) }
app.whenReady().then(async () => {
  try {
    await sleep(1500)
    win = BrowserWindow.getAllWindows()[0]
    win.setSize(1180, 780)
    await js("document.getElementById('discModal').classList.add('hidden')")
    await sleep(300)
    await shot('0-start')
    await js(`window.kallubi.restoreWallet({ name: "Kallubi", password: "richtig-langes-pw", mnemonic: "${ABANDON}", network: "main", mode: "bip44", path: "m/44'/0'/0'/0/0" })`)
    await js("renderWalletList && renderWalletList()")
    const lst = await js('window.kallubi.listWallets("main")')
    await js(`(function(){ selectedId = '${lst[0].id}'; var pu = document.getElementById('pwUnlock'); pu.value = 'richtig-langes-pw'; pu.dispatchEvent(new Event('input')); document.getElementById('btnUnlock').click() })()`)
    await sleep(2000)
    for (const p of PAGES) {
      await js(`(function(){ var p = ${JSON.stringify(p)}; if (p.indexOf('more:') === 0) { showAppPage('more'); window.__r7Open && window.__r7Open(p.slice(5)) } else showAppPage(p) })()`)
      await sleep(900)
      await shot(p.replace(':', '-'))
    }
  } catch (e) { console.log('SHOT-FEHLER', e && e.stack || e); app.exit(2); return }
  fs.rmSync(tmpHome, { recursive: true, force: true }); app.exit(0)
})
setTimeout(() => { console.log('SHOT-TIMEOUT'); app.exit(3) }, 90000)
