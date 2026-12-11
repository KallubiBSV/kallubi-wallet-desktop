'use strict'
/**
 * Eigener Kallubi-Node – wird NUR zum Senden (Broadcast) benutzt, und nur wenn
 * https://status.kallubi-bsv-explorer.de/status meldet, dass er vollständig
 * synchronisiert ist. Sonst (oder bei unklarer Antwort) sendet die App über WhatsOnChain.
 * Adressen und Beträge werden dabei NICHT an den Node geschickt – nur die fertig
 * signierte Transaktion (die sowieso öffentlich wird).
 */
const cfg = require('./wallet-config.cjs')
const chain = require('./wallet-chain.cjs')

let cache = null // { at, status }

/** Reine Entscheidung (testbar): Ist der Node für dieses Netz nutzbar? */
function isSynced (st, network) {
  if (!st || typeof st !== 'object') return false
  if (cfg.netKey(network) !== 'main') return false // Node ist ein Mainnet-Node
  if (st.synced !== true) return false
  if (String(st.chain || '') !== 'main') return false
  if (typeof st.blocks !== 'number' || typeof st.headers !== 'number') return false // r13: nur echte Zahlen, nie Text
  const blocks = st.blocks
  const headers = st.headers
  if (!Number.isInteger(blocks) || !Number.isInteger(headers) || blocks <= 0) return false
  // RC2 (N7): mehr Blöcke als Header gibt es bei einem echten Node nicht → unplausible Antwort, nicht „synchron“ (gleich wie Android)
  if (blocks > headers || headers > 1e8) return false
  return blocks >= headers - 1
}

/** Status laden (max. 1x pro Minute). Wirft nie – bei Fehler { available:false }. */
async function getSyncStatus (force) {
  if (!force && cache && Date.now() - cache.at < cfg.NODE_STATUS_CACHE_MS) return cache.status
  let status
  try {
    const j = await chain.getJson(cfg.NODE_STATUS_URL)
    const blocks = Number(j && j.blocks)
    const headers = Number(j && j.headers)
    const vp = Number(j && j.verificationprogress)
    status = {
      available: true,
      synced: isSynced(j, 'main'),
      blocks: Number.isFinite(blocks) ? blocks : null,
      headers: Number.isFinite(headers) ? headers : null,
      progress: Number.isFinite(vp) ? vp : (Number.isFinite(blocks) && headers > 0 ? blocks / headers : null),
      pruned: !!(j && j.pruned),
      chain: String((j && j.chain) || ''),
      // r2: nur Anzeige (Statusleiste „Erweitert“) – Anzahl Peers des Nodes, falls geliefert
      peers: (j && j.connections != null && Number.isFinite(Number(j.connections))) ? Number(j.connections) : null
    }
  } catch (e) {
    status = { available: false, synced: false, reason: 'offline' }
  }
  cache = { at: Date.now(), status: status }
  return status
}

/** Antwort des Node-Broadcasts lesen → txid oder null (unklar). */
function txidFromBroadcastResponse (text) {
  const t = String(text || '').trim()
  let j = null
  try { j = JSON.parse(t) } catch (e) { j = null }
  let cand = null
  if (typeof j === 'string') cand = j
  else if (j && typeof j === 'object') cand = j.txid || (typeof j.result === 'string' ? j.result : null)
  else cand = t.replace(/^"|"$/g, '')
  cand = String(cand || '').toLowerCase()
  return /^[0-9a-f]{64}$/.test(cand) ? cand : null
}

/**
 * Über den eigenen Node senden. Nur Erfolg, wenn der Node GENAU unsere txid zurückmeldet.
 * Wirft bei Fehler / unklarer Antwort (Aufrufer fällt dann auf WhatsOnChain zurück).
 */
async function sendRaw (rawHex, localTxid) {
  const res = await chain.fetchWithTimeout(cfg.NODE_BROADCAST_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ txhex: rawHex })
  })
  const text = await res.text()
  if (!res.ok) throw new Error('Node-Broadcast HTTP ' + res.status)
  const txid = txidFromBroadcastResponse(text)
  if (!txid) throw new Error('Node-Broadcast: Antwort unklar')
  if (txid !== String(localTxid).toLowerCase()) throw new Error('Node-Broadcast: fremde txid')
  return { via: 'kallubi-node', txid: txid, body: '' }
}

module.exports = { getSyncStatus, isSynced, sendRaw, txidFromBroadcastResponse, _resetCache: function () { cache = null } }
