export declare const MAX_TX_BYTES = 200000;
export declare const MAX_INPUTS = 256;
export declare const MAX_OUTPUTS = 256;
export declare const MAX_MONEY: bigint;
export declare const SIGHASH_ALL_FORKID = 65;
export interface TxInput {
    /** Previous txid in internal byte order (little endian), 32 bytes. */
    prevTxid: Uint8Array;
    prevVout: number;
    scriptSig: Uint8Array;
    sequence: number;
}
export interface TxOutput {
    satoshis: bigint;
    script: Uint8Array;
}
export interface Tx {
    version: number;
    inputs: TxInput[];
    outputs: TxOutput[];
    lockTime: number;
}
export declare function sha256d(data: Uint8Array): Uint8Array;
export declare function serializeTx(tx: Tx): Uint8Array;
/** Parses a raw transaction. Strict: bounds-checked, rejects trailing bytes. */
export declare function parseTx(raw: Uint8Array): Tx;
export declare function parseTxHex(hex: unknown, what?: string): Tx;
/** Transaction id as displayed (big endian hex). */
export declare function txidOf(tx: Tx): string;
/** Converts a displayed txid to internal byte order. */
export declare function txidToInternal(txid: unknown, what?: string): Uint8Array;
export declare function txidFromInternal(internal: Uint8Array): string;
/**
 * BIP143-style digest with SIGHASH_ALL|FORKID (0x41), the algorithm used by BSV for
 * ordinary P2PKH spends. Only this single sighash type is supported on purpose.
 */
export declare function sighashForkId(tx: Tx, index: number, scriptCode: Uint8Array, satoshis: bigint): Uint8Array;
