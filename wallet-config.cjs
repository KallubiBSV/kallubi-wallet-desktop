'use strict'
/**
 * Zentrale Einstellungen der Desktop-Wallet – alles an EINER Stelle.
 * Hier ändern statt Zahlen und Adressen im Code zu verstreuen.
 * (Gleiche Werte wie in der Android-App: src/config/wallet.ts)
 */

/* ---------------- Datenquelle für Adress-Daten (Saldo, UTXOs, Verlauf) ---------------- */
/**
 * 'woc'     = WhatsOnChain (jetzt)
 * 'kallubi' = eigene Kallubi-API (später, sobald fertig). Fällt bei Fehlern auf FALLBACK zurück.
 */
const DATA_SOURCE = 'woc'
const DATA_FALLBACK = 'woc'

/** WhatsOnChain-API (bereits vorher benutzt) */
const WOC_API = {
  main: 'https://api.whatsonchain.com/v1/bsv/main',
  test: 'https://api.whatsonchain.com/v1/bsv/test'
}
/** Explorer-Links (nur zum Öffnen im Browser) */
const WOC_EXPLORER = {
  main: 'https://whatsonchain.com',
  test: 'https://test.whatsonchain.com'
}

/** Eigene Kallubi-Explorer-API (Adress-Daten + Roh-TX). Nur https-Hosts unter kallubi-bsv-explorer.de.
 *  Endpunkte: GET /v1/bsv/main/address/{addr}/(balance|unspent|history),
 *            GET /v1/bsv/main/tx/{txid}[/hex], POST /v1/bsv/main/txs {txids}.
 *  Der Indexer selbst (z. B. :8791) ist nur loopback und wird hier NICHT direkt angesprochen.
 *  DATA_SOURCE bleibt 'woc', bis der Indexer steht und die Umschaltung freigegeben wird.
 *  Die Basis-URL ist schon gesetzt, damit genau EIN Schalter (DATA_SOURCE) reicht. */
const KALLUBI_API_BASE = 'https://node.kallubi-bsv-explorer.de'

/* ---------------- Eigener Node (nur zum Senden) ---------------- */
/** Sync-Status des eigenen Nodes. (Nicht /health – das meldet fälschlich "fertig".) */
const NODE_STATUS_URL = 'https://status.kallubi-bsv-explorer.de/status'
/** Broadcast über den eigenen Node – wird NUR benutzt, wenn der Status "synced" meldet. */
const NODE_BROADCAST_URL = 'https://status.kallubi-bsv-explorer.de/broadcast'
/** Status so lange zwischenspeichern (ms). */
const NODE_STATUS_CACHE_MS = 60 * 1000

/* ---------------- Adress-Suche ---------------- */
/** So viele unbenutzte Adressen in Folge, bevor die Suche aufhört (Empfang /0/i). */
const GAP_LIMIT_RECEIVE = 20
/** Dasselbe für die Wechselgeld-Kette /1/i. */
const GAP_LIMIT_CHANGE = 20
/** Auswählbare Werte für die "Tiefensuche". */
const DEEP_SCAN_OPTIONS = [100, 500, 1000]
/** r5: Suchtiefe beim Wiederherstellen (HD-Scan über alle bekannten Pfade). */
const GAP_RESTORE = 200
/** r5: Tiefensuche nach dem ersten Wiederherstellungs-Scan. */
const DEEP_RESTORE_OPTIONS = [500, 1000]
/** Harte Obergrenze pro Kette (schützt vor Endlos-Scans). */
const MAX_SCAN_ADDRESSES = 1000
/** r23 (Freigabe Kallubi 29.11. 12:48): Centbee-Tiefensuche wie das offizielle Centbee-Recovery-Tool (3500 leere Adressen in Folge). */
const CENTBEE_DEEP_GAP = 3500
/** Obergrenze je Kette nur für die Centbee-Tiefensuche. */
const CENTBEE_DEEP_MAX = 10000

/* ---------------- Netzwerk ---------------- */
const FETCH_TIMEOUT_MS = 15000
/** Max. gleichzeitige Anfragen an WhatsOnChain (Free-Tier: 3 Anfragen/Sekunde). */
const MAX_CONCURRENT_REQUESTS = 3
/** WhatsOnChain-Bulk-Endpunkte erlauben max. 20 Einträge pro Anfrage. */
const WOC_BULK_MAX = 20
/** Nachtrag 9: Abstand zwischen zwei Anfragen an WhatsOnChain (≈ 2,9 Anfragen/Sekunde, unter dem Free-Tier-Limit von 3/s). */
const WOC_MIN_INTERVAL_MS = 350
/** Nachtrag 9: bei HTTP 429 warten (ohne Retry-After vom Server): 1 s, 2 s, 4 s, 8 s – danach Fehler. */
const RATE_BACKOFF_MS = Object.freeze([1000, 2000, 4000, 8000])
/** Nachtrag 9: Retry-After vom Server wird befolgt, aber höchstens so lange gewartet. */
const RATE_RETRY_AFTER_MAX_MS = 30000

/* ---------------- Senden ---------------- */
/** Lokal als "ausgegeben" gemerkte UTXOs werden nach dieser Zeit vergessen. */
const PENDING_SPENT_TTL_MS = 2 * 60 * 60 * 1000

/* ---------------- Gebühr (größenabhängig) ---------------- */
/** Gebührensätze in sat pro 1000 Byte (sat/kB). WhatsOnChain empfiehlt aktuell 100 sat/kB. */
/*
 * r2 „Auto (günstigste)“: der kleinste Satz, den die großen Miner zuverlässig minen,
 * plus kleiner Sicherheitsaufschlag – NIE unter MIN_FEE_RATE.
 *  - Mining-Policy (nicht nur Relay-Minimum) von TAAL und GorillaPool ARC: 100 sat/kB
 *    (miningFee {satoshis:100, bytes:1000}, Stand 2026). Die App ruft diese Server NICHT ab
 *    (kein neuer Server) – der Wert ist hier fest hinterlegt und wird bei Bedarf hier angepasst.
 *  - Der eigene Node-Status (status.kallubi-bsv-explorer.de) und WhatsOnChain liefern keine Fee-Policy.
 *  - Sicherheitsaufschlag 10 % → 110 sat/kB. Zusätzlich gilt weiterhin MIN_FEE_SATS (50 sats je TX),
 *    d. h. eine normale Zahlung (226 Byte) zahlt real 50 sats ≈ 221 sat/kB.
 */
const FEE_AUTO_POLICY_RATE = 100
const FEE_AUTO_MARGIN_PCT = 10
// r20 (29.11.2026): Stufen wie Android – Sparsam 100 / Normal 110 (= Auto, empfohlen) / Schnell 500. „normal“ war 150 und
// wird für alte gespeicherte Einstellungen weiter verstanden, ist jetzt aber dasselbe wie „auto“.
const FEE_AUTO_RATE = Math.max(100, FEE_AUTO_POLICY_RATE + Math.ceil(FEE_AUTO_POLICY_RATE * FEE_AUTO_MARGIN_PCT / 100))
const FEE_RATES = Object.freeze({ auto: FEE_AUTO_RATE, low: 100, normal: FEE_AUTO_RATE, high: 500 })
const FEE_RATE_DEFAULT = FEE_RATES.auto
/** Erlaubter Bereich für einen eigenen Gebührensatz (sat/kB). */
const MIN_FEE_RATE = 100
const MAX_FEE_RATE = 5000
/** Mindestgebühr pro TX (sats) – auch bei sehr kleinen TX. */
const MIN_FEE_SATS = 50
/** Obergrenze: Senden wird abgebrochen, wenn die Gebühr höher wäre (Schutz vor Tippfehlern). */
const MAX_FEE_SATS = 10000
/** Größenschätzung P2PKH: 10 Byte Grundgröße + 148 je Eingang + 34 je Ausgang. */
const TX_OVERHEAD_BYTES = 10
const TX_INPUT_BYTES = 148
const TX_OUTPUT_BYTES = 34
/*
 * Staubgrenze (BSV, nicht BTC):
 * Die übliche 3×-Formel  3 × (Eingangsgröße + Ausgangsgröße) × sat/kB / 1000
 * ergäbe bei Bitcoins historischem 1000 sat/kB den Wert 546. Auf BSV gilt unser
 * Mindest-Satz 100 sat/kB → 3 × 182 × 100 / 1000 = 54,6, aufgerundet 55.
 * 300 und 500 sats sind damit gültige Zahlungsbeträge (vorher beides abgelehnt).
 * Wechselgeld unter dieser Grenze fällt der Gebühr zu.
 */
const DUST_LIMIT_SATS = Math.max(1, Math.ceil(3 * (TX_INPUT_BYTES + TX_OUTPUT_BYTES) * MIN_FEE_RATE / 1000))

/** Nur diese Kallubi-Server sind erlaubt (https, Subdomains von kallubi-bsv-explorer.de). */
function isAllowedKallubiUrl (url) {
  return /^https:\/\/([a-z0-9-]+\.)*kallubi-bsv-explorer\.de(\/|$)/i.test(String(url || ''))
}

function netKey (network) {
  return (network === 'main' || network === 'mainnet') ? 'main' : 'test'
}

/* r6: Quellcode (öffentlich, Apache-2.0) – wird unter „Über“ angezeigt und darf im System-Browser geöffnet werden */
const REPO_URL = 'https://github.com/Kallubi/kallubi-wallet-desktop'
/** r6: ab diesem Betrag (sats) gibt es in der Bestätigung eine zusätzliche Warnung „großer Betrag“ (0,1 BSV) */
const LARGE_SEND_SATS = 10000000

module.exports = Object.freeze({
  REPO_URL,
  LARGE_SEND_SATS,
  DATA_SOURCE,
  DATA_FALLBACK,
  WOC_API,
  WOC_EXPLORER,
  KALLUBI_API_BASE,
  NODE_STATUS_URL,
  NODE_BROADCAST_URL,
  NODE_STATUS_CACHE_MS,
  WOC_MIN_INTERVAL_MS,
  RATE_BACKOFF_MS,
  RATE_RETRY_AFTER_MAX_MS,
  GAP_LIMIT_RECEIVE,
  GAP_LIMIT_CHANGE,
  DEEP_SCAN_OPTIONS,
  GAP_RESTORE,
  DEEP_RESTORE_OPTIONS,
  MAX_SCAN_ADDRESSES,
  CENTBEE_DEEP_GAP,
  CENTBEE_DEEP_MAX,
  FETCH_TIMEOUT_MS,
  MAX_CONCURRENT_REQUESTS,
  WOC_BULK_MAX,
  DUST_LIMIT_SATS,
  PENDING_SPENT_TTL_MS,
  FEE_RATES,
  FEE_AUTO_POLICY_RATE,
  FEE_AUTO_MARGIN_PCT,
  FEE_RATE_DEFAULT,
  MIN_FEE_RATE,
  MAX_FEE_RATE,
  MIN_FEE_SATS,
  MAX_FEE_SATS,
  TX_OVERHEAD_BYTES,
  TX_INPUT_BYTES,
  TX_OUTPUT_BYTES,
  isAllowedKallubiUrl,
  netKey
})
