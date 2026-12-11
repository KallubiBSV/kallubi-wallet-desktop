import { type Tx } from "../tx.js";
import { type OfflineRequest, type OfflineResponse } from "./messages.js";
/** Strict `<sig+0x41> <33-byte pubkey>` scriptSig parser (direct pushes only, nothing else). */
export declare function parseP2pkhScriptSig(s: Uint8Array): {
    sig: Uint8Array;
    pubkey: Uint8Array;
};
export interface VerifiedResponse {
    tx: Tx;
    raw: Uint8Array;
    txid: string;
}
/**
 * Wallet-side check before a broadcast. `request` MUST be the wallet's own stored copy (never
 * something echoed by the signer). Verifies, for every input and with the wallet's own amounts and
 * scripts, a full ECDSA verification; that the key hashes to the input's address; that the signed
 * transaction differs from the request ONLY in the scriptSigs; and that the txid is what the signer said.
 */
export declare function verifyOfflineResponse(request: OfflineRequest, response: OfflineResponse): VerifiedResponse;
