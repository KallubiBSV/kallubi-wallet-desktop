'use strict'
/**
 * UI-Fix 2.12.2026 (Version bleibt 1.0.4): Kaufen-Auswahl mit allen gängigen Coins (gegen ChangeNOW geprüft),
 * Adress-Prüfung je Coin/Netz, eine Liste für Desktop/Android/Proxy, „Eigene Gebühr“ für alle.
 */
require('./_helpers')
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')
const SC = require('../swap-coins.js')
const swap = require('../wallet-swap.cjs')

const R = (f) => fs.readFileSync(path.join(__dirname, '..', f), 'utf8')
const VEC = JSON.parse(fs.readFileSync(path.join(__dirname, 'vectors/swap-addr-2026-12-02.json'), 'utf8'))
const CN = JSON.parse(fs.readFileSync(path.join(__dirname, 'vectors/changenow-subset-2026-12-02.json'), 'utf8'))

test('Coin-Liste: 42 Coins, eindeutige IDs, Fingerabdruck, alle gängigen dabei', () => {
  assert.equal(SC.fp, '917f8394f318b2ec')
  assert.equal(SC.coins.length, 42)
  const ids = SC.coins.map((c) => c.id)
  assert.equal(new Set(ids).size, ids.length)
  for (const must of ['btc', 'eth', 'ltc', 'sol', 'doge', 'xrp', 'bnb', 'trx', 'ada', 'usdt-erc20', 'usdt-trc20', 'usdt-bsc', 'usdt-sol', 'usdc-erc20', 'usdc-sol', 'usdc-bsc', 'usdc-matic', 'usdc-base']) assert.ok(ids.includes(must), must)
  assert.ok(!ids.includes('bsv'), 'BSV ist die Gegenseite, nicht in der Auswahl')
  for (const c of SC.coins) {
    assert.ok(['top', 'stable', 'more'].includes(c.group), c.id)
    assert.ok(c.sym && c.name && c.net && Number.isInteger(c.dec) && c.dec > 0 && c.dec <= 18, c.id)
    assert.ok(SC.re[c.re], c.id + ' Format ' + c.re)
  }
})

test('Coin-Liste = ChangeNOW (Stand 2.12.2026): jede Coin ist aktiv, kaufbar, Memo-Pflicht stimmt', () => {
  assert.ok(CN.totalActive > 500)
  for (const c of SC.coins) {
    const r = CN.rows.find((x) => x.ticker === c.ticker && x.network === c.network)
    assert.ok(r && !r.missing, c.id + ' fehlt bei ChangeNOW')
    assert.equal(r.buy, true, c.id + ' nicht kaufbar')
    assert.equal(!!r.isExtraIdSupported, !!c.memo, c.id + ' Memo')
  }
})

test('Adress-Prüfung je Coin/Netz: gültige Beispiele gehen, falsche Netze/Formate nicht (Main-Prozess)', () => {
  for (const c of SC.coins) {
    for (const a of VEC.good[c.re] || []) assert.equal(swap.checkAddress(a, c.id), true, c.id + ' gut ' + a)
    for (const a of VEC.bad[c.re] || []) assert.equal(swap.checkAddress(a, c.id), false, c.id + ' schlecht ' + a)
    assert.ok((VEC.good[c.re] || []).length > 0, 'Vektor für ' + c.re)
  }
  // typische Verwechslungen
  assert.equal(swap.checkAddress('TK8PN5GcCSJRUE6JCRzce43jf4iMWyJybz', 'usdt-erc20'), false)
  assert.equal(swap.checkAddress('0x64758697a8b9cadbecfd0e1f30415263748596a7', 'usdt-trc20'), false)
  assert.equal(swap.checkAddress('1AABN1tt3iBUK42fcALu7uMbkGy3KRC1vy', 'eth'), false)
  assert.equal(swap.checkAddress('', 'btc'), false)
  assert.equal(swap.checkAddress('x'.repeat(200), 'sol'), false)
  assert.equal(swap.checkAddress('bc1qv36cd9agh89dhm8apc0nqs2jvd6gt948ymlsz6', 'nope'), false)
})

test('Parität: dieselbe Coin-Liste in Desktop, Android und Proxy (Daten byte-gleich)', () => {
  const A = process.env.KALLUBI_ANDROID || path.join(__dirname, '..', '..', 'android')
  const ts = path.join(A, 'src/services/swapCoins.ts'); const wk = path.join(A, 'worker/src/coins.js')
  if (!fs.existsSync(ts) || !fs.existsSync(wk)) return // nur prüfbar mit Android-Quelle daneben
  const body = (s) => { const i = s.indexOf('{\n "version"'); return JSON.parse(s.slice(i, s.indexOf('\n};', i) + 2)) }
  const d = body(R('swap-coins.js'))
  assert.deepEqual(body(fs.readFileSync(ts, 'utf8')), d)
  assert.deepEqual(body(fs.readFileSync(wk, 'utf8')), d)
  assert.match(fs.readFileSync(ts, 'utf8'), /917f8394f318b2ec/)
  assert.match(fs.readFileSync(wk, 'utf8'), /917f8394f318b2ec/)
})

test('Main-Prozess: Kauf mit neuer Coin geht, Rückerstattung muss zum Netz passen; Verkauf nur Exolix-Coins', () => {
  const own = '1AABN1tt3iBUK42fcALu7uMbkGy3KRC1vy'
  const ok = swap.buildCreate({ from: 'usdc-sol', to: 'bsv', amount: '25', refundAddress: VEC.good.sol[0] }, own, 'main')
  assert.equal(ok.from, 'usdc-sol'); assert.equal(ok.address, own)
  assert.throws(() => swap.buildCreate({ from: 'usdc-sol', to: 'bsv', amount: '25', refundAddress: VEC.good.evm[0] }, own, 'main'))
  assert.throws(() => swap.buildCreate({ from: 'xrp', to: 'bsv', amount: '25', refundAddress: VEC.good.evm[0] }, own, 'main'))
  assert.equal(swap.COINS.xrp.memo, true); assert.equal(swap.COINS.btc.memo, false)
  // USDC hat 6 Nachkommastellen
  assert.throws(() => swap.buildCreate({ from: 'usdc-erc20', to: 'bsv', amount: '1.1234567', refundAddress: VEC.good.evm[0] }, own, 'main'))
})

test('Oberfläche Kaufen: Suchfeld + Auswahl mit Gruppen, Netz-Zeile, Memo groß mit Kopieren, Hinweis Rückerstattung', () => {
  const html = R('index.html'); const ui = R('ui-r4.js')
  assert.ok(html.indexOf('<script src="swap-coins.js"></script>') > 0 && html.indexOf('<script src="swap-coins.js"></script>') < html.indexOf('<script src="ui-r4.js"></script>'))
  for (const id of ['swCoinSearch', 'swCoin', 'swCoinNoHit', 'swCoinNet', 'swRefundMemo', 'swAExtraV', 'btnSwMemoCopy']) assert.match(html, new RegExp('id="' + id + '"'), id)
  assert.match(ui, /createElement\('optgroup'\)/)
  assert.match(ui, /dir !== 'out' \|\| c\.sell/)
  assert.ok(JSON.parse(R('package.json')).build.files.includes('swap-coins.js'))
  // DE/EN vollständig
  const I18N = { de: {}, en: {} }
  vm.runInNewContext(ui.slice(ui.indexOf('Object.assign(I18N.de'), ui.indexOf('/* ---------- Daten')), { I18N })
  for (const k of ['swSearch', 'swNoHit', 'swGrpTop', 'swGrpStable', 'swGrpMore', 'swNet', 'swMemoT', 'swMemoBody', 'swMemoCopy', 'swRefundMemoHint']) {
    assert.ok(I18N.de[k] && I18N.en[k], k)
  }
})

test('Gebühr: „Eigene Gebühr“ ohne „Erweitert“, sofortige Prüfung 100–5000 sat/kB, Wallet-Deckel 10.000 sats', () => {
  const html = R('index.html')
  assert.match(html, /<button type="button" class="btn fee" data-fee="custom">/)
  assert.doesNotMatch(R('ui-r2.js'), /setFeeChoice\('auto'\)/)
  const r = R('renderer.js')
  assert.match(r, /feeChoice === 'custom' && !\(Number\.isInteger\(r\) && r >= 100 && r <= 5000\)/)
  assert.match(r, /feeCustomBad:'Eigene Gebühr: ganze Zahl von 100 bis 5000/)
  assert.match(r, /feeCustomBad:'Custom fee: whole number from 100 to 5000/)
  const cfg = require('../wallet-config.cjs'); const fee = require('../wallet-fee.cjs')
  assert.equal(cfg.MAX_FEE_SATS, 10000); assert.equal(cfg.MIN_FEE_SATS, 50)
  // N6-Standard: max(50, ceil(bytes × 110 / 1000))
  for (const b of [100, 226, 374, 1000, 5000]) assert.equal(fee.feeForSize(b, 'auto'), Math.max(50, Math.ceil(b * 110 / 1000)))
})
