'use strict'
/**
 * r21 – Wiederherstellungs-Prüfung 29.11.2026 (Seed-Wiederherstellung + verschlüsselte Sicherung).
 * Nur Wegwerf-Seeds zur Laufzeit und der offizielle Vektor „abandon … about“. Kein Netz (fetch wirft), eigenes HOME.
 * Unabhängige Gegenrechnung: BIP39-Seed per node:crypto pbkdf2 (Spezifikation), BIP32 per HMAC + @noble/curves (eigene Mini-Implementierung).
 */
const { home, ABANDON } = require('./_helpers')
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
const guard = require('../wallet-guard.cjs')
const { secp256k1 } = require('@noble/curves/secp256k1.js')
const { ripemd160 } = require('@noble/hashes/legacy.js')

const specSeed = (m, p) => crypto.pbkdf2Sync(Buffer.from(m.normalize('NFKD'), 'utf8'), Buffer.from(('mnemonic' + (p || '')).normalize('NFKD'), 'utf8'), 2048, 64, 'sha512')
const N = BigInt('0xfffffffffffffffffffffffffffffffebaaedce6af48a03bbfd25e8cd0364141')
const B58 = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz'
function b58 (buf) { let x = BigInt('0x' + (buf.toString('hex') || '0')); let s = ''; while (x > 0n) { s = B58[Number(x % 58n)] + s; x /= 58n } for (const b of buf) { if (b === 0) s = '1' + s; else break } return s }
const kbuf = (k) => Buffer.from(k.toString(16).padStart(64, '0'), 'hex')
const pub = (k) => Buffer.from(secp256k1.getPublicKey(kbuf(k), true))
function addr (k, net) { const h = Buffer.from(ripemd160(crypto.createHash('sha256').update(pub(k)).digest())); const p = Buffer.concat([Buffer.from([net === 'test' ? 0x6f : 0]), h]); const c = crypto.createHash('sha256').update(crypto.createHash('sha256').update(p).digest()).digest().subarray(0, 4); return b58(Buffer.concat([p, c])) }
function indep (seed, p, net) {
  if (p === 'kallubi') return addr(BigInt('0x' + crypto.createHash('sha256').update(seed).digest('hex')) % N, net)
  let I = crypto.createHmac('sha512', 'Bitcoin seed').update(seed).digest(); let k = BigInt('0x' + I.subarray(0, 32).toString('hex')); let c = I.subarray(32)
  for (const seg of p.split('/').slice(1)) {
    const h = seg.endsWith("'"); const ib = Buffer.alloc(4); ib.writeUInt32BE((parseInt(seg, 10) + (h ? 0x80000000 : 0)) >>> 0)
    I = crypto.createHmac('sha512', c).update(h ? Buffer.concat([Buffer.alloc(1), kbuf(k), ib]) : Buffer.concat([pub(k), ib])).digest()
    k = (BigInt('0x' + I.subarray(0, 32).toString('hex')) + k) % N; c = I.subarray(32)
  }
  return addr(k, net)
}

test('r21: BIP39-Seed = Spezifikation (Trezor-Vektor, Unicode-/Leerzeichen-Passphrasen, 12–24 Wörter)', () => {
  assert.equal(specSeed(ABANDON, 'TREZOR').toString('hex'), 'c55257c360c07c72029aebc1b53c05ed0362ada38ead3e3e9efa3708e53495531f09a6987599d18264c1e1c92f2cf141630c7a3c4ab7c81b2f001698e7463b04')
  for (const bits of [128, 160, 192, 224, 256]) {
    const m = bip39.generateMnemonic(bits)
    for (const p of ['', 'TREZOR', ' leer ', 'Straße', 'e\u0301', '\u00e9', '🔑']) assert.equal(bip39.mnemonicToSeedSync(m, p).toString('hex'), specSeed(m, p).toString('hex'))
  }
})

test('r21: Adressen = unabhängige BIP32-Rechnung für ALLE Pfad-Vorlagen (Empfang/Wechselgeld/…, Index 0–4, Main+Test, mit Passphrase)', () => {
  const plan = []
  paths.TEMPLATES.forEach((t) => { if (t.kind === 'single') plan.push(t.path); else t.chains.forEach((c) => { for (let i = 0; i < 5; i++) plan.push(t.base + '/' + c + '/' + i) }) })
  assert.equal(indep(specSeed(ABANDON, ''), "m/44'/0'/0'/0/0", 'main'), '1LqBGSKuX5yYUonjxT5qGfpUsXKYYWeabA')
  for (const [m, pp] of [[ABANDON, ''], [bip39.generateMnemonic(256), 'Ü 13. Wort']]) {
    const seed = specSeed(m, pp)
    for (const net of ['main', 'test']) {
      const fast = sweep.fastAddressDeriver(m, pp, net)
      for (const p of plan) {
        const want = indep(seed, p, net)
        const got = p === 'kallubi' ? derive.deriveKallubi(m, pp, net).address : derive.deriveBip32(m, pp, p, net).address
        assert.equal(got, want, p + ' ' + net)
        assert.equal(fast(p), want, 'scan ' + p + ' ' + net)
      }
    }
  }
})

test('r21: Zwischenablage – auch nummerierte / mit Kommas getrennte Seed-Listen gelten als Geheimnis (werden nach dem Import geleert, nie kopiert)', () => {
  const w = bip39.generateMnemonic(128).split(' ')
  assert.equal(guard.isSecretLike(w.map((x, i) => (i + 1) + '. ' + x).join('\n')), true)
  assert.equal(guard.isSecretLike(w.map((x, i) => (i + 1) + ') ' + x).join(' ')), true)
  assert.equal(guard.isSecretLike(w.join(', ')), true)
  assert.equal(guard.isSecretLike(w.join(' ')), true)
  assert.equal(guard.isSecretLike('1LqBGSKuX5yYUonjxT5qGfpUsXKYYWeabA'), false)
  assert.equal(guard.isSecretLike('Bitte 1. Miete, 2. Strom, 3. Wasser zahlen'), false)
  assert.equal(guard.isSecretLike('e'.repeat(64).replace(/^e/, 'a')), true)
})

test('r21: HD-Suche – unvollständige Server-Antwort ist ein FEHLER (nie „unbenutzt“); Gap 200 findet …/0/150 und …/1/199, nicht …/0/360', async () => {
  const m = bip39.generateMnemonic(128)
  const addrOf = sweep.fastAddressDeriver(m, '', 'main')
  const group = [addrOf("m/44'/0'/0'/0/0"), addrOf("m/44'/0'/0'/0/1")]
  // echter Antwort-Leser des Datendienstes: fehlt eine angefragte Adresse → Fehler
  assert.throws(() => chain.parseHistoryAllResponse([{ address: group[0], confirmed: { result: [] }, unconfirmed: { result: [] } }], group), /Verlauf unbekannt/)
  assert.throws(() => chain.parseHistoryAllResponse([{ address: group[0], error: 'rate limit' }, { address: group[1] }], group))
  const o1 = chain.addressesUsed, o2 = chain.balances
  try {
    chain.addressesUsed = async () => { throw new Error('HTTP 429') }
    await assert.rejects(sweep.scanAllTemplates({ mnemonic: m, passphrase: '', network: 'main', gap: 20, rateWaits: [1, 1] }), /RATE_LIMITED/) // r22: erst warten + neu versuchen, dann klare Meldung
    const used = new Set([addrOf("m/44'/0'/0'/0/150"), addrOf("m/44'/0'/0'/1/199"), addrOf("m/44'/0'/0'/0/360")])
    chain.addressesUsed = async (a) => new Map(a.map((x) => [x, used.has(x) ? 1 : 0]))
    chain.balances = async (a) => new Map(a.map((x) => [x, used.has(x) ? 1000 : 0]))
    const r = await sweep.scanAllTemplates({ mnemonic: m, passphrase: '', network: 'main' })
    const hits = r.templates.find((t) => t.id === 'bip44').hits.map((h) => h.path)
    assert.deepEqual(hits.sort(), ["m/44'/0'/0'/0/150", "m/44'/0'/0'/1/199"])
  } finally { chain.addressesUsed = o1; chain.balances = o2 }
})

test('r21: Sicherung – kaputte Datei heißt „keine gültige Sicherung“ (nicht „falsches Passwort“); Manipulation, Abschneiden, falsches Passwort abgelehnt; nichts geschrieben', () => {
  const PW = 'r21-test-passwort-123'
  const m = bip39.generateMnemonic(128)
  const w = store.saveNewWallet('R21', PW, m, ' pp ', 'main', 'bip44', "m/44'/0'/0'/0/0")
  const dir = path.join(home, '.kallubi-bsv-wallet', 'wallets', 'main')
  const file = path.join(dir, w.id + '.enc.json')
  assert.equal(fs.statSync(file).mode & 0o777, 0o600)
  const enc = JSON.parse(fs.readFileSync(file, 'utf8'))
  store.deleteWallet(w.id, PW, 'main') // damit der Import nicht als Duplikat endet
  const before = fs.readdirSync(dir).sort().join(',')
  assert.throws(() => store.importEncryptedPayload({ ...enc, v: 3, kdf: { name: 'scrypt', N: 1 << 20, r: 8, p: 1 } }, PW, 'x', 'main', {}), /^Error: IMPORT_FORMAT$/)
  assert.throws(() => store.importEncryptedPayload({ ...enc, v: 9 }, PW, 'x', 'main', {}), /^Error: IMPORT_FORMAT$/)
  assert.throws(() => store.importEncryptedPayload({ ...enc, tag: enc.tag.slice(2) }, PW, 'x', 'main', {}), /^Error: IMPORT_FORMAT$/)
  assert.throws(() => store.importEncryptedPayload(enc, 'falsch-falsch-123', 'x', 'main', {}), /Wrong password/)
  const flip = (s, i) => s.slice(0, i) + (parseInt(s[i], 16) ^ 1).toString(16) + s.slice(i + 1)
  for (const f of ['salt', 'iv', 'tag', 'data']) for (const i of [0, enc[f].length - 1]) assert.throws(() => store.importEncryptedPayload({ ...enc, [f]: flip(enc[f], i) }, PW, 'x', 'main', {}), /Wrong password/)
  const text = JSON.stringify(enc)
  for (const frac of [0.2, 0.5, 0.9, 0.99]) assert.throws(() => { const d = JSON.parse(text.slice(0, Math.floor(text.length * frac))); store.importEncryptedPayload(d, PW, 'x', 'main', {}) })
  assert.equal(fs.readdirSync(dir).sort().join(','), before, 'abgelehnte Importe schreiben nichts')
  const ok = store.importEncryptedPayload(enc, PW, 'R21 zurück', 'main', {})
  assert.equal(ok.address, w.address)
  const s = store.unlockWallet(ok.id, PW, 'main')
  assert.equal(s.passphrase, ' pp ', 'Passphrase bleibt exakt (auch Leerzeichen)')
  assert.equal(fs.statSync(path.join(dir, ok.id + '.enc.json')).mode & 0o777, 0o600)
  assert.throws(() => store.importEncryptedPayload(enc, PW, 'nochmal', 'main', {}), /WALLET_EXISTS/)
})
