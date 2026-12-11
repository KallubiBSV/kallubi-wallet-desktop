'use strict'
/**
 * Test-Attrappe für WhatsOnChain (nur lokal, kein Netz): Free-Tier-Limit (3 Anfragen/s, sonst HTTP 429),
 * feste Antwortzeit, Bulk-Endpunkte (max. 20 Adressen) und Einzel-UTXO-Abfragen. Zählt alle Anfragen.
 */
function makeMockWoc (opts) {
  const o = Object.assign({ latencyMs: 150, perSec: 3, retryAfterSec: 1, used: new Map(), utxos: new Map() }, opts || {})
  const stamps = []
  const stats = { total: 0, r429: 0, byKind: {} }
  function limited () {
    const now = Date.now()
    while (stamps.length && now - stamps[0] >= 1000) stamps.shift()
    if (stamps.length >= o.perSec) return true
    stamps.push(now)
    return false
  }
  function resp (status, body, headers) {
    const text = typeof body === 'string' ? body : JSON.stringify(body)
    const h = new Map(Object.entries(headers || {}))
    return { ok: status >= 200 && status < 300, status, headers: { get: (k) => h.get(String(k).toLowerCase()) || null }, text: async () => text, body: null }
  }
  async function fetch (url, init) {
    url = String(url)
    if (!/^https:\/\/api\.whatsonchain\.com\//.test(url)) throw new Error('MOCK: unerwartete Adresse ' + url)
    stats.total++
    await new Promise((r) => setTimeout(r, o.latencyMs))
    if (limited()) { stats.r429++; return resp(429, 'Too Many Requests', { 'retry-after': String(o.retryAfterSec) }) }
    const body = init && init.body ? JSON.parse(init.body) : null
    let kind = 'other'
    let out
    if (/\/addresses\/history\/all$/.test(url)) {
      kind = 'historyAll'
      if (body.addresses.length > 20) return resp(400, 'too many')
      out = body.addresses.map((a) => ({ address: a, confirmed: { result: Array.from({ length: o.used.get(a) || 0 }, (_, i) => ({ tx_hash: 'f'.repeat(63) + (i % 10), height: 800000 + i })) }, unconfirmed: { result: [] } }))
    } else if (/\/addresses\/confirmed\/balance$/.test(url)) {
      kind = 'balConf'
      if (body.addresses.length > 20) return resp(400, 'too many')
      out = body.addresses.map((a) => ({ address: a, confirmed: (o.utxos.get(a) || []).reduce((s, u) => s + u.value, 0), error: '' }))
    } else if (/\/addresses\/unconfirmed\/balance$/.test(url)) {
      kind = 'balUnconf'
      if (body.addresses.length > 20) return resp(400, 'too many')
      out = body.addresses.map((a) => ({ address: a, unconfirmed: 0, error: '' }))
    } else if (/\/addresses\/(confirmed|unconfirmed)\/unspent$/.test(url)) {
      const conf = /confirmed\/unspent$/.test(url) && !/unconfirmed/.test(url)
      kind = conf ? 'bulkUnspentConf' : 'bulkUnspentUnconf'
      if (body.addresses.length > 20) return resp(400, 'too many')
      out = body.addresses.map((a) => ({ address: a, result: conf ? (o.utxos.get(a) || []).map((u) => ({ tx_hash: u.tx_hash, tx_pos: u.tx_pos, value: u.value, height: 800000 })) : [], error: '' }))
    } else {
      const h = /\/address\/([^/]+)\/(confirmed|unconfirmed)\/history/.exec(url)
      const m = /\/address\/([^/]+)\/unspent\/all/.exec(url)
      if (h) { kind = 'history'; out = h[2] === 'confirmed' ? { result: Array.from({ length: o.used.get(h[1]) || 0 }, (_, i) => ({ tx_hash: (h[1].length.toString(16) + i).padStart(64, 'a').slice(0, 64), height: 800000 + i })) } : { result: [] } }
      else if (m) { kind = 'unspentAll'; out = { result: (o.utxos.get(m[1]) || []).map((u) => ({ tx_hash: u.tx_hash, tx_pos: u.tx_pos, value: u.value, height: 800000 })) } }
      else return resp(404, 'not found')
    }
    stats.byKind[kind] = (stats.byKind[kind] || 0) + 1
    return resp(200, out)
  }
  return { fetch, stats, opts: o }
}
module.exports = { makeMockWoc }
