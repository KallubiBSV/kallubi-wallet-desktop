import { type Network } from "./address.js";
export declare const KEY_FORMAT = "kallubi-sign/testkey";
export interface LoadedKey {
    /** Secret scalar. The caller MUST call `wipe()` when done. */
    secret: Uint8Array;
    publicKey: Uint8Array;
    pubKeyHash: Uint8Array;
    address: string;
    network: Network;
    wipe(): void;
}
export interface GeneratedKeyInfo {
    address: string;
    publicKeyHex: string;
    network: Network;
}
/**
 * Creates a NEW throwaway test key file (mode 0600, refuses to overwrite an existing path,
 * fsyncs before close). Returns public information only; the key itself is never printed or returned.
 */
export declare function generateTestKeyFile(path: string, network: Network): GeneratedKeyInfo;
/** Loads a test key file. Refuses group/world-readable files, symlinks and oversized files. */
export declare function loadTestKeyFile(path: string): LoadedKey;
