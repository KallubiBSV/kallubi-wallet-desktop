import type { LoadedKey } from "./key.js";
import { FORMAT_VERSION, RESPONSE_FORMAT, type Review, type SigningRequest } from "./request.js";
export interface SignOptions {
    /** Allow fees above the sanity limit. Off by default. */
    allowHighFee?: boolean;
}
export interface SignedResponse {
    format: typeof RESPONSE_FORMAT;
    version: typeof FORMAT_VERSION;
    network: string;
    requestId: string;
    txid: string;
    tx: string;
}
/**
 * Checks everything that must hold BEFORE any signature is produced.
 * Throws on the first problem. Never touches the network.
 */
export declare function assertSignable(req: SigningRequest, key: LoadedKey, review: Review, opts: SignOptions): void;
/** Signs every input (P2PKH, SIGHASH_ALL|FORKID) and returns the signed transaction. */
export declare function signRequest(req: SigningRequest, key: LoadedKey, opts?: SignOptions): SignedResponse;
