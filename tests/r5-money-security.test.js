'use strict'
/** r5: Tests für Geld- und Sicherheits-Fixes (alles offline, eigenes Wegwerf-HOME). */
const { ABANDON, home } = require('./_helpers')
const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('fs')
const path = require('path')
const { PrivateKey, Transaction, P2PKH, Script } = require('@bsv/sdk')
const seedcheck = require('../wallet-seedcheck.cjs')
const store = require('../wallet-store.cjs')
const timelock = require('../wallet-timelock.cjs')
const core = require('../wallet-core.cjs')
const pending = require('../wallet-pending.cjs')
const historyMod = require('../wallet-history.cjs')
const settings = require('../wallet-settings.cjs')
const swapmem = require('../wallet-swapmem.cjs')

const mode = function (f) { return fs.statSync(f).mode & 0o777 }

/* ---------- K3: Seed-Prüfung ---------- */
test('K3: leerer Seed, falsche Wortzahl, unbekanntes Wort, Prüfsumme → nicht ok', () => {
  assert.equal(seedcheck.checkSeed('').code, 'empty')
  assert.equal(seedcheck.checkSeed('   ').code, 'empty')
  assert.equal(seedcheck.checkSeed('abandon abandon abandon').code, 'count')
  const u = seedcheck.checkSeed('abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandonx')
  assert.equal(u.code, 'unknown')
  assert.deepEqual(u.unknown, [12])
  assert.equal(seedcheck.checkSeed(ABANDON.replace(/about$/, 'abandon')).code, 'checksum')
  assert.equal(seedcheck.checkSeed('  ABANDON abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon   about ').ok, true)
})
test('K3: alle BIP39-Längen 12/15/18/21/24 werden angenommen', () => {
  const bip39 = require('bip39')
  ;[128, 160, 192, 224, 256].forEach(function (bits) {
    const m = bip39.generateMnemonic(bits)
    const r = seedcheck.checkSeed(m)
    assert.equal(r.ok, true)
    assert.equal(r.count, bits / 32 * 3)
  })
})
test('K3: Ergebnis enthält keine Seed-Wörter', () => {
  assert.ok(JSON.stringify(seedcheck.checkSeed(ABANDON)).indexOf('abandon') < 0)
  assert.ok(JSON.stringify(seedcheck.checkSeed('abandon xyz')).indexOf('abandon') < 0)
})
test('K2: Electrum-eigener Seed wird erkannt (r23: Standard → wiederherstellbar, SegWit → erklärt)', () => {
  // Kein fester Fremd-Seed in den Tests (nur „abandon … about“): eine Wegwerf-Wortfolge wird zur Laufzeit gesucht, deren
  // HMAC-SHA512("Seed version", Wörter) mit 01 beginnt (Electrum „standard“) und die kein gültiger BIP39-Seed ist.
  const WL = require('bip39').wordlists.english
  const nodeCrypto = require('crypto')
  let el = null; let sw = null
  for (let n = 0; n < 200000 && !(el && sw); n++) {
    const h = nodeCrypto.createHash('sha256').update('kallubi-electrum-probe-' + n).digest()
    const ws = []
    for (let i = 0; i < 12; i++) ws.push(WL[((h[i * 2] << 8) | h[i * 2 + 1]) % 2048])
    const cand = ws.join(' ')
    const mac = nodeCrypto.createHmac('sha512', 'Seed version').update(cand, 'utf8').digest('hex')
    if (!el && mac.startsWith('01') && !require('bip39').validateMnemonic(cand)) el = cand
    if (!sw && mac.startsWith('100') && !require('bip39').validateMnemonic(cand)) sw = cand
  }
  assert.ok(el && sw, 'Wegwerf-Electrum-Seeds gefunden')
  assert.equal(seedcheck.checkSeed(el).code, 'ok')
  assert.equal(seedcheck.checkSeed(el).seedType, 'electrum')
  assert.equal(seedcheck.isElectrumSeed(el), true)
  assert.equal(seedcheck.checkSeed(sw).code, 'electrum')
  assert.equal(seedcheck.checkSeed(sw).ok, false)
  assert.equal(seedcheck.checkSeed(ABANDON).electrum, false)
  assert.equal(seedcheck.isElectrumSeed(ABANDON), false)
})
test('K3: Wiederherstellen ohne gültigen Seed wird im Main/Store abgelehnt', () => {
  assert.throws(() => seedcheck.assertSeed(''), /SEED_EMPTY/)
  assert.throws(() => seedcheck.assertSeed('abandon'), /SEED_COUNT/)
  assert.throws(() => store.restoreFromMnemonic('x', 'passwort1234567', '', '', 'main', 'bip44'), /Invalid mnemonic/)
})

/* ---------- #1/#2: Import ---------- */
function exportOf (id, net) {
  return JSON.parse(fs.readFileSync(path.join(home, '.kallubi-bsv-wallet', 'wallets', net, id + '.enc.json'), 'utf8'))
}
test('#1/#2: Import mit fremder Datei-ID ../../x → eigene neue ID, Liste ergänzt, nichts außerhalb', () => {
  const src = store.saveNewWallet('Quelle', 'passwort1234567', ABANDON, '', 'test', 'bip44')
  const enc = exportOf(src.id, 'test')
  // Original löschen (wie auf einem neuen PC)
  store.deleteWallet(src.id, 'passwort1234567', 'test')
  const before = fs.readdirSync(home)
  const r = store.importEncryptedPayload(enc, 'passwort1234567', ' Mein Import ', 'test', { name: 'egal' })
  assert.match(r.id, /^w_[a-z0-9]+_[0-9a-f]{6}$/)
  assert.equal(r.name, 'Mein Import')
  assert.equal(r.address, src.address)
  assert.deepEqual(fs.readdirSync(home), before, 'nichts außerhalb des Wallet-Ordners')
  const list = store.listWallets('test')
  assert.ok(list.some(function (w) { return w.id === r.id && w.address === src.address }), 'Wallet steht in der Liste')
  const f = path.join(home, '.kallubi-bsv-wallet', 'wallets', 'test', r.id + '.enc.json')
  assert.equal(mode(f), 0o600)
  // Entsperren mit gleichem Passwort geht
  assert.equal(store.unlockWallet(r.id, 'passwort1234567', 'test').address, src.address)
})
test('#2: falsches Passwort → es wird NICHTS geschrieben', () => {
  const dir = path.join(home, '.kallubi-bsv-wallet', 'wallets', 'test')
  const w = store.listWallets('test')[0]
  const enc = exportOf(w.id, 'test')
  const files = fs.readdirSync(dir).sort()
  const idx = fs.readFileSync(path.join(dir, 'index.json'), 'utf8')
  assert.throws(() => store.importEncryptedPayload(enc, 'falsch-falsch', 'X', 'test'), /Wrong password/)
  assert.deepEqual(fs.readdirSync(dir).sort(), files)
  assert.equal(fs.readFileSync(path.join(dir, 'index.json'), 'utf8'), idx)
})
test('#2/#16: gleiche Wallet nochmal importieren/wiederherstellen → Abbruch mit Namen, nichts überschrieben', () => {
  const w = store.listWallets('test')[0]
  const enc = exportOf(w.id, 'test')
  assert.throws(() => store.importEncryptedPayload(enc, 'passwort1234567', 'Doppelt', 'test'), /WALLET_EXISTS: Mein Import/)
  assert.throws(() => store.restoreFromMnemonic('Doppelt', 'passwort1234567', ABANDON, '', 'test', 'bip44'), /WALLET_EXISTS/)
  assert.equal(store.listWallets('test').length, 1)
})
test('#2: Import ins falsche Netz und kaputte Dateien werden abgelehnt', () => {
  const w = store.listWallets('test')[0]
  const enc = exportOf(w.id, 'test')
  assert.throws(() => store.importEncryptedPayload(enc, 'passwort1234567', 'X', 'main'), /IMPORT_NETWORK/)
  assert.throws(() => store.importEncryptedPayload({ salt: 'zz', iv: '', tag: '', data: '' }, 'p', 'X', 'test'), /IMPORT_FORMAT/)
  assert.throws(() => store.importEncryptedPayload(null, 'p', 'X', 'test'), /IMPORT_FORMAT/)
})
test('Store: Wallet-IDs mit Pfad-Tricks werden abgelehnt', () => {
  assert.throws(() => store.unlockWallet('../../x', 'passwort1234567', 'test'), /Wallet not found/)
  assert.throws(() => store.revealMnemonic('a/b', 'passwort1234567', 'test'), /Wallet not found/)
})
test('#35: fehlender Name / Passwort wird genau benannt', () => {
  assert.throws(() => store.saveNewWallet('  ', 'passwort1234567', ABANDON, '', 'test', 'bip44'), /NAME_MISSING/)
  assert.throws(() => store.saveNewWallet('a', '', ABANDON, '', 'test', 'bip44'), /PASSWORD_MISSING/)
})

/* ---------- #10/#46: Zeitsperre ---------- */
test('#10: Zeitsperre nur ganze sats, nicht mehr als verfügbar, Dauer gültig (R3: Mindestens 1000 sats und höchstens 20 Jahre wie Android)', () => {
  assert.throws(() => timelock.validateLock(1000.5, 1, 5000), /TL_AMOUNT/)
  assert.throws(() => timelock.validateLock(0, 1, 1000), /TL_AMOUNT/)
  assert.throws(() => timelock.validateLock(999, 1, 5000), /TL_AMOUNT/)
  assert.throws(() => timelock.validateLock(1001, 1, 1000), /TL_TOO_MUCH/)
  assert.throws(() => timelock.validateLock(1000, 0, 1000), /TL_DURATION/)
  assert.throws(() => timelock.validateLock(1000, 24 * 366 * 20 + 1, 1000), /TL_DURATION/)
  assert.throws(() => timelock.validateLock(1000, 1, null), /TL_BALANCE_UNKNOWN/)
  assert.deepEqual(timelock.validateLock(1000, 2, 1000), { lockSats: 1000, hours: 2 })
})
test('#10/#46: timelocks.json mit 0600, Einlösen erst nach Ablauf und nur für eigene Adresse; R3: danach im Verlauf (released), kein zweites Einlösen', () => {
  const e = timelock.createTimelock({ address: '1A', lockSats: 1000, hours: 1, availableSats: 2000 })
  assert.equal(mode(timelock.FILE), 0o600)
  assert.throws(() => timelock.unlockTimelock({ lockEntry: { id: e.id }, address: '1A' }), /TL_NOT_EXPIRED/)
  // abgelaufene Sperre direkt in die Datei schreiben (Test)
  const list = timelock.loadLocks()
  list.push({ id: 'tl_old', type: 'app', address: '1A', lockSats: 5, lockUnix: 1000 })
  fs.writeFileSync(timelock.FILE, JSON.stringify(list))
  assert.throws(() => timelock.unlockTimelock({ lockEntry: { id: 'tl_old' }, address: '1B' }), /No lock/)
  assert.equal(timelock.unlockTimelock({ lockEntry: { id: 'tl_old', lockUnix: 0 }, address: '1A' }), true)
  const after = timelock.loadLocks().find(function (l) { return l.id === 'tl_old' })
  assert.equal(after.status, 'released')
  assert.throws(() => timelock.unlockTimelock({ lockEntry: { id: 'tl_old' }, address: '1A' }), /TL_CLOSED/)
  assert.equal(mode(timelock.FILE), 0o600)
})

/* ---------- #36: Alles senden ---------- */
const priv = PrivateKey.fromRandom()
const addr = priv.toPublicKey().toAddress('mainnet')
const dest = PrivateKey.fromRandom().toPublicKey().toAddress('mainnet')
let fakeN = 0
function fakeUtxo (value) {
  const t = new Transaction()
  t.addInput({ sourceTXID: '11'.repeat(30) + (++fakeN).toString(16).padStart(4, '0'), sourceOutputIndex: 0, unlockingScript: new Script(), sequence: 0xffffffff })
  t.addOutput({ satoshis: value, lockingScript: new P2PKH().lock(addr) })
  pending.recordPendingTx({ txid: t.id('hex'), rawHex: t.toHex(), network: 'main', address: 'x', spent: [] })
  return { tx_hash: t.id('hex'), tx_pos: 0, value: value }
}
async function prepAll (values, amount, rate) {
  return core.prepareSend({ priv, fromAddr: addr, network: 'main', recipients: [{ address: dest, satoshis: amount }], feeRate: rate, sources: [{ address: addr, priv, utxos: values.map(fakeUtxo) }] })
}
test('#36: „Alles senden“-Betrag lässt sich wirklich signieren (1, 30, 120 Münzen; alle Gebührenstufen)', async () => {
  for (const vals of [[100000], Array(30).fill(1000), Array(120).fill(5000), [700, 800, 100000, 2500]]) {
    for (const rate of ['auto', 'low', 'normal', 'high']) {
      const m = core.maxSendable(vals, rate, 0)
      assert.ok(m.sats > 0)
      const p = await prepAll(vals, m.sats, rate)
      const tx = Transaction.fromHex(p.raw)
      const sum = vals.reduce(function (a, b) { return a + b }, 0)
      const outSum = tx.outputs.reduce(function (a, o) { return a + Number(o.satoshis) }, 0)
      assert.equal(p.summary.amount, m.sats)
      assert.ok(sum - outSum >= p.summary.fee - 0 && p.summary.change === 0, 'kein Wechselgeld bei Max')
      assert.ok(m.fee - p.summary.fee <= 2 * vals.length * 5 + 1, 'Reserve klein')
    }
  }
})
test('#36: zu wenig Guthaben bzw. gesperrter Betrag', () => {
  assert.equal(core.maxSendable([], 'auto').sats, 0)
  assert.equal(core.maxSendable([100], 'auto').sats, 0, 'unter Staubgrenze')
  assert.equal(core.maxSendable([100000], 'auto', 60000).sats, 100000 - 60000 - 50)
})

/* ---------- #7: Verlauf mit Betrag/Richtung ---------- */
test('#7: Betrag und Richtung je Transaktion (Eingang, Ausgang mit Gebühr, an sich selbst)', () => {
  const me = PrivateKey.fromRandom().toPublicKey().toAddress('mainnet')
  const other = PrivateKey.fromRandom().toPublicKey().toAddress('mainnet')
  const prev = new Transaction()
  prev.addInput({ sourceTXID: '22'.repeat(32), sourceOutputIndex: 0, unlockingScript: new Script(), sequence: 0xffffffff })
  prev.addOutput({ satoshis: 10000, lockingScript: new P2PKH().lock(me) })
  const own = historyMod.ownScripts([me])
  const prevs = new Map([[prev.id('hex'), prev]])
  // Eingang: prev selbst (Eingänge fremd/unbekannt)
  const rin = historyMod.netFromTxs(prev, new Map(), own)
  assert.equal(rin.net, 10000)
  assert.equal(rin.direction, 'in')
  // Ausgang: 7000 an other, 2900 Wechsel, 100 Gebühr
  const out = new Transaction()
  out.addInput({ sourceTXID: prev.id('hex'), sourceOutputIndex: 0, unlockingScript: new Script(), sequence: 0xffffffff })
  out.addOutput({ satoshis: 7000, lockingScript: new P2PKH().lock(other) })
  out.addOutput({ satoshis: 2900, lockingScript: new P2PKH().lock(me) })
  const rout = historyMod.netFromTxs(out, prevs, own)
  assert.equal(rout.net, -7100)
  assert.equal(rout.fee, 100)
  assert.equal(rout.direction, 'out')
  // an sich selbst
  const self = new Transaction()
  self.addInput({ sourceTXID: prev.id('hex'), sourceOutputIndex: 0, unlockingScript: new Script(), sequence: 0xffffffff })
  self.addOutput({ satoshis: 9900, lockingScript: new P2PKH().lock(me) })
  assert.equal(historyMod.netFromTxs(self, prevs, own).direction, 'self')
})

/* ---------- #12/#13: Einstellungen + Swap-Prüfdaten ---------- */
test('#12: Auto-Sperre 1–60 Min., Standard 5 (wie Android), gespeichert mit 0600; „0 = aus“ gibt es nicht', () => {
  assert.equal(settings.load().autoLockMin, 5)
  assert.equal(settings.save({ autoLockMin: 3 }).autoLockMin, 3)
  assert.equal(settings.load().autoLockMin, 3)
  assert.equal(settings.normAutoLock(0), 5)
  assert.equal(settings.normAutoLock(999), 60)
  assert.equal(mode(settings.FILE), 0o600)
  assert.equal(settings.load().source, 'auto')
})
test('#13: Swap-Prüfdaten bleiben nach dem Sperren erhalten (Datei 0600) und schützen die Einzahlung', () => {
  const swapLib = require('../wallet-swap.cjs')
  swapmem.remember('sw_1', { from: 'bsv', payinAddress: '1BoatSLRHtKNngkdXEeobR76b53LETtpyT', sats: 5000, demo: false })
  assert.equal(mode(swapmem.FILE), 0o600)
  delete require.cache[require.resolve('../wallet-swapmem.cjs')]
  const again = require('../wallet-swapmem.cjs').get('sw_1')
  assert.equal(again.sats, 5000)
  const st = { fromCurrency: 'bsv', status: 'waiting', refundAddress: 'ME', payinAddress: '1KFHE7w8BhaENAswwryaoccDb6qcT6DbYY', expectedAmountFrom: '0.00005' }
  assert.throws(() => swapLib.depositFromStatus(st, 'ME', again), /Einzahlungsadresse hat sich geändert/)
  swapmem.remember('../evil', { sats: 1 })
  assert.equal(swapmem.get('../evil'), null)
})

test('r5: „Wallet entfernen“ verschiebt die verschlüsselte Datei nach deleted/ (0600), nichts wird endgültig gelöscht', () => {
  const w = store.saveNewWallet('Weg', 'passwort1234567', require('bip39').generateMnemonic(), '', 'test', 'bip44') // Test-Seed, nur im Wegwerf-HOME
  const dir = path.join(home, '.kallubi-bsv-wallet', 'wallets', 'test')
  const orig = fs.readFileSync(path.join(dir, w.id + '.enc.json'), 'utf8')
  assert.throws(() => store.deleteWallet(w.id, 'falsch-falsch', 'test'))
  assert.ok(fs.existsSync(path.join(dir, w.id + '.enc.json')), 'falsches Passwort → bleibt')
  store.deleteWallet(w.id, 'passwort1234567', 'test')
  assert.ok(!fs.existsSync(path.join(dir, w.id + '.enc.json')))
  assert.ok(!store.listWallets('test').some(x => x.id === w.id), 'nicht mehr in der Liste')
  const moved = fs.readdirSync(path.join(dir, 'deleted')).filter(f => f.startsWith(w.id + '-'))
  assert.equal(moved.length, 1)
  const mf = path.join(dir, 'deleted', moved[0])
  assert.equal(fs.readFileSync(mf, 'utf8'), orig, 'Inhalt unverändert (verschlüsselt)')
  assert.equal(mode(mf), 0o600)
})

test('r5 (#1): Export trägt nur Pfade, Import leitet die Adressen daraus neu ab (voller Saldo nach Import)', () => {
  const sweep = require('../wallet-sweep.cjs')
  const derive = require('../wallet-derive.cjs')
  const m = require('bip39').generateMnemonic() // Wegwerf-Seed
  const w = store.restoreFromMnemonic('Pfade', 'passwort1234567', m, '', 'test', 'bip44')
  const sess = store.unlockWallet(w.id, 'passwort1234567', 'test')
  const a00 = derive.deriveBip32(m, '', 'm/0/0', 'test').address
  assert.equal(sweep.rememberFound(w.id, sess, [{ path: 'm/0/0', address: a00 }, { path: 'm/0/1', address: a00 }]), 1, 'falsche Zuordnung wird verworfen')
  const kp = sweep.knownPaths(w.id)
  assert.deepEqual(kp, ['m/0/0'])
  assert.ok(kp.every(p => !/[13mn][1-9A-HJ-NP-Za-km-z]{25,}/.test(p)), 'keine Adressen in der Liste')
  // neue Wallet-ID (wie nach Import): Pfade → Adressen
  const n = sweep.rememberPaths('w_importiert_abc123', sess, kp.concat(['../x', 'm/abc', 42]))
  assert.equal(n, 1)
  assert.deepEqual(sweep.loadKnown('w_importiert_abc123'), [{ address: a00, path: 'm/0/0' }])
})
