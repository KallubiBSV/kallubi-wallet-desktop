import { FORMAT_VERSION } from "./request.js";
import { type Tx } from "./tx.js";
export declare const PROOF_FORMAT = "kallubi-sign/proof";
export interface Proof {
    format: typeof PROOF_FORMAT;
    version: typeof FORMAT_VERSION;
    algorithm: "SHA-256";
    /** Hex SHA-256 of the file bytes. */
    hash: string;
    size: number;
    /** Only present when the user asked for it (file names can leak information). */
    fileName?: string;
    /** Local clock of the creating machine. NOT a trusted timestamp; the chain anchor is. */
    createdAt: string;
    anchor: {
        /** Draft data output (hex) that anchors `hash` on chain. */
        scriptHex: string;
        /** Transaction id once the anchor transaction exists (set by the user later). */
        txid: string | null;
    };
}
export interface FileDigest {
    hash: string;
    size: number;
}
/** Streams a regular file through SHA-256. Refuses devices, FIFOs, directories. */
export declare function hashFile(path: string): FileDigest;
export declare function makeProof(path: string, opts?: {
    includeFileName?: boolean;
    now?: Date;
}): Proof;
export declare function parseProof(json: unknown): Proof;
export interface VerifyResult {
    /** The file matches the hash and size in the proof. */
    fileMatches: boolean;
    actualHash: string;
    actualSize: number;
    /** Set only when a transaction was supplied. */
    anchorTx?: {
        /** The transaction contains the draft anchor output for this hash. */
        containsAnchor: boolean;
        txid: string;
        /** If the proof names a txid, whether it equals the supplied transaction's id. */
        txidMatchesProof: boolean | null;
    };
}
/**
 * Offline verification. Checks (1) the file against the proof and optionally (2) that a supplied
 * transaction really commits to the hash. It does NOT check that the transaction is confirmed
 * on chain or when: that needs a block-header/Merkle-proof check (roadmap).
 */
export declare function verifyProof(path: string, proof: Proof, tx?: Tx): VerifyResult;
