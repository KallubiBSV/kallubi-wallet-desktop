'use strict'
/**
 * r23 (Freigabe Kallubi 29.11. 12:48): ElectrumSV-„Standard“-Seeds (Version 01), Bitcoin.com-Zuordnung, Centbee-Tiefensuche 3500.
 * Prüfvektoren: NUR die öffentlichen Electrum-Testvektoren (spesmilo/electrum 4.0.3, tests/test_wallet_vertical.py
 * test_electrum_seed_standard und tests/test_mnemonic.py SEED_TEST_CASES english / english_with_passphrase) und Wegwerf-Seeds.
 * Kein Netz (Kettendaten gefälscht), eigenes HOME. Nichts wird gesendet.
 */
const { home } = require('./_helpers')
const { test } = require('node:test')
const assert = require('node:assert/strict')
const crypto = require('crypto')
const bip39 = require('bip39')
const { HDKey } = require('@scure/bip32')
const derive = require('../wallet-derive.cjs')
const seedcheck = require('../wallet-seedcheck.cjs')
const paths = require('../wallet-paths.cjs')
const sweep = require('../wallet-sweep.cjs')
const chain = require('../wallet-chain.cjs')
const store = require('../wallet-store.cjs')
const cfg = require('../wallet-config.cjs')

const EL_STD = 'cycle rocket west magnet parrot shuffle foot correct salt library feed song'
const EL_SW = 'wild father tree among universe such mobile favorite target dynamic credit identify'
const V = {
  xprv: 'xprv9s21ZrQH143K32jECVM729vWgGq4mUDJCk1ozqAStTphzQtCTuoFmFafNoG1g55iCnBTXUzz3zWnDb5CVLGiFvmaZjuazHDL8a81cPQ8KL6',
  xpub: 'xpub661MyMwAqRbcFWohJWt7PHsFEJfZAvw9ZxwQoDa4SoMgsDDM1T7WK3u9E4edkC4ugRnZ8E4xDZRpk8Rnts3Nbt97dPwT52CwBdDWroaZf8U',
  recv0: '1NNkttn1YvVGdqBW4PR6zvc3Zx3H5owKRf',
  change0: '1KSezYMhAJMWqFbVFB2JshYg69UpmEXR4D',
  swSeed: 'aac2a6302e48577ab4b46f23dbae0774e2e62c796f797d0a1b5faeb528301e3064342dafb79069e7c4c6b8c38ae11d7a973bec0d4f70626f8cc5184a8d0b0756',
  swSeedPp: '4aa29f2aeb0127efb55138ab9e7be83b36750358751906f86c662b21a1ea1370f949e6d1a12fa56d3d93cadda93038c76ac8118597364e46f5156fde6183c82f',
  pp: 'Did you ever hear the tragedy of Darth Plagueis the Wise?'
}

test('r23 Electrum: offizielle Testvektoren (Seed-Version, Master-xprv/xpub, erste Empfangs- und Wechselgeld-Adresse, Extra-Wort)', () => {
  assert.equal(derive.electrumVersion(EL_STD), 'standard')
  assert.equal(derive.electrumVersion(EL_SW), 'segwit')
  const root = HDKey.fromMasterSeed(derive.electrumSeed(EL_STD, ''))
  assert.equal(root.privateExtendedKey, V.xprv)
  assert.equal(root.publicExtendedKey, V.xpub)
  assert.equal(derive.deriveBip32(derive.ELECTRUM_PREFIX + EL_STD, '', 'm/0/0', 'main').address, V.recv0)
  assert.equal(derive.deriveBip32(derive.ELECTRUM_PREFIX + EL_STD, '', 'm/1/0', 'main').address, V.change0)
  assert.equal(derive.electrumSeed(EL_SW, '').toString('hex'), V.swSeed)
  assert.equal(derive.electrumSeed(EL_SW, V.pp).toString('hex'), V.swSeedPp)
  // unabhängige Gegenrechnung der Seed-Formel (node:crypto direkt, Salz „electrum“)
  assert.equal(crypto.pbkdf2Sync(EL_SW, 'electrum' + V.pp.toLowerCase(), 2048, 64, 'sha512').toString('hex'), V.swSeedPp)
  // Normalisierung wie Electrum: Groß/klein, Akzente, mehrfache Leerzeichen
  assert.equal(derive.electrumSeed('  Cycle  ROCKET west magnét parrot shuffle foot correct salt library feed song ', '').toString('hex'), derive.electrumSeed(EL_STD, '').toString('hex'))
  // BIP39-Rechnung desselben Texts ergibt eine ANDERE Adresse (Verwechslung ausgeschlossen)
  assert.notEqual(derive.deriveBip32(EL_STD, '', 'm/0/0', 'main').address, V.recv0)
})

test('r23 Electrum: Seed-Prüfung – Standard wiederherstellbar, SegWit/2FA erklärt, neue Wallets/Speichern nur BIP39', () => {
  const r = seedcheck.checkSeed(EL_STD)
  assert.equal(r.ok, true); assert.equal(r.seedType, 'electrum'); assert.equal(r.code, 'ok')
  const sw = seedcheck.checkSeed(EL_SW)
  assert.equal(sw.ok, false); assert.equal(sw.code, 'electrum')
  const abc = Array(11).fill('abandon').concat(['about']).join(' ')
  assert.equal(seedcheck.checkSeed(abc).seedType, 'bip39')
  assert.throws(() => seedcheck.assertSeed(EL_STD), /SEED_ELECTRUM_NOT_HERE/)
  assert.equal(seedcheck.assertSeed(EL_STD, { allowElectrum: true }), EL_STD)
  assert.throws(() => seedcheck.assertSeed(EL_SW, { allowElectrum: true }), /SEED_ELECTRUM/)
  assert.equal(derive.isValidSecret(derive.ELECTRUM_PREFIX + EL_STD), true)
  assert.equal(derive.isValidSecret(derive.ELECTRUM_PREFIX + EL_SW), false)
  assert.equal(derive.isValidSecret(derive.ELECTRUM_PREFIX + abc), false)
  assert.equal(derive.isValidSecret(abc), true)
  // Zufalls-Seeds: nie fälschlich „electrum“, wenn BIP39 gültig ist und die HMAC-Regel nicht passt
  for (let i = 0; i < 300; i++) {
    const m = bip39.generateMnemonic(128)
    const c = seedcheck.checkSeed(m)
    assert.equal(c.ok, true)
    assert.equal(c.seedType === 'both', derive.electrumVersion(m) === 'standard')
  }
})

function mockChain (fund) {
  const o = { u: chain.addressesUsed, b: chain.balances, r: chain.utxosRaw }
  chain.addressesUsed = async (a) => new Map(a.map((x) => [x, fund.has(x) ? 1 : 0]))
  chain.balances = async (a) => new Map(a.map((x) => [x, fund.get(x) || 0]))
  return () => { chain.addressesUsed = o.u; chain.balances = o.b; chain.utxosRaw = o.r }
}

test('r23 Electrum: Suche findet ElectrumSV-Wallet (m/0/i + m/1/i), nur Electrum-Vorlage; BIP39-Seeds suchen die Vorlage nicht', async () => {
  const S = derive.ELECTRUM_PREFIX + EL_STD
  const fund = new Map([[V.recv0, 1200], [derive.deriveBip32(S, '', 'm/0/57', 'main').address, 300], [derive.deriveBip32(S, '', 'm/1/3', 'main').address, 450]])
  const undo = mockChain(fund)
  try {
    const r = await sweep.scanAllTemplates({ mnemonic: EL_STD, passphrase: '', network: 'main', gap: 200 })
    assert.equal(r.seedType, 'electrum')
    assert.deepEqual(r.templates.map((t) => t.id), ['electrumStd'])
    assert.equal(r.best, 'electrumStd')
    assert.deepEqual(r.templates[0].hits.map((h) => h.path).sort(), ['m/0/0', 'm/0/57', 'm/1/3'])
    assert.equal(r.templates[0].total, 1950)
    const m = bip39.generateMnemonic(128)
    const rb = await sweep.scanAllTemplates({ mnemonic: m, passphrase: '', network: 'main', gap: 20 })
    assert.ok(!rb.templates.some((t) => t.id === 'electrumStd'))
    assert.equal(rb.seedType, 'bip39')
  } finally { undo() }
})

test('r23 Electrum: Wiederherstellen → Wallet mit Electrum-Rechnung, Saldo über alle Funde, Wechselgeld m/1/i, Seed-Anzeige ohne Präfix', async () => {
  const S = derive.ELECTRUM_PREFIX + EL_STD
  const r = store.restoreFromMnemonic('ESV', 'r23-test-passwort-1', S, '', 'main', 'bip44', paths.receivePath(paths.byId('electrumStd')))
  assert.equal(r.address, V.recv0)
  const rows = ['m/0/57', 'm/1/3'].map((p) => ({ path: p, address: derive.deriveBip32(S, '', p, 'main').address }))
  sweep.rememberFound(r.id, { mnemonic: S, passphrase: '', network: 'main' }, rows)
  const s = store.unlockWallet(r.id, 'r23-test-passwort-1', 'main')
  assert.equal(s.address, V.recv0)
  assert.equal(store.revealMnemonic(r.id, 'r23-test-passwort-1', 'main'), EL_STD)
  const fund = new Map([[V.recv0, 1200], [rows[0].address, 300], [rows[1].address, 450]])
  const undo = mockChain(fund)
  chain.utxosRaw = async (a) => fund.has(a) ? [{ tx_hash: crypto.createHash('sha256').update(a).digest('hex'), tx_pos: 0, value: fund.get(a), height: 1 }] : []
  try {
    const f = await sweep.fundsForSession(s, {})
    assert.equal(f.complete, true, f.errors.join(';'))
    assert.equal(f.sats, 1950)
  } finally { undo() }
  // dieselben Wörter OHNE Präfix (BIP39-Rechnung) sind ein ungültiges Geheimnis
  assert.throws(() => store.restoreFromMnemonic('X', 'r23-test-passwort-1', EL_STD, '', 'main', 'bip44', 'm/0/0'), /Invalid mnemonic/)
})

test('r23 Bitcoin.com Wallet steht bei BIP44 (m/44\'/0\'/0\'), nicht mehr bei BCH 145', () => {
  assert.match(paths.byId('bip44').wallets, /Bitcoin\.com/)
  assert.match(paths.byId('bip44').walletsEn, /Bitcoin\.com/)
  assert.doesNotMatch(paths.byId('bch145').wallets, /Bitcoin\.com/)
  assert.doesNotMatch(paths.byId('bch145').walletsEn, /Bitcoin\.com/)
})

test('r23 Centbee-Tiefensuche: Lücke 3500 (wie offizielles Tool), nur Vorlage Centbee; normale Suche findet Index 2500 nicht', async () => {
  assert.equal(cfg.CENTBEE_DEEP_GAP, 3500)
  const m = bip39.generateMnemonic(128)
  const far = derive.deriveBip32(m, '1234', "m/44'/0/0/2500", 'main').address
  const ch = derive.deriveBip32(m, '1234', "m/44'/0/1/3100", 'main').address
  const undo = mockChain(new Map([[far, 777], [ch, 222]]))
  try {
    const normal = await sweep.scanAllTemplates({ mnemonic: m, passphrase: '1234', network: 'main', gap: 1000 })
    assert.equal(normal.templates.find((t) => t.id === 'centbee').hits.length, 0)
    const deep = await sweep.scanAllTemplates({ mnemonic: m, passphrase: '1234', network: 'main', centbeeDeep: true })
    assert.equal(deep.centbeeDeep, true)
    assert.equal(deep.gap, 3500)
    assert.deepEqual(deep.templates.map((t) => t.id), ['centbee'])
    assert.deepEqual(deep.templates[0].hits.map((h) => h.path).sort(), ["m/44'/0/0/2500", "m/44'/0/1/3100"])
    assert.equal(deep.best, 'centbee')
  } finally { undo() }
})
