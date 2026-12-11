import { type Tx } from "../tx.js";
import { type OfflineRequest, type OfflineResponse } from "./messages.js";
import { type OfflineReview, type OwnSet, type ReviewOptions } from "./review.js";
/** The app supplies keys; the core never stores or derives any. The returned secret is wiped by the core after use. */
export interface KeyProvider {
    derive(chain: 0 | 1, index: number): {
        secret: Uint8Array;
        publicKey: Uint8Array;
    };
}
/** Records request ids already signed (anti-replay). Implementations must persist BEFORE returning. */
export interface ReplayGuard {
    has(requestIdHex: string): boolean;
}
export interface SignOfflineOptions extends ReviewOptions {
    replay?: ReplayGuard;
}
/**
 * Signs a reviewed request. Refuses (KsError) on ANY blocking finding, on replay, on a foreign
 * input, on a derived key that does not match the input script, and on a self-check failure.
 * The returned response contains only the scriptSigs (public data).
 */
export declare function signOfflineRequest(req: OfflineRequest, own: OwnSet, keys: KeyProvider, opts?: SignOfflineOptions): {
    response: OfflineResponse;
    review: OfflineReview;
};
/** Builds the signed transaction: the request's transaction with ONLY the scriptSigs filled in. */
export declare function applyScriptSigs(tx: Tx, scriptSigs: Uint8Array[]): Tx;
/** How many signed request ids a signer remembers (old ones refer to spent coins and are harmless). */
export declare const REPLAY_WINDOW = 300;
/** Compact log of signed request ids (newest last), bounded; serialisable as one string. */
export declare class ReplayLog implements ReplayGuard {
    private readonly max;
    private ids;
    constructor(initial?: string[], max?: number);
    has(id: string): boolean;
    add(id: string): void;
    serialize(): string;
    static parse(text: string | null): ReplayLog;
}
