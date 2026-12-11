'use strict'
/* Härtung 29.11.2026: Regressionstests zu den Befunden der Angreifer-Prüfung (siehe CHANGES.md, r20). */
const test = require('node:test')
const assert = require('node:assert')
const fs = require('fs')
const os = require('os')
const path = require('path')
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'kallubi-r20-'))
process.env.HOME = TMP; process.env.USERPROFILE = TMP
const ROOT = path.join(__dirname, '..')
const { PrivateKey, Utils } = require(path.join(ROOT, 'node_modules/@bsv/sdk'))
const core = require(path.join(ROOT, 'wallet-core.cjs'))
const chain = require(path.join(ROOT, 'wallet-chain.cjs'))
const cfg = require(path.join(ROOT, 'wallet-config.cjs'))
const derive = require(path.join(ROOT, 'wallet-derive.cjs'))
const sweep = require(path.join(ROOT, 'wallet-sweep.cjs'))
const hist = require(path.join(ROOT, 'wallet-history.cjs'))
const ABANDON = 'abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about'
const rnd = () => Utils.toBase58Check(Array.from(require('crypto').randomBytes(20)), [0])

test('H-2: manipulierte (unverschlüsselte) hdcache-Datei kann keine fremden Adressen als „eigen“ einschleusen', () => {
  const k = derive.deriveKallubi(ABANDON, '', 'main')
  const p0 = "m/44'/236'/0'/0/3"
  const good = derive.deriveBip32(ABANDON, '', p0, 'main').address
  const foreign = rnd()
  const session = { id: 'w1', mnemonic: ABANDON, passphrase: '', network: 'main', address: k.address }
  const dir = path.join(TMP, '.kallubi-bsv-wallet'); fs.mkdirSync(dir, { recursive: true })
  fs.writeFileSync(path.join(dir, 'hdcache-w1.json'), JSON.stringify({ v: 2, used: [{ address: good, path: p0 }, { address: foreign, path: p0 }, { address: foreign, path: "m/44'/236'/0'/0/9" }, { address: rnd(), path: 'kallubi' }] }))
  const list = sweep.sessionAddresses(session)
  assert.ok(list.includes(good), 'echte Cache-Adresse fehlt')
  assert.ok(list.includes(k.address))
  assert.ok(!list.includes(foreign), 'fremde Adresse eingeschleust')
  assert.strictEqual(list.length, 2)
})

test('H-3: höchstens 20 Empfänger – gleich wie Android', async () => {
  const recs = Array.from({ length: 21 }, () => ({ address: rnd(), satoshis: 600 }))
  await assert.rejects(core.prepareSend({ network: 'main', recipients: recs, feeRate: 'auto', sources: [] }), /max\. 20/)
  const ipcSrc = fs.readFileSync(path.join(ROOT, 'wallet-ipc.cjs'), 'utf8')
  assert.match(ipcSrc, /v\.length > 20\) throw bad\('recipients'\)/)
})

test('H-4: Gebührenstufen wie Android – Sparsam 100 / Normal 110 (= Auto) / Schnell 500, keine 150-Stufe mehr', () => {
  assert.deepStrictEqual({ ...cfg.FEE_RATES }, { auto: 110, low: 100, normal: 110, high: 500 })
  const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8')
  assert.ok(!/150 sat\/kB/.test(html), 'alte 150-Stufe noch im Fenster')
  assert.ok(!/data-fee="normal"/.test(html))
  assert.match(html, /data-fee="low"[^>]*>.*100 sat\/kB/)
  assert.match(html, /data-fee="auto"[^>]*><span data-i18n="feeNormal">/)
  assert.match(html, /data-fee="high"[^>]*>.*500 sat\/kB/)
  const r = fs.readFileSync(path.join(ROOT, 'renderer.js'), 'utf8')
  assert.match(r, /const FEE_PRESET_RATES = \{ auto: 110, low: 100, high: 500 \}/)
  assert.match(r, /if \(c === 'normal'\) c = 'auto'/)
})

test('H-5: Verlauf – 404/429 einer einzelnen Adresse leert nicht den ganzen Verlauf; nur benutzte Adressen werden abgefragt', async () => {
  const A = rnd(); const B = rnd(); const C = rnd(); const D = rnd()
  const orig = { used: chain.addressesUsed, history: chain.history, bulk: chain.historyBulk }
  const asked = []
  try {
    // Nachtrag 9: hier der Rückfallweg (Sammel-Verlauf nicht verfügbar) – nie echtes Netz im Test
    chain.historyBulk = async () => { throw new Error('HTTP 500') }
    chain.addressesUsed = async () => new Map([[A, 2], [B, 1], [C, 0], [D, 1]])
    chain.history = async (a) => {
      asked.push(a)
      if (a === B) throw new Error('HTTP 429')
      if (a === D) throw new Error('HTTP 404')
      return [{ txid: 'aa'.repeat(32), height: 5 }, { txid: 'bb'.repeat(32), height: 0 }]
    }
    const out = await hist.historyAll([A, B, C, D], 'main', 20)
    assert.deepStrictEqual(out.map((x) => x.txid), ['bb'.repeat(32), 'aa'.repeat(32)])
    assert.ok(!asked.includes(C), 'unbenutzte Adresse wurde abgefragt')
    // alles scheitert → Fehler bleibt sichtbar (Fenster zeigt „zu viele Anfragen“)
    chain.history = async () => { throw new Error('HTTP 429') }
    await assert.rejects(hist.historyAll([A, B], 'main', 20), /429/)
    // Sammelabfrage scheitert → wie früher jede Adresse einzeln
    chain.addressesUsed = async () => { throw new Error('HTTP 500') }
    asked.length = 0
    chain.history = async (a) => { asked.push(a); return [] }
    assert.deepStrictEqual(await hist.historyAll([A, B, C], 'main', 20), [])
    assert.strictEqual(asked.length, 3)
  } finally { chain.addressesUsed = orig.used; chain.history = orig.history; chain.historyBulk = orig.bulk }
})

test('M-1: Speicher-Bombe – Roh-TX vom Server wird vor dem Lesen über den Hash/Aufbau geprüft', () => {
  const th = require(path.join(ROOT, 'wallet-txhex.cjs'))
  const bomb = '01000000fe00e1f505' + '00'.repeat(40)
  assert.throws(() => th.assertTxShape(bomb), /Eingänge|Länge/)
  assert.throws(() => th.txFromCheckedHex(bomb))
  assert.throws(() => th.txFromVerifiedHex(bomb, 'ab'.repeat(32)), /passt nicht/)
  assert.throws(() => th.assertTxShape('01000000' + '01' + '00'.repeat(36) + '00' + 'ffffffff' + '01' + '0000000000000000' + '00' + '00000000' + '00'), /Restdaten/)
  assert.strictEqual(th.assertTxShape('01000000' + '01' + '00'.repeat(36) + '00' + 'ffffffff' + '01' + '0000000000000000' + '00' + '00000000'), 60)
})

test('H-1: Adresse mit Zeilenumbruch/Sonderzeichen in der Mitte wird abgelehnt (vorher übersprang die Bibliothek den Umbruch)', () => {
  const a = PrivateKey.fromRandom().toPublicKey().toAddress()
  assert.ok(core.isValidAddress(a, 'main'))
  assert.ok(core.isValidAddress(' ' + a + '\n', 'main'), 'Rand-Leerzeichen bleiben erlaubt')
  assert.ok(!core.isValidAddress(a.slice(0, 10) + '\n' + a.slice(10), 'main'))
  assert.ok(!core.isValidAddress(a.slice(0, 10) + ' ' + a.slice(10), 'main'))
})
