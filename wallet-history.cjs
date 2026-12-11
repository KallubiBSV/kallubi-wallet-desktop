'use strict'
/**
 * r5 (#7): Verlauf über ALLE eigenen Adressen + Betrag/Richtung je Transaktion.
 * Nur lesend über die bestehenden WhatsOnChain-Endpunkte (Verlauf, Roh-TX) – kein neuer Server.
 */
const { Transaction, P2PKH } = require('@bsv/sdk')
const chain = require('./wallet-chain.cjs')
const { txFromVerifiedHex } = require('./wallet-txhex.cjs')

/**
 * Reine Rechnung (testbar): tx = Transaction, prevs = Map(txid → Transaction), own = Set(Sperrskript-Hex)
 * Ergebnis: { received, spent, net, fee|null, direction:'in'|'out'|'self', complete }
 */
function netFromTxs (tx, prevs, own) {
  let received = 0
  let spent = 0
  let inSum = 0
  let complete = true
  tx.outputs.forEach(function (o) {
    if (own.has(o.lockingScript.toHex())) received += Number(o.satoshis)
  })
  const outSum = tx.outputs.reduce(function (a, o) { return a + Number(o.satoshis) }, 0)
  let allInputsOwn = tx.inputs.length > 0
  tx.inputs.forEach(function (i) {
    const ptx = prevs.get(i.sourceTXID)
    const po = ptx && ptx.outputs[i.sourceOutputIndex]
    if (!po) { complete = false; allInputsOwn = false; return }
    inSum += Number(po.satoshis)
    if (own.has(po.lockingScript.toHex())) spent += Number(po.satoshis)
    else allInputsOwn = false
  })
  const net = received - spent
  const fee = (complete && allInputsOwn) ? inSum - outSum : null
  let direction = net > 0 ? 'in' : 'out'
  if (spent > 0 && fee != null && net === -fee) direction = 'self'
  return { received: received, spent: spent, net: net, fee: fee, direction: direction, complete: complete }
}

function ownScripts (addresses) {
  const s = new Set()
  ;(addresses || []).forEach(function (a) {
    try { s.add(new P2PKH().lock(a).toHex()) } catch (e) { /* ungültig → ignorieren */ }
  })
  return s
}

/** Verlauf aller Adressen zusammenführen (neueste zuerst, jede txid nur einmal). */
async function historyAll (addresses, network, limit) {
  const max = Math.min(Math.max(Number(limit) || 20, 1), 500)
  const seen = new Map()
  const add = function (h) { if (!seen.has(h.txid)) seen.set(h.txid, h) }
  // r20 (429 nach dem Senden): EIN Fehler (404/429) ließ früher den ganzen Verlauf leer erscheinen.
  // Nachtrag 9: zuerst EINE Sammelabfrage je 20 Adressen, die den Verlauf gleich mitliefert (vorher 2 Einzelabfragen je Adresse).
  // Einzeln nachgeholt wird nur, wo der Server nicht alles geliefert hat (Seiten-Token). Scheitert die Sammelabfrage: wie früher einzeln.
  let todo = Array.from(new Set(addresses || []))
  let bulkOk = false
  if (todo.length >= 1) {
    try {
      const bulk = await chain.historyBulk(todo, network)
      const rest = []
      todo.forEach(function (a) {
        const r = bulk.get(a)
        if (!r) { rest.push(a); return }
        r.items.forEach(add)
        if (r.truncated) rest.push(a)
      })
      todo = rest
      bulkOk = true
    } catch (e) { /* Sammelabfrage gescheitert → wie früher: benutzte Adressen bestimmen, dann einzeln */ }
  }
  if (!bulkOk && todo.length > 1) {
    try {
      const used = await chain.addressesUsed(todo, network)
      todo = todo.filter(function (a) { return (used.get(a) || 0) > 0 })
    } catch (e) { /* Sammelabfrage gescheitert → alle einzeln (wie früher) */ }
  }
  let firstErr = null; let okCount = 0
  for (const a of todo) {
    let list
    try { list = await chain.history(a, network, max) } catch (e) {
      if (/\b404\b/.test(String(e && e.message))) { okCount++; continue }
      if (!firstErr) firstErr = e
      continue
    }
    okCount++
    list.forEach(add)
  }
  if (firstErr && okCount === 0 && seen.size === 0) throw firstErr
  const out = Array.from(seen.values())
  out.sort(function (a, b) {
    const ha = a.height === 0 ? Infinity : a.height
    const hb = b.height === 0 ? Infinity : b.height
    return hb - ha
  })
  return out.slice(0, max)
}

const detailCache = new Map() // txid|ownKey → Ergebnis (nur öffentliche Daten)
async function txDetail (txid, addresses, network) {
  if (!chain.TXID_RE.test(String(txid))) throw new Error('Ungültige txid')
  const own = ownScripts(addresses)
  const key = txid + '|' + network + '|' + require('crypto').createHash('sha256').update(Array.from(own).sort().join(',')).digest('hex')
  if (detailCache.has(key)) return detailCache.get(key)
  const tx = txFromVerifiedHex(await chain.rawTx(txid, network), txid) // r20: Hash vor dem Lesen
  const prevs = new Map()
  for (const i of tx.inputs) {
    if (!i.sourceTXID || prevs.has(i.sourceTXID)) continue
    try { prevs.set(i.sourceTXID, txFromVerifiedHex(await chain.rawTx(i.sourceTXID, network), i.sourceTXID)) } catch (e) { /* unvollständig */ }
  }
  const r = netFromTxs(tx, prevs, own)
  if (detailCache.size > 500) detailCache.clear()
  detailCache.set(key, r)
  return r
}

module.exports = { netFromTxs, ownScripts, historyAll, txDetail }
