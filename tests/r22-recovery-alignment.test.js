'use strict'
/**
 * r22 – Angleichung Wiederherstellung Desktop = Android (Freigabe Kallubi 29.11. 11:00) + Prio-Prüfung „Alles senden nach Wiederherstellen“ (11:01).
 * Nur Wegwerf-Seeds zur Laufzeit. Kein Netz (Kettendaten gefälscht), eigenes HOME. Es wird NICHTS gesendet.
 */
const { home } = require('./_helpers')
const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('fs')
const path = require('path')
const crypto = require('crypto')
const bip39 = require('bip39')
const derive = require('../wallet-derive.cjs')
const paths = require('../wallet-paths.cjs')
const sweep = require('../wallet-sweep.cjs')
const chain = require('../wallet-chain.cjs')
const store = require('../wallet-store.cjs')
const core = require('../wallet-core.cjs')
const seedcheck = require('../wallet-seedcheck.cjs')
const pass = require('../wallet-passphrase.cjs')
const rl = require('../wallet-ratelimit.cjs')
const scan = require('../wallet-scan.cjs')
const { Transaction, P2PKH, LockingScript, Utils } = require('@bsv/sdk')

test('r22 Vorschlag 1: Passphrase – neue Wallet mit Leerzeichen am Rand abgelehnt; Wiederherstellen sucht genau + gekürzt, genau zuerst', () => {
  for (const bad of [' geheim', 'geheim ', '\tgeheim', 'geheim\u00a0', ' ']) assert.throws(() => pass.assertNewPassphrase(bad), /PASSPHRASE_EDGE_SPACE/)
  for (const okp of ['', 'geheim', 'ge heim', 'Ünïcødé 🔑']) assert.equal(pass.assertNewPassphrase(okp), okp)
  assert.deepEqual(pass.passphraseVariants('geheim'), ['geheim'])
  assert.deepEqual(pass.passphraseVariants(' geheim '), [' geheim ', 'geheim'])
  assert.equal(pass.pickVariant([0, 3]), 1)
  assert.equal(pass.pickVariant([2, 3]), 0)
  assert.equal(pass.pickVariant([0, 0]), 0)
  // Hauptprozess: beide Wege zum Anlegen prüfen die Passphrase, Wiederherstellen nimmt sie genau (oder gekürzt nur nach Scan-Fund)
  const main = fs.readFileSync(path.join(__dirname, '..', 'main.js'), 'utf8')
  assert.match(main, /'wallets:generate'[\s\S]{0,200}assertNewPassphrase/)
  assert.match(main, /'wallets:saveNew'[\s\S]{0,300}assertNewPassphrase/)
  assert.match(main, /passphraseVariant === 'trimmed' \? ppRaw\.trim\(\) : ppRaw/)
})

test('r22 Vorschlag 1: Scan mit „geheim “ findet die mit „geheim“ angelegte (alte Android-)Wallet nur über die gekürzte Form', async () => {
  const m = bip39.generateMnemonic(128)
  const target = derive.deriveBip32(m, 'geheim', "m/44'/0'/0'/0/0", 'main').address
  const o = { u: chain.addressesUsed, b: chain.balances }
  try {
    chain.addressesUsed = async (a) => new Map(a.map((x) => [x, x === target ? 2 : 0]))
    chain.balances = async (a) => new Map(a.map((x) => [x, x === target ? 900 : 0]))
    const counts = []
    for (const v of pass.passphraseVariants('geheim ')) {
      const r = await sweep.scanAllTemplates({ mnemonic: m, passphrase: v, network: 'main', gap: 20 })
      counts.push(r.templates.reduce((a, t) => a + t.txCount, 0))
    }
    assert.deepEqual(counts, [0, 2])
    assert.equal(pass.pickVariant(counts), 1)
  } finally { chain.addressesUsed = o.u; chain.balances = o.b }
})

test('r22 Vorschlag 5: nummerierte / Komma-Listen werden angenommen (wie Android cleanSeedText); Prüfsumme schützt weiter', () => {
  const m = bip39.generateMnemonic(128)
  const w = m.split(' ')
  for (const v of [w.map((x, i) => (i + 1) + '. ' + x).join('\n'), w.map((x, i) => (i + 1) + ') ' + x).join(' '), w.join(', '), w.join(' - '), w.map((x) => '• ' + x).join('\n'), w.map((x, i) => (i + 1) + ': ' + x.toUpperCase()).join('; ')]) {
    assert.equal(seedcheck.checkSeed(v).code, 'ok', JSON.stringify(v.length))
    assert.equal(seedcheck.assertSeed(v), m)
  }
  const swapped = [w[1], w[0], ...w.slice(2)].map((x, i) => (i + 1) + '. ' + x).join(' ')
  if (!bip39.validateMnemonic([w[1], w[0], ...w.slice(2)].join(' '))) assert.equal(seedcheck.checkSeed(swapped).code, 'checksum')
  assert.equal(seedcheck.checkSeed('1. ' + w.slice(0, 11).join(' 2. ')).code, 'count')
})

test('r22 Vorschlag 2: Pfad-Tabelle = Vereinigung (neu: Konto 3 von coin 0/236, Kette 1 der Zusatz-Konten), Gap 20 für Zusatz-Konten + Kette 2', () => {
  const plan = paths.scanPlan().map((x) => x.path)
  for (const p of ["m/44'/0'/1'/1/i", "m/44'/0'/2'/0/i", "m/44'/0'/2'/1/i", "m/44'/236'/1'/1/i", "m/44'/236'/2'/0/i", "m/44'/236'/2'/1/i", "m/0'/236'/0'/0/i", "m/44'/236'/0'/2/i", 'm/0/i', 'm/1/i']) assert.ok(plan.includes(p), p)
  assert.equal(paths.gapFor(paths.byId('bip44'), 0, 200), 200)
  assert.equal(paths.gapFor(paths.byId('bip44'), 1, 500), 500)
  assert.equal(paths.gapFor(paths.byId('bsv236'), 2, 200), 20)
  assert.equal(paths.gapFor(paths.byId('bip44a2'), 0, 200), 20)
  assert.equal(paths.gapFor(paths.byId('twetch'), 0, 200), 200)
})

test('r22 Vorschlag 6 (Server-Limit): 429 → warten + neu versuchen; andere Fehler nicht; nach allen Versuchen RATE_LIMITED', async () => {
  let n = 0
  assert.equal(await rl.withRateRetry(async () => { if (n++ < 2) throw new Error('HTTP 429 (Anfrage-Limit, bitte kurz warten)'); return 'ok' }, [1, 1, 1]), 'ok')
  assert.equal(n, 3)
  let k = 0
  await assert.rejects(rl.withRateRetry(async () => { k++; throw new Error('HTTP 500') }, [1, 1]), /HTTP 500/)
  assert.equal(k, 1)
  await assert.rejects(rl.withRateRetry(async () => { throw new Error('HTTP 429') }, [1, 1]), (e) => e.code === 'RATE_LIMITED')
  assert.deepEqual(rl.RATE_WAITS_MS, [5000, 15000, 30000])
  // im echten Scan: zwei 429, dann Antwort → Scan läuft durch
  const m = bip39.generateMnemonic(128)
  const o = { u: chain.addressesUsed, b: chain.balances }
  try {
    let c = 0
    chain.addressesUsed = async (a) => { if (c++ < 2) throw new Error('HTTP 429'); return new Map(a.map((x) => [x, 0])) }
    chain.balances = async (a) => new Map(a.map((x) => [x, 0]))
    const r = await sweep.scanAllTemplates({ mnemonic: m, passphrase: '', network: 'main', gap: 20, rateWaits: [1, 1, 1] })
    assert.equal(r.best, null)
  } finally { chain.addressesUsed = o.u; chain.balances = o.b }
  const de = require('../i18n-errors.js')
  const tr = de.translateError || de.errText || null
  if (typeof tr === 'function') assert.match(String(tr('RATE_LIMITED', 'DE')), /Minute/)
})

test('r22 Vorschlag 7: Gap-Suche – fehlt EINE Adresse in der Server-Antwort → Abbruch (nie „unbenutzt“)', async () => {
  const derive2 = (p) => 'A:' + p
  await assert.rejects(scan.scanChain(derive2, "m/44'/0'/0'", 0, 20, async (a) => new Map(a.slice(1).map((x) => [x, 0])), 100), /unvollständig/)
  await assert.rejects(scan.scanChain(derive2, "m/44'/0'/0'", 0, 20, async () => null, 100), /unvollständig/)
  const hits = await scan.scanChain(derive2, "m/44'/0'/0'", 0, 20, async (a) => new Map(a.map((x) => [x, x === "A:m/44'/0'/0'/0/3" ? 1 : 0])), 100)
  assert.deepEqual(hits.map((h) => h.path), ["m/44'/0'/0'/0/3"])
})

test('r22 Vorschlag 4: Android-Sicherung mit gemerkten Pfaden → Desktop übernimmt knownPaths (Adressen neu aus dem Seed)', () => {
  const imp = require('../wallet-android-import.cjs')
  const src = fs.readFileSync(path.join(__dirname, '..', 'wallet-android-import.cjs'), 'utf8')
  assert.match(src, /knownPaths/)
  const main = fs.readFileSync(path.join(__dirname, '..', 'main.js'), 'utf8')
  assert.match(main, /r\.imported\.forEach[\s\S]{0,200}rememberPaths/)
  assert.equal(typeof imp.readAndroidEntries, 'function')
})

/* ------------------------------------------------------------------------------------------------ */
/* Prio-Prüfung Kallubi 11:01: nach dem Wiederherstellen nimmt „Alles senden“ ALLE Münzen aller Pfade     */
/* ------------------------------------------------------------------------------------------------ */
test('r22 PRIO: wiederhergestellte Wallet – Saldo + „Alles senden“ über Empfang, Wechselgeld, mehrere Konten und Wallet-Arten (alle Münzen, Saldo = Max + Gebühr)', async () => {
  const m = bip39.generateMnemonic(128)
  const PATHS = { "m/44'/0'/0'/0/0": 1500, "m/44'/0'/0'/0/7": 2600, "m/44'/0'/0'/1/3": 3700, "m/44'/236'/0'/0/2": 4800, "m/44'/236'/0'/1/0": 5900, "m/0'/0/1": 6100, 'm/0/4': 7200, "m/44'/0'/2'/0/1": 830, kallubi: 940 }
  const addrOf = (p) => p === 'kallubi' ? derive.deriveKallubi(m, '', 'main').address : derive.deriveBip32(m, '', p, 'main').address
  const FUND = new Map(); const SRC = new Map(); const UTXO = new Map()
  Object.keys(PATHS).forEach((p, i) => {
    const a = addrOf(p); FUND.set(a, PATHS[p])
    const t = new Transaction()
    t.addInput({ sourceTXID: crypto.randomBytes(32).toString('hex'), sourceOutputIndex: i, unlockingScript: LockingScript.fromHex('51'), sequence: 0xffffffff })
    t.addOutput({ satoshis: PATHS[p], lockingScript: new P2PKH().lock(a) })
    const id = t.id('hex'); SRC.set(id, t.toHex()); UTXO.set(a, [{ tx_hash: id, tx_pos: 0, value: PATHS[p], height: 880000 }])
  })
  const total = Object.values(PATHS).reduce((x, y) => x + y, 0)
  const o = { u: chain.addressesUsed, b: chain.balances, r: chain.utxosRaw, t: chain.rawTx }
  try {
    chain.addressesUsed = async (a) => new Map(a.map((x) => [x, FUND.has(x) ? 1 : 0]))
    chain.balances = async (a) => new Map(a.map((x) => [x, FUND.get(x) || 0]))
    chain.utxosRaw = async (a) => (UTXO.get(a) || []).map((u) => Object.assign({}, u))
    chain.rawTx = async (id) => SRC.get(id)
    // 1) Scan wie im Formular, Wiederherstellen mit Vorauswahl + allen Funden
    const res = await sweep.scanAllTemplates({ mnemonic: m, passphrase: '', network: 'main' })
    const found = []; res.templates.forEach((t) => t.hits.forEach((h) => found.push({ path: h.path, address: h.address })))
    assert.equal(found.length, Object.keys(PATHS).length, 'jede Fund-Adresse gefunden')
    assert.equal(res.templates.reduce((a, t) => a + t.total, 0), total)
    const tpl = paths.byId(res.best)
    const rp = paths.receivePath(tpl)
    const r = store.restoreFromMnemonic('PRIO', 'prio-test-passwort-1', m, '', 'main', rp === 'kallubi' ? 'kallubi' : 'bip44', rp === 'kallubi' ? undefined : rp)
    sweep.rememberFound(r.id, { mnemonic: m, passphrase: '', network: 'main' }, found)
    const session = store.unlockWallet(r.id, 'prio-test-passwort-1', 'main')
    // 2) Saldo = alle Münzen
    const f = await sweep.fundsForSession(session, {})
    assert.equal(f.complete, true, f.errors.join(';'))
    assert.equal(f.sats, total)
    const values = []; f.sources.forEach((s) => s.utxos.forEach((u) => values.push(u.value)))
    assert.equal(values.length, Object.keys(PATHS).length)
    // 3) Höchstbetrag: alle Münzen, Max + Gebühr = Saldo
    const mx = core.maxSendable(values, 'auto', 0)
    assert.equal(mx.inputs, values.length)
    assert.equal(mx.sats + mx.fee, total)
    // 4) „Alles senden“ bauen + signieren (NICHT senden): alle Eingänge, kein Wechselgeld, Signaturen geprüft (prepareSend prüft selbst)
    const prep = await core.prepareSend({ priv: session.priv, fromAddr: session.address, network: 'main', recipients: [{ address: '1BoatSLRHtKNngkdXEeobR76b53LETtpyT', satoshis: mx.sats }], feeRate: 'auto', sources: f.sources })
    assert.equal(prep.summary.inputs, values.length)
    assert.equal(prep.summary.change, 0)
    assert.equal(prep.summary.amount + prep.summary.fee, total)
    const tx = Transaction.fromHex(prep.raw)
    assert.equal(tx.inputs.length, values.length)
    assert.equal(tx.outputs.length, 1)
  } finally { chain.addressesUsed = o.u; chain.balances = o.b; chain.utxosRaw = o.r; chain.rawTx = o.t }
})
