export declare const OP_FALSE = 0;
export declare const OP_RETURN = 106;
export declare const OP_DUP = 118;
export declare const OP_HASH160 = 169;
export declare const OP_EQUALVERIFY = 136;
export declare const OP_CHECKSIG = 172;
/** Minimal push-data encoding for data up to 64 KiB (enough for this prototype). */
export declare function pushData(data: Uint8Array): Uint8Array;
export declare function p2pkhScript(pubKeyHash: Uint8Array): Uint8Array;
/** Returns the 20-byte hash if the script is exactly standard P2PKH, else null. */
export declare function parseP2pkh(script: Uint8Array): Uint8Array | null;
/**
 * Data-carrier output: `OP_FALSE OP_RETURN <push>...`. Returns the pushes, or null if the
 * script is not a well-formed data carrier (strict: only direct pushes, no trailing bytes).
 */
export declare function parseDataCarrier(script: Uint8Array): Uint8Array[] | null;
/** Draft data output for a document anchor: OP_FALSE OP_RETURN "KSIGN" 0x01 <sha256>. */
export declare function anchorScript(sha256: Uint8Array): Uint8Array;
/** If `script` is a draft anchor output, returns the committed hash; otherwise null. */
export declare function parseAnchorScript(script: Uint8Array): Uint8Array | null;
