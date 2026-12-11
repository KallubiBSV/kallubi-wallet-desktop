/**
 * K-8: the data server's claim about a coin ("txid:vout holds N satoshis for this key") is checked against the RAW
 * previous transaction before a payment request is built:
 *   1. double-SHA-256 of the raw bytes (displayed reversed) must equal the claimed txid,
 *   2. output `vout` must exist and hold exactly the claimed amount,
 *   3. its locking script must be exactly the P2PKH script of the claimed own key hash.
 * Anything else means the server lied (or answered garbage): code UTXO_MISMATCH, nothing is prepared.
 * Own parser (not parseTx): previous transactions may be much larger than the QR-sized transactions we build.
 */
/** Largest previous transaction accepted (bytes). Larger answers are refused as unclear. */
export declare const MAX_PREV_TX_BYTES = 8000000;
/** Throws UTXO_MISMATCH unless the raw transaction proves the claimed coin. */
export declare function verifyPrevout(rawHex: unknown, claim: {
    txid: string;
    vout: number;
    satoshis: bigint;
    pkh: Uint8Array;
}): void;
