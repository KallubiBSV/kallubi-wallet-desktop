'use strict'
/**
 * r22 (Wiederherstellung 29.11.2026, Freigabe Kallubi 11:00): BIP39-Passphrase – GLEICHE Regel wie Android (src/services/passphrase.ts).
 *
 * Vorher: Android schnitt Leerzeichen am Anfang/Ende ab (trim), Desktop nicht. „geheim “ ergab also zwei verschiedene Wallets.
 * Jetzt (beide Apps):
 *  - NEUE Wallet: Passphrase mit Leerzeichen am Anfang/Ende wird abgelehnt (PASSPHRASE_EDGE_SPACE). Nichts wird still verändert.
 *  - Wiederherstellen: die Passphrase wird GENAU so benutzt, wie sie eingegeben wurde. Hat sie Leerzeichen am Rand, wird zusätzlich die
 *    gekürzte Form gesucht (so wurden ältere Android-Wallets angelegt). Gewählt wird die erste Form mit Verlauf (genau eingegeben zuerst).
 */
function hasEdgeSpace (pp) {
  const s = String(pp == null ? '' : pp)
  return s !== s.trim()
}
function assertNewPassphrase (pp) {
  if (hasEdgeSpace(pp)) { const e = new Error('PASSPHRASE_EDGE_SPACE'); e.code = 'PASSPHRASE_EDGE_SPACE'; throw e }
  return String(pp == null ? '' : pp)
}
/** Zu suchende Formen: [genau] oder [genau, gekürzt]. */
function passphraseVariants (pp) {
  const s = String(pp == null ? '' : pp)
  return s === s.trim() ? [s] : [s, s.trim()]
}
/** usedCounts[i] = Anzahl Funde (TX) mit Form i → Index der zu benutzenden Form (0 = genau eingegeben). */
function pickVariant (usedCounts) {
  for (let i = 0; i < (usedCounts || []).length; i++) if (Number(usedCounts[i]) > 0) return i
  return 0
}
module.exports = { hasEdgeSpace, assertNewPassphrase, passphraseVariants, pickVariant }
