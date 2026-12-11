'use strict'
// r7: verschlüsselte Nutzerdaten je Wallet (Adressbuch, zuletzt verwendet, Kauf-Verlauf) + sichere Übernahme der alten Klartext-Daten
const { test } = require('node:test')
const assert = require('node:assert')
const fs = require('fs')
const os = require('os')
const path = require('path')
const crypto = require('crypto')
const { PrivateKey } = require('@bsv/sdk')
const { home } = require('./_helpers')
const KH = require('../ui-helpers.js')
const U = require('../wallet-userdata.cjs')
const guard = require('../wallet-guard.cjs')

const ADDR = '1LqBGSKuX5yYUonjxT5qGfpUsXKYYWeabA'
const OTHER = '1BoatSLRHtKNngkdXEeobR76b53LETtpyT'
const TADDR = PrivateKey.fromRandom().toAddress('testnet')
const isValid = (a, net) => KH.isValidAddress(String(a || '').trim(), net === 'test' ? 'test' : 'main')
function tmpDir () { return fs.mkdtempSync(path.join(os.tmpdir(), 'kallubi-ud-')) }
function sess (over) {
  return Object.assign({ id: 'w1', network: 'main', address: ADDR, dataKey: U.masterKey({ mnemonic: 'abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about', passphrase: '' }) }, over || {})
}
const mk = (dir) => U.createStore({ dir, isValidAddress: isValid })
const contact = (name, address) => ({ name, address, note: '' })

test('Hauptschlüssel: stabil, 32 Byte, hängt an Seed+Zusatzwort bzw. WIF, nicht am Passwort', () => {
  const m = { mnemonic: 'a b c d e f g h i j k l', passphrase: '' }
  const k1 = U.masterKey(m); const k2 = U.masterKey(Object.assign({}, m, { wif: 'egal', password: 'x' }))
  assert.strictEqual(k1.length, 32); assert.ok(k1.equals(k2))
  assert.ok(!k1.equals(U.masterKey(Object.assign({}, m, { passphrase: 'x' }))), 'Zusatzwort ändert den Schlüssel')
  const w = U.masterKey({ wif: PrivateKey.fromRandom().toWif() })
  assert.strictEqual(w.length, 32); assert.ok(!w.equals(k1))
  assert.throws(() => U.masterKey({}), /USERDATA_KEY/); assert.throws(() => U.masterKey(null), /USERDATA_KEY/)
})

test('Speichern/Laden: Datei 0600, kein Klartext (Name, Adresse, Notiz, Tausch-ID), Rück-Lesen stimmt', () => {
  const dir = tmpDir(); const st = mk(dir); const s = sess()
  assert.strictEqual(st.load(s).status, 'new')
  st.save(s, 'contacts', [{ name: 'Bäckerei Müller', address: OTHER, note: 'Brötchen-Konto' }])
  st.save(s, 'recent', [OTHER, ADDR])
  st.save(s, 'swaps', [{ id: 'SWAPID123', own: ADDR, payin: OTHER, status: 'waiting', created: 1700000000000, fromAmount: 0.5 }])
  const f = path.join(dir, 'main', 'w1.json')
  assert.strictEqual(fs.statSync(f).mode & 0o777, 0o600)
  const raw = fs.readFileSync(f, 'utf8')
  for (const needle of ['Müller', 'Brötchen', OTHER, ADDR, 'SWAPID123', 'waiting', 'contacts']) assert.ok(!raw.includes(needle), 'Klartext: ' + needle)
  const j = JSON.parse(raw); assert.deepStrictEqual(Object.keys(j).sort(), ['data', 'iv', 'salt', 'tag', 'v'])
  const r = st.load(s)
  assert.strictEqual(r.status, 'ok'); assert.strictEqual(r.doc.contacts[0].name, 'Bäckerei Müller'); assert.deepStrictEqual(r.doc.recent, [OTHER, ADDR]); assert.strictEqual(r.doc.swaps[0].id, 'SWAPID123')
  assert.ok(!fs.existsSync(f + '.tmp'), 'keine Temp-Datei übrig')
  // zweites Speichern = neues Salz + neuer IV (kein Schlüssel-/IV-Wiederverwenden)
  const j1 = JSON.parse(fs.readFileSync(f, 'utf8')); st.save(s, 'recent', [ADDR]); const j2 = JSON.parse(fs.readFileSync(f, 'utf8'))
  assert.notStrictEqual(j1.salt, j2.salt); assert.notStrictEqual(j1.iv, j2.iv)
})

test('Andere Wallet / anderer Schlüssel / unterschobene Datei: nichts lesbar, alte Datei wird beiseitegelegt (nicht gelöscht)', () => {
  const dir = tmpDir(); const st = mk(dir)
  const a = sess(); st.save(a, 'contacts', [contact('A', OTHER)])
  // Datei von Wallet w1 als w2 unterschieben (gleicher Schlüssel, andere ID → AAD/Info passen nicht)
  fs.copyFileSync(path.join(dir, 'main', 'w1.json'), path.join(dir, 'main', 'w2.json'))
  const r2 = st.load(sess({ id: 'w2' }))
  assert.strictEqual(r2.status, 'quarantined'); assert.deepStrictEqual(r2.doc.contacts, [])
  assert.ok(fs.readdirSync(path.join(dir, 'main', 'corrupt')).some((x) => /^w2-\d+-[0-9a-f]{6}\.json$/.test(x)), 'beiseitegelegt')
  assert.ok(fs.existsSync(path.join(dir, 'main', 'w1.json')), 'Original unberührt')
  // falscher Schlüssel (andere Wallet-ID gleicher Datei-Name nicht nötig)
  const bad = sess({ dataKey: crypto.randomBytes(32) })
  assert.strictEqual(st.load(bad).status, 'quarantined')
  // Netz-Bindung: gleiche ID im Testnet ist eine andere Datei
  assert.strictEqual(st.load(sess({ network: 'test', address: TADDR })).status, 'new')
})

test('Manipulation, abgeschnittene/kaputte Datei, falsche Formen → beiseitegelegt, nie Absturz, nie Überschreiben ohne Spur', () => {
  const dir = tmpDir(); const st = mk(dir); const s = sess()
  st.save(s, 'contacts', [contact('A', OTHER)])
  const f = path.join(dir, 'main', 'w1.json'); const good = fs.readFileSync(f, 'utf8')
  const cases = {
    bitflip: () => { const j = JSON.parse(good); j.data = (j.data[0] === 'a' ? 'b' : 'a') + j.data.slice(1); return JSON.stringify(j) },
    tag: () => { const j = JSON.parse(good); j.tag = '00'.repeat(16); return JSON.stringify(j) },
    truncated: () => good.slice(0, 40), empty: () => '', array: () => '[]', nul: () => 'null', junk: () => '\u0000\u0001garbage',
    shortSalt: () => { const j = JSON.parse(good); j.salt = 'ab'; return JSON.stringify(j) }, version: () => { const j = JSON.parse(good); j.v = 2; return JSON.stringify(j) },
    hugeData: () => { const j = JSON.parse(good); j.data = 'ab'.repeat(U.LIMITS.bytes + 100); return JSON.stringify(j) }, nonhex: () => { const j = JSON.parse(good); j.iv = 'zz'.repeat(12); return JSON.stringify(j) }
  }
  let n = 0
  for (const [name, mkText] of Object.entries(cases)) {
    fs.writeFileSync(f, mkText())
    const r = st.load(s)
    assert.strictEqual(r.status, 'quarantined', name); assert.deepStrictEqual(r.doc, { contacts: [], recent: [], swaps: [], change: {} }, name)
    assert.ok(!fs.existsSync(f), name + ': Originaldatei weg (beiseitegelegt)'); n++
    assert.strictEqual(fs.readdirSync(path.join(dir, 'main', 'corrupt')).length, n, name)
  }
})

test('E/A-Fehler (Datei nicht lesbar / nicht schreibbar): Fehler USERDATA_IO, bestehende Datei bleibt unberührt', () => {
  const dir = tmpDir(); const st = mk(dir); const s = sess()
  st.save(s, 'contacts', [contact('A', OTHER)])
  const f = path.join(dir, 'main', 'w1.json'); const before = fs.readFileSync(f, 'utf8')
  fs.mkdirSync(f + '.tmp') // Temp-Datei kann nicht angelegt werden
  assert.throws(() => st.save(s, 'recent', [ADDR]), /USERDATA_IO/)
  assert.strictEqual(fs.readFileSync(f, 'utf8'), before)
  fs.rmdirSync(f + '.tmp')
  const dir2 = tmpDir(); const st2 = mk(dir2); fs.mkdirSync(path.join(dir2, 'main')); fs.mkdirSync(path.join(dir2, 'main', 'w1.json')) // „Datei“ ist ein Ordner → Lesefehler
  assert.throws(() => st2.load(s), /USERDATA_IO/)
  assert.throws(() => st2.save(s, 'recent', [ADDR]), /USERDATA_IO/)
  assert.ok(fs.statSync(path.join(dir2, 'main', 'w1.json')).isDirectory(), 'nichts überschrieben/verschoben')
})

test('Prüfung der Eingaben: ungültige/fremde Adressen, Steuerzeichen, Doppelte, Obergrenzen, Prototyp-Tricks, zu groß', () => {
  const dir = tmpDir(); const st = mk(dir); const s = sess()
  const out = st.save(s, 'contacts', [contact('Gut', OTHER), contact('Testnet-Adresse im Mainnet', TADDR), contact('Kaputt', ADDR.slice(0, -1) + 'x'), contact('', ADDR),
    { name: 'Dopp\u202Eelt\u0000', address: OTHER, note: 'n\u200Bote' }, { name: 'Ohne Adresse' }, null, 'x', [], { __proto__: { admin: 1 }, name: 'P', address: ADDR, constructor: 'x', note: 'p' }])
  assert.deepStrictEqual(out.map((c) => c.name), ['Gut', 'P'])
  assert.ok(!('admin' in out[1]) && Object.keys(out[1]).every((k) => ['name', 'address', 'note', 'created', 'updated'].includes(k)))
  assert.strictEqual(st.save(s, 'contacts', [{ name: 'x\u202Ey\u0000z\u200B', address: OTHER, note: 'a\u0007b' }])[0].name, 'xyz')
  assert.strictEqual(st.save(s, 'recent', [OTHER, ADDR, OTHER, TADDR, 'x', 5, null, ADDR, OTHER, ADDR]).length, 2)
  const many = []; for (let i = 0; i < 600; i++) many.push(contact('c' + i, PrivateKey.fromRandom().toAddress())); 
  assert.strictEqual(st.save(s, 'contacts', many).length, U.LIMITS.contacts)
  const swaps = []; for (let i = 0; i < 80; i++) swaps.push({ id: 'S' + i, own: ADDR })
  assert.strictEqual(st.save(s, 'swaps', swaps).length, U.LIMITS.swaps)
  const sw = st.save(s, 'swaps', [{ id: '../x' }, { id: 'ok1', own: ADDR, status: 's'.repeat(1000), fromAmount: Infinity, toAmount: NaN, created: -5, extra: 'drop', demo: 'yes' }])
  assert.deepStrictEqual(Object.keys(sw[0]).sort(), ['id', 'own', 'status']); assert.strictEqual(sw[0].status.length, 300)
  const pv = st.save(s, 'swaps', [{ id: 'P1', own: ADDR, provider: 'changenow' }, { id: 'P2', own: ADDR, provider: 'exolix' }, { id: 'P3', own: ADDR, provider: 'evil' }, { id: 'P4', own: ADDR, provider: { x: 1 } }])
  assert.deepStrictEqual(pv.map((x) => x.provider), ['changenow', 'exolix', undefined, undefined]) // r9: nur bekannte Anbieter
  assert.throws(() => st.save(s, 'nope', []), /USERDATA_INVALID/); assert.throws(() => st.save(s, 'contacts', 'x'), /USERDATA_INVALID/)
  // Obergrenzen der Listen halten die Datei weit unter dem 512-KB-Limit (USERDATA_TOO_BIG bleibt als Sicherung)
  assert.ok(Buffer.byteLength(JSON.stringify(st.load(s).doc)) < U.LIMITS.bytes)
})

test('Gesperrt: ohne Schlüssel (oder nach wipeSession) geht nichts; Schlüssel wird beim Sperren überschrieben', () => {
  const dir = tmpDir(); const st = mk(dir)
  assert.throws(() => st.load(null), /Locked/); assert.throws(() => st.save({ id: 'w1', network: 'main' }, 'recent', []), /Locked/)
  assert.throws(() => st.load(sess({ dataKey: Buffer.alloc(16) })), /Locked/); assert.throws(() => st.load(sess({ id: '../x' })), /USERDATA_ID/)
  const s = sess(); const key = s.dataKey; guard.wipeSession(s)
  assert.ok(key.equals(Buffer.alloc(32)), 'Puffer genullt'); assert.strictEqual(s.dataKey, null)
  assert.throws(() => st.load(s), /Locked/)
})

test('Übernahme (migrate): schreibt verschlüsselt, nur eigene Tausch-Einträge, bestehende Einträge gewinnen, wiederholbar', () => {
  const dir = tmpDir(); const st = mk(dir); const s = sess()
  st.save(s, 'contacts', [{ name: 'Neu', address: OTHER, note: 'bleibt' }])
  const r = st.migrate(s, {
    contacts: [contact('Alt-Name', OTHER), contact('Zweiter', ADDR), contact('Fremdnetz', TADDR)],
    recent: [ADDR, 'müll'],
    swaps: [{ id: 'MINE1', own: ADDR, status: 'waiting' }, { id: 'THEIRS', own: OTHER }, { id: 'NOOWN' }, { id: '../bad', own: ADDR }]
  })
  assert.strictEqual(r.ok, true); assert.deepStrictEqual(r.swapIds, ['MINE1'])
  const d = st.load(s).doc
  assert.deepStrictEqual(d.contacts.map((c) => c.name + ':' + c.note), ['Neu:bleibt', 'Zweiter:']); assert.deepStrictEqual(d.recent, [ADDR]); assert.deepStrictEqual(d.swaps.map((x) => x.id), ['MINE1'])
  const again = st.migrate(s, { contacts: [contact('Alt-Name', OTHER)], swaps: [{ id: 'MINE1', own: ADDR, status: 'IGNORED' }] })
  assert.strictEqual(again.ok, true); assert.strictEqual(st.load(s).doc.swaps[0].status, 'waiting')
  // schon vorhandene Einträge zählen als „sicher übernommen“ (stehen in der Datei)
  assert.deepStrictEqual(again.swapIds, ['MINE1'])
  assert.throws(() => st.migrate(null, {}), /Locked/)
})

test('Übernahme bei Fehler: wirft, Datei unverändert (Fenster darf den Klartext dann NICHT löschen)', () => {
  const dir = tmpDir(); const st = mk(dir); const s = sess()
  st.save(s, 'contacts', [contact('A', OTHER)]); const f = path.join(dir, 'main', 'w1.json'); const before = fs.readFileSync(f, 'utf8')
  fs.mkdirSync(f + '.tmp')
  assert.throws(() => st.migrate(s, { contacts: [contact('B', ADDR)] }), /USERDATA_IO/)
  assert.strictEqual(fs.readFileSync(f, 'utf8'), before)
})

test('Wallet löschen: Nutzerdaten-Datei wird entfernt, andere Wallets bleiben', () => {
  const dir = tmpDir(); const st = mk(dir)
  st.save(sess(), 'recent', [ADDR]); st.save(sess({ id: 'w2' }), 'recent', [OTHER])
  assert.strictEqual(st.remove('main', 'w1'), true); assert.strictEqual(st.remove('main', 'w1'), false)
  assert.ok(!fs.existsSync(path.join(dir, 'main', 'w1.json'))); assert.ok(fs.existsSync(path.join(dir, 'main', 'w2.json')))
  assert.throws(() => st.remove('main', '../w2'), /USERDATA_ID/)
})

test('Wallet-Store: unlockWallet liefert dataKey (aus Seed), Seed-Wallet und WIF-Wallet; Passwort ändern ändert den Schlüssel nicht', () => {
  const store = require('../wallet-store.cjs')
  const m = 'abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about'
  const w = store.restoreFromMnemonic('UD', 'richtig-langes-pw', m, '', 'main', 'bip44', "m/44'/0'/0'/0/0")
  const a = store.unlockWallet(w.id, 'richtig-langes-pw', 'main')
  assert.ok(Buffer.isBuffer(a.dataKey) && a.dataKey.length === 32)
  assert.ok(a.dataKey.equals(U.masterKey({ mnemonic: m, passphrase: '' })))
  store.changePassword(w.id, 'richtig-langes-pw', 'ganz-anderes-pw-123', 'main')
  assert.ok(store.unlockWallet(w.id, 'ganz-anderes-pw-123', 'main').dataKey.equals(a.dataKey))
  const wif = PrivateKey.fromRandom().toWif()
  const w2 = store.importFromWif('W', 'richtig-langes-pw', wif, 'main')
  const k2 = store.unlockWallet(w2.id, 'richtig-langes-pw', 'main').dataKey
  assert.ok(k2.equals(U.masterKey({ wif })) && !k2.equals(a.dataKey))
})

/* ---------- Fenster-Seite (ui-data.js) mit echter Verschlüsselung dahinter ---------- */
function fakeWindow (dir, s, opts) {
  opts = opts || {}
  const st = mk(dir); const ls = new Map(); const calls = []
  const root = {
    localStorage: { getItem: (k) => (ls.has(k) ? ls.get(k) : null), setItem: (k, v) => ls.set(k, String(v)), removeItem: (k) => ls.delete(k) },
    kallubi: {
      userdataLoad: async (o) => { (root.ids = root.ids || []).push(o && o.walletId); calls.push('load'); if (opts.failLoad) throw new Error('USERDATA_IO'); const r = st.load(s); return { contacts: r.doc.contacts, recent: r.doc.recent, swaps: r.doc.swaps, status: r.status } },
      userdataSave: async (o) => { calls.push('save'); (root.ids = root.ids || []).push(o.walletId); return st.save(s, o.kind, o.list) },
      userdataMigrate: async (o) => { calls.push('migrate'); if (opts.failMigrate) throw new Error('USERDATA_IO'); return st.migrate(s, o) }
    }
  }
  const mod = { exports: {} }
  new Function('module', 'globalThis', 'window', fs.readFileSync(path.join(__dirname, '..', 'ui-data.js'), 'utf8'))(mod, root, undefined)
  return { UD: mod.exports, ls, st, calls, root }
}

test('Fenster: Übernahme löscht den Klartext erst nach erfolgreichem verschlüsselten Schreiben – und nur das Übernommene', async () => {
  const dir = tmpDir(); const s = sess(); const w = fakeWindow(dir, s)
  const k = w.UD.legacyKeys('main')
  w.ls.set(k.contacts, JSON.stringify([contact('Alt', OTHER)]))
  w.ls.set(k.recent, JSON.stringify([OTHER]))
  w.ls.set(k.swaps, JSON.stringify([{ id: 'MINE1', own: ADDR }, { id: 'THEIRS', own: OTHER }]))
  w.ls.set('kallubi_lang', 'de') // fremde Einstellung bleibt
  const r = await w.UD.onUnlock('main', ADDR, 'w1')
  assert.strictEqual(r.ok, true); assert.strictEqual(r.migrated, true)
  assert.strictEqual(w.ls.has(k.contacts), false); assert.strictEqual(w.ls.has(k.recent), false)
  assert.deepStrictEqual(JSON.parse(w.ls.get(k.swaps)).map((x) => x.id), ['THEIRS'], 'Eintrag einer anderen Wallet bleibt (noch nicht übernommen)')
  assert.strictEqual(w.ls.get('kallubi_lang'), 'de')
  assert.deepStrictEqual(w.UD.get('contacts').map((c) => c.name), ['Alt']); assert.deepStrictEqual(w.UD.get('swaps').map((x) => x.id), ['MINE1'])
  // zweite Wallet übernimmt den Rest
  const w2 = fakeWindow(dir, sess({ id: 'w2', address: OTHER })); w2.ls.set(k.swaps, w.ls.get(k.swaps))
  await w2.UD.onUnlock('main', OTHER, 'w2'); assert.strictEqual(w2.ls.has(k.swaps), false); assert.deepStrictEqual(w2.UD.get('swaps').map((x) => x.id), ['THEIRS'])
})

test('Fenster: schlägt die Übernahme fehl, bleibt der Klartext stehen und das Entsperren klappt trotzdem', async () => {
  const dir = tmpDir(); const w = fakeWindow(dir, sess(), { failMigrate: true }); const k = w.UD.legacyKeys('main'); const errs = []
  w.UD.setErrorHandler((e) => errs.push(e.message))
  w.ls.set(k.contacts, JSON.stringify([contact('Alt', OTHER)]))
  const r = await w.UD.onUnlock('main', ADDR, 'w1')
  assert.strictEqual(r.ok, true); assert.strictEqual(r.migrated, false)
  assert.ok(w.ls.has(k.contacts), 'Klartext bleibt'); assert.deepStrictEqual(errs, ['USERDATA_IO'])
})

test('Fenster: kaputte Klartext-Liste wird nicht angefasst; Laden scheitert → leer + Schreiben verweigert (nichts wird überschrieben)', async () => {
  const dir = tmpDir(); const w = fakeWindow(dir, sess()); const k = w.UD.legacyKeys('main')
  w.ls.set(k.contacts, '{kaputt'); w.ls.set(k.recent, JSON.stringify([OTHER]))
  await w.UD.onUnlock('main', ADDR, 'w1')
  assert.strictEqual(w.ls.get(k.contacts), '{kaputt', 'nicht lesbarer Klartext bleibt unangetastet'); assert.strictEqual(w.ls.has(k.recent), false)
  const dir2 = tmpDir(); const w2 = fakeWindow(dir2, sess(), { failLoad: true }); const errs = []; w2.UD.setErrorHandler((e) => errs.push(e.message))
  const r = await w2.UD.onUnlock('main', ADDR, 'w1')
  assert.strictEqual(r.ok, false); assert.strictEqual(w2.UD.ready(), false); assert.deepStrictEqual(w2.UD.get('contacts'), [])
  await assert.rejects(w2.UD.set('contacts', [contact('X', OTHER)])); assert.ok(errs.length >= 2)
  assert.ok(!w2.calls.includes('save') && !w2.calls.includes('migrate'))
})

test('Fenster: Speichern der Reihe nach, Sperren leert den Zwischenspeicher, danach kein Zugriff', async () => {
  const dir = tmpDir(); const w = fakeWindow(dir, sess()); await w.UD.onUnlock('main', ADDR, 'w1')
  await Promise.all([w.UD.set('recent', [OTHER]), w.UD.set('recent', [OTHER, ADDR]), w.UD.set('contacts', [contact('A', OTHER)])])
  assert.deepStrictEqual(w.st.load(sess()).doc.recent, [OTHER, ADDR]); assert.strictEqual(w.st.load(sess()).doc.contacts.length, 1)
  w.UD.clear(); assert.deepStrictEqual(w.UD.get('contacts'), []); assert.strictEqual(w.UD.ready(), false)
})

test('Der Renderer nutzt keinen localStorage mehr für Adressbuch/Zuletzt/Tausch (außer der einmaligen Übernahme in ui-data.js)', () => {
  const R = (f) => fs.readFileSync(path.join(__dirname, '..', f), 'utf8')
  for (const f of ['renderer.js', 'ui-r3.js', 'ui-r4.js', 'ui-r5.js', 'ui-r5-restore.js', 'ui-r6.js', 'ui-r7.js']) {
    const t = R(f).split('\n').filter((l) => /localStorage/.test(l) && !/^\s*(\/\/|\/\*)/.test(l)).join('\n')
    assert.doesNotMatch(t, /contacts_v1|swaps_v1|recent_addrs|RECENT_KEY/, f)
  }
  assert.doesNotMatch(R('renderer.js'), /localStorage\.(get|set)Item\(RECENT_KEY/)
})

test('Fenster: „beschädigt, beiseitegelegt“-Hinweis kommt auch dann, wenn danach alte Klartext-Daten übernommen werden', async () => {
  const dir = tmpDir(); const s = sess(); const st = mk(dir); st.save(s, 'recent', [OTHER])
  fs.writeFileSync(path.join(dir, 'main', 'w1.json'), 'kaputt')
  const w = fakeWindow(dir, s); const notes = []; w.UD.setNoticeHandler((k) => notes.push(k))
  w.ls.set(w.UD.legacyKeys('main').contacts, JSON.stringify([contact('Alt', OTHER)]))
  const r = await w.UD.onUnlock('main', ADDR, 'w1')
  assert.strictEqual(r.status, 'quarantined'); assert.deepStrictEqual(notes, ['quarantined']); assert.strictEqual(w.UD.get('contacts').length, 1)
})

test('Fenster: jede Anfrage nennt die Wallet-Kennung; nach dem Sperren wird eine späte Antwort/Fehlermeldung verworfen', async () => {
  const dir = tmpDir(); const w = fakeWindow(dir, sess())
  const errs = []; w.UD.setErrorHandler && w.UD.setErrorHandler((e) => errs.push(e))
  await w.UD.onUnlock('main', ADDR, 'w1')
  w.UD.set('recent', [OTHER]); w.UD.clear() // gesperrt, bevor die Anfrage lief
  await new Promise((r) => setTimeout(r, 50))
  assert.ok(w.root.ids.length >= 2 && w.root.ids.every((x) => x === 'w1'), JSON.stringify(w.root.ids))
  assert.deepStrictEqual(errs, [])
})
