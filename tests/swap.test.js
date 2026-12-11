'use strict'
// r4: Swap-Logik (wallet-swap.cjs) – ohne Netzwerk (fetch wird ersetzt), ohne Wallet-Dateien.
const test = require('node:test')
const assert = require('node:assert')
const s = require('../wallet-swap.cjs')

const OWN = '1BoatSLRHtKNngkdXEeobR76b53LETtpyT' // öffentliche Beispieladresse
const BTC = 'bc1qar0srrr7xfkvy5l643lydnw9re59gtzzwf5mdq'
const ETH = '0x57f31ad4b64095347F87eDB1675566DAfF5EC886'
const PAYIN = '1LqBGSKuX5yYUonjxT5qGfpUsXKYYWeabA'

test('Basis-URL: gepackte App immer fester Proxy; Override nur ungepackt, nur dieser Proxy-Host oder localhost', () => {
  const D = 'https://swap.kallubi-bsv-explorer.de/v1'
  assert.strictEqual(s.DEFAULT_BASE, D)
  assert.strictEqual(s.resolveBase('', false), D)
  assert.strictEqual(s.resolveBase('https://evil.example', false), D)
  assert.strictEqual(s.resolveBase('https://kallubi-bsv-explorer.de/api/swap', false), D) // alter, toter Pfad ist kein Override mehr
  assert.strictEqual(s.resolveBase('https://swap.kallubi-bsv-explorer.de.evil.example', false), D)
  assert.strictEqual(s.resolveBase('https://other.kallubi-bsv-explorer.de', false), D)
  assert.strictEqual(s.resolveBase('https://user:pw@swap.kallubi-bsv-explorer.de', false), D)
  assert.strictEqual(s.resolveBase('https://swap.kallubi-bsv-explorer.de/x', false), D)
  assert.strictEqual(s.resolveBase(['http:', '', 'localhost:8788'].join('/'), false), ['http:', '', 'localhost:8788/v1'].join('/'))
  assert.strictEqual(s.resolveBase(['http:', '', 'localhost:8788'].join('/'), true), D) // gepackte App: nie lokal
  assert.strictEqual(s.resolveBase('https://swap.kallubi-bsv-explorer.de', true), D)
  assert.strictEqual(s.resolveBase('file:///etc/passwd', false), D)
})

test('Verkauf: Build-Schalter AUS – selbst wenn der Proxy ihn freigibt', () => {
  assert.strictEqual(s.SELL_FLAG, false)
  assert.strictEqual(s.sellAllowed({ sell: { enabled: true } }), false)
  assert.strictEqual(s.sellAllowed({ sell: { enabled: false } }), false)
  assert.strictEqual(s.sellAllowed(null), false)
  assert.strictEqual(s.providerFor('bsv'), 'exolix')
  assert.strictEqual(s.providerFor('btc'), 'changenow')
})

test('Beträge: exakte sats, Nachkommastellen je Coin', () => {
  assert.strictEqual(s.bsvToSats('0.5'), 50000000)
  assert.strictEqual(s.bsvToSats('0.00000001'), 1)
  assert.strictEqual(s.bsvToSats(0.1 + 0.2), 30000000) // Float-Rauschen wird auf 8 Stellen gerundet
  assert.strictEqual(s.bsvToSats('12.34567891'), 1234567891)
  assert.throws(() => s.bsvToSats('0.123456789'))
  assert.throws(() => s.bsvToSats('0'))
  assert.throws(() => s.bsvToSats('-1'))
  assert.throws(() => s.bsvToSats('1e5'))
  assert.strictEqual(s.satsToBsvStr(1230000), '0.0123')
  assert.strictEqual(s.checkAmount('1,5', 'bsv'), '1.5')
  assert.throws(() => s.checkAmount('1.1234567', 'usdt-trc20'), /max\. 6/)
  assert.throws(() => s.checkAmount('abc', 'bsv'))
  assert.throws(() => s.checkAmount('1', 'xmr'))
})

test('Adressen je Coin', () => {
  assert.ok(s.checkAddress(BTC, 'btc'))
  assert.ok(s.checkAddress(ETH, 'eth'))
  assert.ok(!s.checkAddress(ETH, 'btc'))
  assert.ok(!s.checkAddress('3J98t1WpEZ73CNmQviecrnyiWrnqRhWNLy', 'bsv')) // BSV-Auszahlung nur 1…
  assert.ok(!s.checkAddress(OWN, 'nope'))
})

test('BSV → X: Rückerstattung fest an eigene Adresse, eigene Adresse als Ziel verboten', () => {
  const b = s.buildCreate({ from: 'bsv', to: 'btc', amount: '0.5', address: BTC, refundAddress: 'bc1qattacker' }, OWN, 'main')
  assert.deepStrictEqual(b, { from: 'bsv', to: 'btc', amount: '0.5', address: BTC, refundAddress: OWN })
  assert.throws(() => s.buildCreate({ from: 'bsv', to: 'btc', amount: '0.5', address: OWN }, OWN, 'main'), /eigene BSV-Adresse/)
  assert.throws(() => s.buildCreate({ from: 'bsv', to: 'eth', amount: '0.5', address: BTC }, OWN, 'main'), /passt nicht/)
})

test('X → BSV: Auszahlung IMMER an eigene Adresse (Renderer-Wert wird ignoriert)', () => {
  const b = s.buildCreate({ from: 'eth', to: 'bsv', amount: '0.1', address: '1AttackerAddressxxxxxxxxxxxxxxxxx', refundAddress: ETH }, OWN, 'main')
  assert.strictEqual(b.address, OWN)
  assert.strictEqual(b.refundAddress, ETH)
  assert.throws(() => s.buildCreate({ from: 'eth', to: 'bsv', amount: '0.1', refundAddress: BTC }, OWN, 'main'), /Rückerstattungsadresse/)
})

test('Nur Mainnet, nur Paare mit BSV', () => {
  assert.throws(() => s.buildCreate({ from: 'bsv', to: 'btc', amount: '1', address: BTC }, OWN, 'test'), /Mainnet/)
  assert.throws(() => s.buildCreate({ from: 'btc', to: 'eth', amount: '1', address: ETH }, OWN, 'main'), /Tauschpaar/)
  assert.throws(() => s.buildCreate({ from: 'bsv', to: 'bsv', amount: '1', address: OWN }, OWN, 'main'), /Tauschpaar/)
  assert.throws(() => s.buildCreate({ from: '__proto__', to: 'bsv', amount: '1' }, OWN, 'main'), /Tauschpaar/)
})

test('Antwort von create wird gegen die Anfrage geprüft', () => {
  const req = { from: 'bsv', to: 'btc', amount: '0.5', address: BTC, refundAddress: OWN }
  assert.ok(s.checkCreated({ id: '3a2360771439a3', payinAddress: PAYIN, payoutAddress: BTC }, req))
  assert.throws(() => s.checkCreated({ id: '3a2360771439a3', payinAddress: PAYIN, payoutAddress: 'bc1qother' }, req), /Auszahlungsadresse/)
  assert.throws(() => s.checkCreated({ id: 'x', payinAddress: PAYIN, payoutAddress: BTC }, req), /ungültige Antwort/)
  assert.throws(() => s.checkCreated({ id: '3a2360771439a3', payinAddress: ETH, payoutAddress: BTC }, req), /keine BSV-Adresse/)
})

test('Kauf: Antwort von create (Einzahlungsadresse im Format der Quell-Coin, Rückerstattung, Felder)', () => {
  const req = { from: 'btc', to: 'bsv', amount: '0.001', address: OWN, refundAddress: BTC }
  const good = { id: '3a2360771439a3', from: 'btc', to: 'bsv', payinAddress: BTC, payoutAddress: OWN, refundAddress: BTC }
  assert.ok(s.checkCreated(good, req))
  assert.throws(() => s.checkCreated(Object.assign({}, good, { payinAddress: ETH }), req), /passt nicht zur Coin/)
  assert.throws(() => s.checkCreated(Object.assign({}, good, { payoutAddress: '1AttackerAddressxxxxxxxxxxxxxxxxx' }), req), /Auszahlungsadresse/)
  assert.throws(() => s.checkCreated(Object.assign({}, good, { refundAddress: 'bc1qattacker0000000000000000000000000000' }), req), /Rückerstattung/)
  assert.throws(() => s.checkCreated(Object.assign({}, good, { to: 'btc' }), req), /ungültige Antwort/)
  assert.throws(() => s.checkCreated(Object.assign({}, good, { payinExtraId: 'x'.repeat(65) }), req), /ungültige Antwort/)
  assert.throws(() => s.checkCreated(Object.assign({}, good, { payinExtraId: '<b>' }), req), /ungültige Antwort/)
  assert.ok(s.checkCreated(Object.assign({}, good, { refundAddress: '' }), req)) // Anbieter nennt keine Rückerstattung
  const eReq = { from: 'eth', to: 'bsv', amount: '0.1', address: OWN, refundAddress: ETH }
  assert.ok(s.checkCreated({ id: '3a2360771439a3', payinAddress: ETH, payoutAddress: OWN, refundAddress: ETH.toLowerCase() }, eReq)) // 0x: Schreibweise egal
  assert.ok(s.checkCreated({ id: 'ABCDEFGH12', payinAddress: ETH, payoutAddress: OWN }, eReq)) // 8–32 Zeichen wie Android
  assert.throws(() => s.checkCreated({ id: 'AB', payinAddress: ETH, payoutAddress: OWN }, eReq), /ungültige Antwort/)
})

test('Schätzung: Anlegen nur mit passender, frischer, aktiver Schätzung über dem Mindestbetrag', () => {
  const body = { from: 'btc', to: 'bsv', amount: '0.001', address: OWN, refundAddress: '' }
  const good = s.rememberEstimate('btc', 'bsv', '0.001', { ok: true, from: 'btc', to: 'bsv', active: true, belowMin: false, toAmount: 4.6, minAmount: 0.0005 }, 1000)
  assert.ok(s.checkEstimateFor(good, body, 2000))
  assert.ok(s.checkEstimateFor(good, Object.assign({}, body, { amount: '0.0010' }), 2000)) // gleiche Zahl, andere Schreibweise
  assert.throws(() => s.checkEstimateFor(null, body, 2000), /Schätzung laden/)
  assert.throws(() => s.checkEstimateFor(good, Object.assign({}, body, { amount: '0.002' }), 2000), /Schätzung laden/)
  assert.throws(() => s.checkEstimateFor(good, Object.assign({}, body, { from: 'eth' }), 2000), /Schätzung laden/)
  assert.throws(() => s.checkEstimateFor(good, body, 1000 + 11 * 60 * 1000), /veraltet/)
  const below = s.rememberEstimate('btc', 'bsv', '0.00001', { ok: true, from: 'btc', to: 'bsv', active: true, belowMin: true, toAmount: null, minAmount: 0.0005 }, 1000)
  assert.throws(() => s.checkEstimateFor(below, Object.assign({}, body, { amount: '0.00001' }), 2000), /Mindestbetrag/)
  const inactive = s.rememberEstimate('btc', 'bsv', '0.001', { ok: true, from: 'btc', to: 'bsv', active: false, minAmount: null }, 1000)
  assert.throws(() => s.checkEstimateFor(inactive, body, 2000), /pair_inactive/)
  const noGet = s.rememberEstimate('btc', 'bsv', '0.001', { ok: true, active: true, belowMin: false, toAmount: null }, 1000)
  assert.throws(() => s.checkEstimateFor(noGet, body, 2000), /Schätzung laden/)
  assert.strictEqual(s.rememberEstimate('btc', 'bsv', '1', { ok: true, from: 'eth', to: 'bsv', toAmount: 1 }), null) // Antwort gehört zu anderem Paar
  assert.strictEqual(s.rememberEstimate('btc', 'bsv', '1', null), null)
})

test('Einzahlung (BSV → X): Adresse + Betrag aus ChangeNOW-Status, gesperrt gegen Änderungen', () => {
  const st = { id: '3a2360771439a3', status: 'waiting', fromCurrency: 'bsv', payinAddress: PAYIN, refundAddress: OWN, expectedAmountFrom: 0.5 }
  assert.deepStrictEqual(s.depositFromStatus(st, OWN, { payinAddress: PAYIN, sats: 50000000 }), { address: PAYIN, satoshis: 50000000 })
  assert.deepStrictEqual(s.depositFromStatus(st, OWN, null), { address: PAYIN, satoshis: 50000000 }) // nach Neustart
  assert.throws(() => s.depositFromStatus(Object.assign({}, st, { demo: true }), OWN, null), /DEMO/)
  assert.throws(() => s.depositFromStatus(Object.assign({}, st, { status: 'finished' }), OWN, null), /wartet nicht mehr/)
  assert.throws(() => s.depositFromStatus(Object.assign({}, st, { refundAddress: '1Other' }), OWN, null), /nicht zu dieser Wallet/)
  assert.throws(() => s.depositFromStatus(st, OWN, { payinAddress: OWN, sats: 50000000 }), /Einzahlungsadresse hat sich geändert/)
  assert.throws(() => s.depositFromStatus(st, OWN, { payinAddress: PAYIN, sats: 1 }), /Einzahlungsbetrag hat sich geändert/)
  assert.throws(() => s.depositFromStatus(Object.assign({}, st, { fromCurrency: 'eth' }), OWN, null), /Kein BSV-Swap/)
  assert.throws(() => s.depositFromStatus(Object.assign({}, st, { payinAddress: s.DEMO_PAYIN_BSV }), OWN, null), /DEMO/)
  assert.throws(() => s.depositFromStatus(Object.assign({}, st, { payinAddress: OWN }), OWN, null), /eigene Adresse/)
})

test('Client: nur Proxy-URL (/v1), Kopfzeile gesetzt, Fehlercodes durchgereicht, kein Redirect, Anbieter-Parameter', async () => {
  const calls = []
  const fake = async (url, init) => {
    calls.push({ url, init })
    if (url.indexOf('/exchange/status') > 0 && calls.filter(x => /exchange\/status/.test(x.url)).length === 1) return { ok: false, status: 503, json: async () => ({ ok: false, error: 'swap_not_configured' }) }
    if (url.indexOf('/capabilities') > 0) return { ok: true, status: 200, json: async () => ({ ok: true, buy: { configured: true }, sell: { enabled: true } }) }
    if (url.indexOf('/currencies') > 0) return { ok: true, status: 200, json: async () => ({ ok: true, coins: [
      { id: 'btc', listed: true, buy: true }, { id: 'bsv', listed: true, buy: true }, { id: 'xmr', listed: true, buy: true }, { id: 'eth', listed: false, buy: true }, { id: 'ltc', listed: true, buy: false }, { id: '__proto__', listed: true, buy: true }] }) }
    return { ok: true, status: 200, json: async () => ({ ok: true }) }
  }
  const c = s.createClient(s.DEFAULT_BASE, fake)
  const cfg = await c.config()
  assert.strictEqual(cfg.configured, true)
  assert.strictEqual(cfg.sellEnabled, false) // Proxy meldet "enabled", die Wallet bleibt trotzdem aus
  assert.deepStrictEqual(cfg.coins.map(x => x.id), ['btc']) // nur gelistete, kaufbare, bekannte Coins (kein bsv, kein xmr)
  await assert.rejects(c.status('3a2360771439a3'), /swap_not_configured/)
  await assert.rejects(c.status('../../etc'), /Ungültige Swap-ID/)
  await c.quote('btc', 'bsv', '0.001')
  await c.create({ from: 'btc', to: 'bsv', amount: '0.001', address: OWN, refundAddress: '' })
  await c.status('3a2360771439a3', 'exolix')
  await c.status('3a2360771439a3', 'evil')
  assert.ok(calls.every(x => x.url.startsWith('https://swap.kallubi-bsv-explorer.de/v1/')))
  assert.ok(calls.some(x => /\/v1\/estimate\?from=btc&to=bsv&amount=0\.001$/.test(x.url)))
  assert.ok(calls.some(x => /\/v1\/exchange$/.test(x.url) && x.init.method === 'POST'))
  assert.ok(calls.some(x => /provider=exolix/.test(x.url)))
  assert.ok(calls.some(x => /provider=changenow/.test(x.url)))
  assert.ok(!calls.some(x => /provider=evil/.test(x.url)))
  assert.ok(calls.every(x => x.init.headers['X-Kallubi-Client'] === 'wallet' && x.init.redirect === 'error'))
  assert.ok(calls.every(x => !/changenow/i.test(JSON.stringify(x.init.headers)))) // kein Schlüssel / keine Anbieter-Kopfzeile
  assert.strictEqual(s.isFinal('finished'), true)
  assert.strictEqual(s.isFinal('waiting'), false)
})

test('Client: Fehlertexte werden bereinigt, zu große Antworten abgelehnt', async () => {
  const bad = async () => ({ ok: false, status: 400, json: async () => ({ ok: false, error: 'upstream_rejected', message: '<img src=x>\u0000bad' + 'x'.repeat(500) }) })
  const c = s.createClient(s.DEFAULT_BASE, bad)
  await assert.rejects(c.quote('btc', 'bsv', '1'), (e) => !/[<>\u0000]/.test(e.message) && e.message.length < 300 && /upstream_rejected/.test(e.message))
  const big = async () => ({ ok: true, status: 200, headers: { get: () => String(5 * 1024 * 1024) }, text: async () => '{}' })
  await assert.rejects(s.createClient(s.DEFAULT_BASE, big).quote('btc', 'bsv', '1'), /zu groß/)
  const down = async () => { throw new Error('ECONNRESET secret-detail') }
  await assert.rejects(s.createClient(s.DEFAULT_BASE, down).quote('btc', 'bsv', '1'), (e) => e.message === 'Swap-Server nicht erreichbar')
})
