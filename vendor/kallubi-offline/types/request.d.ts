import { type Network } from "./address.js";
import { ABSURD_FEE_FACTOR, maxReasonableFeeSats, normalFeeSats } from "./offline/feepolicy.js";
import { type Tx } from "./tx.js";
export declare const REQUEST_FORMAT = "kallubi-sign/request";
export declare const RESPONSE_FORMAT = "kallubi-sign/response";
export declare const FORMAT_VERSION = 1;
export declare const MAX_JSON_BYTES = 1000000;
export interface RequestInput {
    satoshis: bigint;
    scriptPubKey: Uint8Array;
}
export interface SigningRequest {
    network: Network;
    /** Unsigned transaction (all scriptSigs empty). */
    tx: Tx;
    /** Previous-output data for each input, same order as tx.inputs. */
    inputs: RequestInput[];
    /** Free text from the online side. UNTRUSTED: displayed sanitized, never acted upon. */
    memo: string | null;
    /** sha256 of the unsigned transaction bytes, hex. */
    id: string;
}
/** Removes control characters (incl. ANSI escapes) and limits length. */
export declare function sanitizeText(value: string, maxLen?: number): string;
export declare function requestId(tx: Tx): string;
export declare function parseJsonText(text: string, what: string): unknown;
export declare function parseRequest(json: unknown): SigningRequest;
export interface BuildUtxo {
    txid: string;
    vout: number;
    satoshis: bigint;
    /** Address that owns the UTXO (testnet P2PKH). */
    address: string;
}
export interface BuildOutput {
    address: string;
    satoshis: bigint;
}
export interface BuildParams {
    network: Network;
    utxos: BuildUtxo[];
    outputs: BuildOutput[];
    /** Optional draft document anchor (32-byte SHA-256 as hex). Adds a 0-satoshi data output. */
    anchorHashHex?: string;
    changeAddress?: string;
    /**
     * Fee in satoshis. Omitted (N6, 2026-12-02): the Kallubi wallet rule for the estimated SIGNED size,
     * max(50, ceil(bytes x 110 / 1000)); change below the dust limit (55 sats) joins the fee, like in the wallets.
     */
    feeSatoshis?: bigint;
    memo?: string;
}
export declare function buildRequest(p: BuildParams): Record<string, unknown>;
export type OutputKind = "pay" | "change" | "anchor" | "data" | "other";
export interface ReviewOutput {
    index: number;
    satoshis: bigint;
    kind: OutputKind;
    address: string | null;
    detail: string;
}
export interface Review {
    network: Network;
    id: string;
    inputs: {
        ref: string;
        satoshis: bigint;
        address: string | null;
        spendable: boolean;
    }[];
    outputs: ReviewOutput[];
    totalIn: bigint;
    totalOut: bigint;
    fee: bigint;
    feeRate: number;
    txBytes: number;
    /** Normal wallet fee for this size and the refusal limit (10 × normal). */
    normalFee: bigint;
    maxFee: bigint;
    lockTime: number;
    memo: string | null;
    warnings: string[];
}
/**
 * Fee limit (K-7, same rule as the offline review): above 10 × the normal wallet fee for this size
 * (max(50, 110 sat/kB)), signing is refused unless explicitly overridden.
 */
export { ABSURD_FEE_FACTOR, maxReasonableFeeSats, normalFeeSats };
export declare function reviewRequest(req: SigningRequest, ownPubKeyHash: Uint8Array | null): Review;
export declare function renderReview(r: Review): string;
