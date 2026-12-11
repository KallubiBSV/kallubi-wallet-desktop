'use strict'
// RC1 1.0.4 (1.12.2026, Entscheidungen Kallubi): Kaufen – Rückerstattungsadresse ist Pflicht (Format der Quell-Coin),
// V-P5 – fremde Rückerstattungsadresse in der Proxy-Antwort wird immer abgelehnt; Senden-Abbruch-Text gleich wie Android.
// Nur öffentliche Beispieladressen, kein Netz, keine Wallet-Dateien.
const test = require('node:test')
const assert = require('node:assert')
const fs = require('fs')
const path = require('path')
const vm = require('vm')
const s = require('../wallet-swap.cjs')

const OWN = '1BoatSLRHtKNngkdXEeobR76b53LETtpyT'
const REFUND = {
  btc: 'bc1qar0srrr7xfkvy5l643lydnw9re59gtzzwf5mdq',
  eth: '0x57f31ad4b64095347F87eDB1675566DAfF5EC886',
  'usdt-erc20': '0x57f31ad4b64095347F87eDB1675566DAfF5EC886',
  'usdt-trc20': 'TJCnKsPa7y5okkXvQAidZBzqx3QyQ6sxMW',
  ltc: 'ltc1qg82tf2kn8ws9n2hk7rgxaukzvpk0wkqxjmpd4e',
  sol: '7EcDhSYGxXyscszYEp35KHN8vvw3svAuLKTzXwCFLtV',
  doge: 'DH5yaieqoZN36fDVciNyRueRGvGLR3mr7L'
}
const AMT = { btc: '0.001', eth: '0.1', 'usdt-erc20': '25', 'usdt-trc20': '25', ltc: '0.5', sol: '1', doge: '100' }

test('RC1 Kaufen: leere oder nur Leerzeichen als Rückerstattung → abgelehnt (jede Quell-Coin)', () => {
  for (const c of Object.keys(REFUND)) {
    for (const r of ['', '   ', undefined, null]) {
      assert.throws(() => s.buildCreate({ from: c, to: 'bsv', amount: AMT[c], refundAddress: r }, OWN, 'main'), /^Error: Rückerstattungsadresse fehlt$/, c + ' ' + JSON.stringify(r))
    }
  }
})

test('RC1 Kaufen: gültige eigene Rückerstattung der Quell-Coin → angenommen, falsches Format → abgelehnt', () => {
  for (const c of Object.keys(REFUND)) {
    const b = s.buildCreate({ from: c, to: 'bsv', amount: AMT[c], refundAddress: '  ' + REFUND[c] + ' ' }, OWN, 'main')
    assert.strictEqual(b.refundAddress, REFUND[c])
    assert.strictEqual(b.address, OWN)
  }
  assert.throws(() => s.buildCreate({ from: 'btc', to: 'bsv', amount: '0.001', refundAddress: REFUND.eth }, OWN, 'main'), /passt nicht zur gewählten Coin/)
  assert.throws(() => s.buildCreate({ from: 'eth', to: 'bsv', amount: '0.1', refundAddress: OWN }, OWN, 'main'), /passt nicht zur gewählten Coin/) // BSV-Adresse ist keine ETH-Rückerstattung
  assert.throws(() => s.buildCreate({ from: 'btc', to: 'bsv', amount: '0.001', refundAddress: 'nicht-eine-adresse' }, OWN, 'main'), /passt nicht zur gewählten Coin/)
})

test('RC1 V-P5: Proxy-Antwort mit fremder Rückerstattung → immer abgelehnt; fehlende Nennung ok; gleiche ok', () => {
  const req = { from: 'btc', to: 'bsv', amount: '0.001', address: OWN, refundAddress: REFUND.btc }
  const good = { id: '3a2360771439a3', from: 'btc', to: 'bsv', payinAddress: 'bc1qxy2kgdygjrsqtzq2n0yrf2493p83kkfjhx0wlh', payoutAddress: OWN, refundAddress: REFUND.btc }
  assert.ok(s.checkCreated(good, req))
  assert.ok(s.checkCreated(Object.assign({}, good, { refundAddress: '' }), req))
  assert.ok(s.checkCreated(Object.assign({}, good, { refundAddress: null }), req))
  assert.ok(s.checkCreated(Object.assign({}, good, { refundAddress: undefined }), req))
  for (const bad of ['1BoatSLRHtKNngkdXEeobR76b53LETtpyT', 'bc1qattacker0000000000000000000000000000', REFUND.btc + ' ', 12345, {}]) {
    assert.throws(() => s.checkCreated(Object.assign({}, good, { refundAddress: bad }), req), /Rückerstattungsadresse stimmt nicht/, String(bad))
  }
  // alte Lücke V-P5: Anfrage ohne Rückerstattung (kann nicht mehr entstehen) – nichts annehmen, egal was der Proxy sagt
  const noRef = Object.assign({}, req, { refundAddress: '' })
  assert.throws(() => s.checkCreated(Object.assign({}, good, { refundAddress: '' }), noRef), /Rückerstattungsadresse fehlt/)
  assert.throws(() => s.checkCreated(good, noRef), /Rückerstattungsadresse fehlt/)
})

test('RC1 Fehlertexte DE/EN: „Rückerstattungsadresse fehlt“ klar übersetzt', () => {
  for (const [lang, want] of [['de', 'Bitte deine eigene Rückerstattungsadresse eintragen (Pflichtfeld).'], ['en', 'Please enter your own refund address (required).']]) {
    const ctx = { lang }; vm.createContext(ctx)
    vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'i18n-errors.js'), 'utf8'), ctx)
    assert.strictEqual(vm.runInContext('errMsg(new Error("Rückerstattungsadresse fehlt"))', ctx), want)
  }
})

test('RC1 Oberfläche: Rückerstattungsfeld als Pflichtfeld beschriftet, eigener Pflicht-Fehlertext, Formular blockt leer', () => {
  const ui = fs.readFileSync(path.join(__dirname, '..', 'ui-r4.js'), 'utf8')
  assert.match(ui, /swRefund: 'Deine \{c\}-Adresse für eine Rückerstattung \(Pflichtfeld\)'/)
  assert.match(ui, /swRefund: 'Your \{c\} address for a refund \(required\)'/)
  assert.match(ui, /swErrRefundReq: 'Bitte deine \{c\}-Adresse für eine Rückerstattung eintragen \(Pflichtfeld\)\.'/)
  assert.match(ui, /swErrRefundReq: 'Please enter your \{c\} address for a refund \(required\)\.'/)
  assert.match(ui, /if \(!r\) return tf\('swErrRefundReq'/)
  assert.doesNotMatch(ui, /empfohlen\)'|recommended\)'/)
})

test('RC1 Senden abbrechen: Text DE/EN genau wie Android (lkSendCancelled)', () => {
  const r5 = fs.readFileSync(path.join(__dirname, '..', 'ui-r5.js'), 'utf8')
  assert.match(r5, /sendCancelledUi: 'Senden abgebrochen – es wurde nichts gesendet\.'/)
  assert.match(r5, /sendCancelledUi: 'Send cancelled – nothing was sent\.'/)
})
