'use strict'
const { test } = require('node:test')
const assert = require('node:assert/strict')
const price = require('../wallet-price.cjs')

test('Kurs: CoinGecko EUR+USD gültig, unsinnige Werte abgelehnt', () => {
  const p = price.parseCoinGecko({ 'bitcoin-cash-sv': { eur: 20, usd: 23.5 } }, 1)
  assert.deepEqual(p, { EUR: 20, USD: 23.5, at: 1, source: 'coingecko' })
  assert.equal(price.parseCoinGecko({ 'bitcoin-cash-sv': { eur: -1, usd: 2 } }), null)
  assert.equal(price.parseCoinGecko({ 'bitcoin-cash-sv': { eur: 'x', usd: 2 } }), null)
  assert.equal(price.parseCoinGecko(null), null)
  assert.equal(price.parseCoinGecko({ 'bitcoin-cash-sv': { eur: 20, usd: 0 } }), null)
  assert.equal(price.parseCoinGecko({ 'bitcoin-cash-sv': { eur: 2e8, usd: 1 } }), null)
})

test('Kurs: Rückfall nur USD, EUR bleibt unbekannt', () => {
  assert.deepEqual(price.parseWocUsd({ rate: 41.37 }, 2), { EUR: null, USD: 41.37, at: 2, source: 'woc' })
  assert.deepEqual(price.parseWocUsd(12.5, 3), { EUR: null, USD: 12.5, at: 3, source: 'woc' })
  assert.equal(price.parseWocUsd({ rate: 0 }), null)
  assert.equal(price.parseWocUsd({ rate: -1 }), null)
  assert.equal(price.parseWocUsd({ rate: 'nope' }), null)
})

test('Kurs: erst CoinGecko, bei Fehler Rückfall, beide tot → Fehler', async () => {
  const okCg = async (url) => {
    assert.match(url, /coingecko\.com/)
    return { 'bitcoin-cash-sv': { eur: 21, usd: 24 } }
  }
  const p = await price.fetchPrices(okCg, 'https://example.invalid/exchangerate')
  assert.equal(p.source, 'coingecko')
  assert.equal(p.EUR, 21)
  assert.equal(p.USD, 24)

  const failCg = async (url) => {
    if (/coingecko/.test(url)) throw new Error('down')
    return { rate: 40 }
  }
  const w = await price.fetchPrices(failCg, 'https://example.invalid/exchangerate')
  assert.deepEqual({ EUR: w.EUR, USD: w.USD, source: w.source }, { EUR: null, USD: 40, source: 'woc' })

  const dead = async () => { throw new Error('down') }
  await assert.rejects(price.fetchPrices(dead, 'https://example.invalid/exchangerate'), /Kurs unbekannt/)
})
