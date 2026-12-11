'use strict'
/**
 * r29 – Vollprüfung 1.0.4: App wird WÄHREND der Wiederherstellung hart beendet (SIGKILL).
 * Kindprozess mit eigenem HOME; fs.renameSync wird so gepatcht, dass der Prozess an genau einer Stelle stirbt:
 *   A) vor dem Umbenennen der Wallet-Temp-Datei   B) nach Wallet-Datei, vor der Liste   C) vor dem Umbenennen der Liste
 * Erwartung: Liste bleibt lesbar, keine Klartext-Seeds auf der Platte, erneutes Wiederherstellen klappt, Wallet geht auf.
 * Nur Wegwerf-Seeds (zur Laufzeit erzeugt). Kein Netz.
 */
const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('fs')
const os = require('os')
const path = require('path')
const { spawnSync } = require('child_process')
const bip39 = require('bip39')

const ROOT = path.join(__dirname, '..')
const PW = 'Wegwerf-Passwort-123!'

function child (home, code, env) {
  return spawnSync(process.execPath, ['-e', code], { cwd: ROOT, env: Object.assign({}, process.env, { HOME: home, USERPROFILE: home }, env || {}), encoding: 'utf8', timeout: 60000 })
}
const RESTORE = `
const fs = require('fs')
const stage = process.env.KILL_AT
const orig = fs.renameSync
let n = 0
fs.renameSync = function (a, b) {
  const isIndex = /index\\.json\\.tmp$/.test(a)
  if (stage === 'A' && !isIndex) process.kill(process.pid, 'SIGKILL')
  if (stage === 'C' && isIndex) process.kill(process.pid, 'SIGKILL')
  const r = orig.apply(this, arguments)
  if (stage === 'B' && !isIndex) process.kill(process.pid, 'SIGKILL')
  return r
}
const store = require('./wallet-store.cjs')
const r = store.restoreFromMnemonic('Test', process.env.PW, process.env.SEED, '', 'test', 'bip44')
process.stdout.write(JSON.stringify({ id: r.id, address: r.address }))
`
function walk (d, out) { for (const n of fs.readdirSync(d)) { const p = path.join(d, n); const s = fs.statSync(p); if (s.isDirectory()) walk(p, out); else out.push(p) } return out }

for (const stage of ['A', 'B', 'C']) {
  test('Kill mitten im Wiederherstellen (' + stage + '): Liste heil, kein Klartext-Seed, erneuter Versuch klappt', () => {
    const home = fs.mkdtempSync(path.join(os.tmpdir(), 'kal-kill-'))
    try {
      const seed = bip39.generateMnemonic(128)
      // vorher schon eine Wallet vorhanden → darf nicht verloren gehen
      const pre = child(home, RESTORE, { SEED: bip39.generateMnemonic(256), PW })
      assert.equal(pre.status, 0, pre.stderr)
      const preW = JSON.parse(pre.stdout)
      const r = child(home, RESTORE, { SEED: seed, PW, KILL_AT: stage })
      assert.equal(r.signal, 'SIGKILL', 'Kindprozess muss hart beendet worden sein')
      const files = walk(path.join(home, '.kallubi-bsv-wallet'), [])
      const words = seed.split(' ')
      for (const f of files) {
        const t = fs.readFileSync(f, 'utf8')
        assert.ok(!t.includes(seed) && !t.includes(words.slice(0, 4).join(' ')), 'Klartext-Seed in ' + path.basename(f))
      }
      const idx = JSON.parse(fs.readFileSync(path.join(home, '.kallubi-bsv-wallet', 'wallets', 'test', 'index.json'), 'utf8'))
      assert.ok(idx.some((w) => w.id === preW.id), 'alte Wallet muss in der Liste bleiben')
      // erneuter Versuch nach dem Neustart
      const again = child(home, RESTORE, { SEED: seed, PW })
      // B/C: Wallet-Datei liegt evtl. verwaist (verschlüsselt) im Ordner, ist aber nicht in der Liste → neuer Versuch legt sie sauber an
      assert.equal(again.status, 0, again.stderr)
      const w = JSON.parse(again.stdout)
      const open = child(home, `const s=require('./wallet-store.cjs');const u=s.unlockWallet(process.env.ID,process.env.PW,'test');const l=s.listWallets?s.listWallets('test'):null;process.stdout.write(JSON.stringify({a:u.address,n:JSON.parse(require('fs').readFileSync(require('path').join(process.env.HOME,'.kallubi-bsv-wallet','wallets','test','index.json'),'utf8')).length}))`, { ID: w.id, PW })
      assert.equal(open.status, 0, open.stderr)
      const o = JSON.parse(open.stdout)
      assert.equal(o.a, w.address)
      assert.equal(o.n, 2, 'genau alte + neue Wallet in der Liste (kein Doppel)')
      // zweiter Versuch derselben Wallet → WALLET_EXISTS
      const dup = child(home, RESTORE, { SEED: seed, PW })
      assert.notEqual(dup.status, 0); assert.match(dup.stderr, /WALLET_EXISTS/)
    } finally { fs.rmSync(home, { recursive: true, force: true }) }
  })
}
