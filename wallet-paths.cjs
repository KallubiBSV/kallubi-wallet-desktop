'use strict'
/**
 * r5: Bekannte Ableitungspfade beliebter BSV-/BCH-Zeit-Wallets (für den HD-Scan beim Wiederherstellen).
 * Vollständige Tabelle mit Quellen: r5-out/PFADE.md.
 *
 * kind 'account' = HD-Konto: es werden die Ketten `chains` (…/Kette/Index) mit Gap-Limit durchsucht.
 * kind 'single'  = genau eine Adresse (alte Apps, Einzelschlüssel).
 * 'kallubi'      = alter Kallubi-Modus (sha256 des BIP39-Seeds) – unverändert.
 *
 * Wichtig: Die Ableitungs-Mathematik selbst steckt unverändert in wallet-derive.cjs.
 * Hier stehen NUR Pfade + Namen. Android muss dieselbe Tabelle verwenden (gleiche Adressen).
 */

const TEMPLATES = Object.freeze([
  { id: 'bip44', kind: 'account', base: "m/44'/0'/0'", chains: [0, 1],
    wallets: 'Standard BIP44 · Kallubi (neu), Centi, MoneyButton, ElectrumSV (BIP39-Import), Exodus (alt), Bitcoin.com Wallet',
    walletsEn: "Standard BIP44 · Kallubi (new), Centi, MoneyButton, ElectrumSV (BIP39 import), Exodus (old), Bitcoin.com Wallet",
    src: 'BIP44 (github.com/bitcoin/bips bip-0044); ElectrumSV-Doku „BIP39 seeds“; r23: Bitcoin.com Wallet = m/44\'/0\'/0\' (Electron-Cash-Wiki „Derivation paths“)' },
  { id: 'bsv236', kind: 'account', base: "m/44'/236'/0'", chains: [0, 1, 2],
    wallets: 'BSV coin 236 · ElectrumSV, Exodus, Ellipal, RelayX, Yours/Panda (Zahlungen …/1/0), RelayX-Ordinals (…/2/0)',
    walletsEn: "BSV coin 236 · ElectrumSV, Exodus, Ellipal, RelayX, Yours/Panda (payments …/1/0), RelayX ordinals (…/2/0)",
    src: 'SLIP-0044 (coin 236 = BSV); yours-wallet src/utils/constants.ts (DEFAULT_WALLET_PATH, SWEEP_PATH, DEFAULT_RELAYX_ORD_PATH)' },
  { id: 'yoursOrd', kind: 'account', base: "m/44'/236'/1'", chains: [0, 1], extra: true,
    wallets: 'Yours / Panda Wallet · Ordinals-Adresse · BSV Konto 2 (Exodus-Portfolio 2)',
    walletsEn: "Yours / Panda Wallet · ordinals address · BSV account 2 (Exodus portfolio 2)",
    src: "yours-wallet constants.ts DEFAULT_ORD_PATH m/44'/236'/1'/0/0; BIP44 Konto 1 (r22: wie Android)" },
  { id: 'yoursId', kind: 'account', base: "m/0'/236'/0'", chains: [0], extra: true,
    wallets: 'Yours / Panda Wallet · Identitäts-Adresse',
    walletsEn: "Yours / Panda Wallet · identity address",
    src: "yours-wallet constants.ts DEFAULT_IDENTITY_PATH m/0'/236'/0'/0/0" },
  { id: 'bch145', kind: 'account', base: "m/44'/145'/0'", chains: [0, 1],
    wallets: 'BCH coin 145 (vor dem Split 2018) · simply.cash, Electron Cash, Exodus (BCH)',
    walletsEn: "BCH coin 145 (before the 2018 split) · simply.cash, Electron Cash, Exodus (BCH)",
    src: 'SLIP-0044 (coin 145 = BCH); simply.cash nutzt 145. r23: Bitcoin.com Wallet liegt auf m/44\'/0\'/0\' (Vorlage bip44), nicht 145' },
  { id: 'centbee', kind: 'account', base: "m/44'/0", chains: [0, 1],
    wallets: 'Centbee · Zusatzwort = deine 4-stellige Centbee-PIN',
    walletsEn: "Centbee · extra word = your 4-digit Centbee PIN",
    src: 'HandCash/centbee-recovery README (m/44\'/0/Kette/Index, PIN = BIP39-Passphrase)' },
  { id: 'centbeeAlt', kind: 'account', base: "m/44'/0'/1'", chains: [0, 1], extra: true,
    wallets: 'Centbee (Wechselgeld laut Centbee-Support) · BIP44 Konto 2',
    walletsEn: "Centbee (change per Centbee support) · BIP44 account 2",
    src: 'electrumsv/electrumsv Issue #1186 (Antwort Centbee-Support)' },
  { id: 'rock', kind: 'account', base: "m/0'", chains: [0, 1],
    wallets: 'RockWallet / HandCash 1.x (HD) · m/0\'/0/i',
    walletsEn: "RockWallet / HandCash 1.x (HD) · m/0'/0/i",
    src: "BSV Hub „Mnemonic to BRC-100“ (Rock Wallet m/0'/0); bisherige Kallubi-Vorlage" },
  { id: 'twetch', kind: 'account', base: 'm', chains: [0, 1],
    wallets: 'Twetch / Aym · Electrum-Stil m/0/i (BIP39-Seed)',
    walletsEn: "Twetch / Aym · Electrum style m/0/i (BIP39 seed)",
    src: "yours-wallet constants.ts DEFAULT_TWETCH_WALLET_PATH 'm/0/0'" },
  // r23 (Freigabe Kallubi 29.11. 12:48): ElectrumSV-„Standard“-Seed (Seed-Version 01, KEIN BIP39). Gleicher äußerer Pfad wie Twetch,
  // aber andere Seed-Rechnung (Salz „electrum“). Wird nur für Electrum-Standard-Seeds gesucht (seed: 'electrum').
  { id: 'electrumStd', kind: 'account', base: 'm', chains: [0, 1], seed: 'electrum',
    wallets: 'ElectrumSV / Electrum „Standard“-Seed (kein BIP39) · m/0/i',
    walletsEn: 'ElectrumSV / Electrum “standard” seed (not BIP39) · m/0/i',
    src: 'ElectrumSV mnemonic.py (Salz "electrum"), keystore.from_seed (Wurzel m), constants.py (Empfang 0, Wechselgeld 1); Electrum tests/test_wallet_vertical.py test_electrum_seed_standard' },
  // r22 (Freigabe Kallubi 29.11. 11:00): Vereinigung mit Android – dieselben Pfade auf beiden Apps
  { id: 'bsv236a2', kind: 'account', base: "m/44'/236'/2'", chains: [0, 1], extra: true,
    wallets: 'BSV coin 236 · Konto 3 (Exodus-Portfolio 3)', walletsEn: 'BSV coin 236 · account 3 (Exodus portfolio 3)',
    src: 'BIP44 Konto 2 (bisher nur Android)' },
  { id: 'bip44a2', kind: 'account', base: "m/44'/0'/2'", chains: [0, 1], extra: true,
    wallets: 'Standard BIP44 · Konto 3', walletsEn: 'Standard BIP44 · account 3',
    src: 'BIP44 Konto 2 (bisher nur Android)' },
  { id: 'kallubi', kind: 'single', path: 'kallubi',
    wallets: 'Kallubi (alter Modus, vor 2026)', walletsEn: "Kallubi (old mode, before 2026)",
    src: 'Kallubi wallet-derive.cjs deriveKallubi (sha256 des BIP39-Seeds)' },
  { id: 'handcash1', kind: 'single', path: "m/0'",
    wallets: 'HandCash 1.x (Einzeladresse, nicht HandCash 2.0)', walletsEn: "HandCash 1.x (single address, not HandCash 2.0)",
    src: 'bisherige Kallubi-/Android-Vorlage' },
  { id: 'legacyAcc0', kind: 'single', path: "m/44'/0'/0'",
    wallets: 'Alte Apps: Konto-Schlüssel als Adresse', walletsEn: "Old apps: account key used as address",
    src: 'bisherige Kallubi-Scanliste (r1)' },
  { id: 'legacyAcc236', kind: 'single', path: "m/44'/236'/0'",
    wallets: 'Alte Apps: BSV-Konto-Schlüssel als Adresse', walletsEn: "Old apps: BSV account key used as address",
    src: 'bisherige Kallubi-Scanliste (r1)' },
  { id: 'legacyHard', kind: 'single', path: "m/44'/0'/0'/0'/0'",
    wallets: 'Alte Apps: komplett gehärteter Pfad', walletsEn: "Old apps: fully hardened path",
    src: 'bisherige Kallubi-Scanliste (r1)' },
  { id: 'legacy000', kind: 'single', path: "m/0'/0'/0'",
    wallets: 'Alte Apps: m/0\'/0\'/0\'', walletsEn: "Old apps: m/0'/0'/0'",
    src: 'bisherige Kallubi-Scanliste (r1)' }
])

/** Nicht unterstützt / nicht nötig (für Doku + UI-Hinweise). */
const NOT_APPLICABLE = Object.freeze([
  { what: 'BIP49 (m/49\') / BIP84 (m/84\')', why: 'SegWit-Adressen (3… / bc1…) gibt es bei BSV nicht – BSV nutzt nur P2PKH (1…).' },
  { what: 'Electrum 1.x (alte Seeds, 1626-Wörter-Liste/Hex) und Electrum-SegWit/2FA (Version 100/101/102)', why: 'Andere Rechnung bzw. SegWit/2FA gibt es bei BSV nicht. Wird erkannt und erklärt; bitte Coins in ElectrumSV an eine Kallubi-Adresse senden. (ElectrumSV-Standard-Seeds werden seit r23 unterstützt.)' },
  { what: 'HandCash 2.0 / Paymail-Wallets', why: 'Kein exportierbarer Seed (Schlüssel beim Anbieter).' }
])

/**
 * r22: Gap-Limit je Kette – GLEICHE Regel wie Android restore.ts gapFor():
 * Haupt-Konten (Kette 0/1) mit der gewählten Suchtiefe (200 / Tiefensuche), Zusatz-Konten (extra) und Kette 2 mit 20.
 */
const EXTRA_GAP = 20
function gapFor (t, chain, gap) {
  if (t && (t.extra || chain === 2)) return Math.min(EXTRA_GAP, gap)
  return gap
}

function isPath (p) { return p === 'kallubi' || /^m(\/\d+'?)*$/.test(String(p)) }

/** Erste Empfangsadresse eines Templates (wird zur Wallet-Ableitung beim Wiederherstellen). */
function receivePath (t) {
  if (!t) return null
  // Hinweis r23: electrumStd → m/0/0 (wie Twetch); welche Seed-Rechnung gilt, steht im Geheimnis („electrum:“-Präfix)
  if (t.kind === 'single') return t.path
  return t.base + '/0/0'
}

function byId (id) { return TEMPLATES.find(function (t) { return t.id === id }) || null }

/** Alle Pfade, die ein Scan anfasst (für Test „jeder gelistete Pfad wird gescannt“). */
function scanPlan () {
  const out = []
  TEMPLATES.forEach(function (t) {
    if (t.kind === 'single') out.push({ id: t.id, path: t.path })
    else t.chains.forEach(function (c) { out.push({ id: t.id, path: t.base + '/' + c + '/i' }) })
  })
  return out
}

module.exports = { TEMPLATES, NOT_APPLICABLE, receivePath, byId, scanPlan, isPath, gapFor, EXTRA_GAP }
