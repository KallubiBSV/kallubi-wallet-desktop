'use strict'
/**
 * Lokale Merkliste für gerade gesendete Transaktionen ("Saldo-nach-Senden-Fehler").
 *
 * Problem vorher: Direkt nach dem Senden kennt WhatsOnChain die neue TX evtl.
 * noch nicht. Die App sah dann die alten (schon ausgegebenen) UTXOs als frei an,
 * zeigte ein falsches Guthaben und ein zweites Senden scheiterte.
 *
 * Jetzt: Nach erfolgreichem Broadcast merkt sich die App (NUR im Arbeitsspeicher,
 * nichts wird gesendet oder auf die Platte geschrieben, keine Schlüssel), welche
 * UTXOs verbraucht wurden und welches Wechselgeld entstanden ist – bis
 * WhatsOnChain nachgezogen hat. (Gleiche Logik wie Android src/services/pending.ts)
 */
const { PENDING_SPENT_TTL_MS } = require('./wallet-config.cjs')

/** @type {{txid:string, rawHex:string, network:string, address:string, spent:string[], change?:{tx_pos:number,value:number}, createdAt:number}[]} */
const pending = []

function outpoint (txid, vout) {
  return String(txid).toLowerCase() + ':' + Number(vout)
}

/**
 * Nach erfolgreichem Broadcast aufrufen – EIN Eintrag pro betroffener Adresse.
 * spent  = Liste "txid:vout" der Eingänge dieser Adresse
 * change = eigenes Wechselgeld an diese Adresse (optional)
 */
function recordPendingTx (p) {
  pending.push({
    txid: String(p.txid).toLowerCase(),
    rawHex: String(p.rawHex || ''),
    network: String(p.network || 'main'),
    address: String(p.address),
    spent: (p.spent || []).map(String),
    change: p.change ? { tx_pos: Number(p.change.tx_pos), value: Number(p.change.value) } : undefined,
    createdAt: p.createdAt != null ? p.createdAt : Date.now()
  })
}

/** Roh-Hex einer eigenen, noch unbestätigten TX (für Wechselgeld als Eingang). */
function pendingRawHex (txid) {
  const t = String(txid).toLowerCase()
  const hit = pending.find(function (p) { return p.txid === t && p.rawHex })
  return hit ? hit.rawHex : undefined
}

/** Gibt es für diese Adresse noch offene lokale Einträge? */
function hasPending (address, network, now) {
  expire(now == null ? Date.now() : now)
  return pending.some(function (p) { return p.address === address && p.network === String(network || 'main') })
}

function clearPending () {
  pending.length = 0
}

function expire (now) {
  for (let i = pending.length - 1; i >= 0; i--) {
    if (now - pending[i].createdAt > PENDING_SPENT_TTL_MS) pending.splice(i, 1)
  }
}

/**
 * Korrigiert die UTXO-Liste vom Server:
 *  1. entfernt UTXOs mit isSpentInMempoolTx
 *  2. entfernt lokal ausgegebene UTXOs
 *  3. fügt eigenes Wechselgeld hinzu, solange der Server es noch nicht kennt
 * Einträge, die der Server inzwischen vollständig kennt, werden vergessen.
 */
function applyPendingToUtxos (address, network, serverUtxos, now) {
  now = now == null ? Date.now() : now
  network = String(network || 'main')
  expire(now)
  const list = Array.isArray(serverUtxos) ? serverUtxos : []
  const serverSet = new Set(list.map(function (u) { return outpoint(u.tx_hash, u.tx_pos) }))
  const serverSpentFlag = new Set(list.filter(function (u) { return u.isSpentInMempoolTx }).map(function (u) { return outpoint(u.tx_hash, u.tx_pos) }))

  const mine = pending.filter(function (p) { return p.address === address && p.network === network })
  const spentLocal = new Set()
  const extra = []
  mine.forEach(function (p) {
    p.spent.forEach(function (o) { spentLocal.add(o) })
    if (p.change) {
      const o = outpoint(p.txid, p.change.tx_pos)
      if (!serverSet.has(o)) {
        extra.push({ tx_hash: p.txid, tx_pos: p.change.tx_pos, value: p.change.value, height: 0, status: 'pending-local' })
      }
    }
  })
  // Server hat aufgeholt? (keiner der verbrauchten UTXOs mehr als "frei" gelistet, Wechselgeld sichtbar)
  for (let i = pending.length - 1; i >= 0; i--) {
    const p = pending[i]
    if (p.address !== address || p.network !== network) continue
    const spentStillFree = p.spent.some(function (o) { return serverSet.has(o) && !serverSpentFlag.has(o) })
    const changeVisible = !p.change || serverSet.has(outpoint(p.txid, p.change.tx_pos))
    if (!spentStillFree && changeVisible) pending.splice(i, 1)
  }

  const result = []
  list.forEach(function (u) {
    const o = outpoint(u.tx_hash, u.tx_pos)
    if (u.isSpentInMempoolTx) return
    if (spentLocal.has(o)) return
    result.push(u)
  })
  extra.forEach(function (e) {
    if (!spentLocal.has(outpoint(e.tx_hash, e.tx_pos))) result.push(e)
  })
  return result
}

module.exports = { outpoint, recordPendingTx, pendingRawHex, hasPending, clearPending, applyPendingToUtxos }
