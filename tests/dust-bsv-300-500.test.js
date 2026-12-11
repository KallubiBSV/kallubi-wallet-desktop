// BSV-Staubgrenze: 300 und 500 sats dürfen nicht an der alten BTC-Grenze 546 scheitern.
'use strict'
const { test } = require('node:test')
const assert = require('node:assert/strict')
const cfg = require('../wallet-config.cjs')
const core = require('../wallet-core.cjs')

const TO = '1LqBGSKuX5yYUonjxT5qGfpUsXKYYWeabA' // öffentlicher BIP39-Testvektor (abandon … about, m/44'/0'/0'/0/0)

test('Staubgrenze ist die BSV-Formel (55), nicht Bitcoins 546', () => {
  assert.equal(cfg.DUST_LIMIT_SATS, 55)
  assert.equal(Math.ceil(3 * (cfg.TX_INPUT_BYTES + cfg.TX_OUTPUT_BYTES) * cfg.MIN_FEE_RATE / 1000), 55)
})

test('300 und 500 sats an eine Mainnet-Adresse werden angenommen (früher beides „unter 546“)', () => {
  for (const n of [300, 500]) {
    const r = core.normRecipients({ recipients: [{ address: TO, satoshis: n }] }, 'main')
    assert.equal(r[0].satoshis, n)
  }
  assert.throws(
    () => core.normRecipients({ recipients: [{ address: TO, satoshis: 54 }] }, 'main'),
    /Betrag zu klein \(unter 55 sats\)/
  )
})
