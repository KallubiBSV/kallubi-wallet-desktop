import { type OfflineNetwork } from "./net.js";
import { type WatchUtxo } from "./build.js";
import { type AddressSet } from "./messages.js";
import { type PreparedPayment } from "./wallet.js";
/**
 * The whole wallet-side state machine of "send offline", shared by the Android and the Desktop wallet.
 * The wallet supplies two small adapters (storage + chain); everything that decides whether money may move is here.
 * It holds no key and no secret: only the signer's public address set and not-yet-finished payment requests.
 */
export interface KV {
    get(key: string): Promise<string | null>;
    set(key: string, value: string): Promise<void>;
}
export interface BroadcastInfo {
    /** The network of the paired signer; the wallet MUST send to exactly this network (never to a different one). */
    network: OfflineNetwork;
    txid: string;
    /** Outputs this transaction spends (so the wallet can hide them until the server catches up). */
    spent: {
        address: string;
        txid: string;
        vout: number;
    }[];
    change: {
        address: string;
        vout: number;
        satoshis: bigint;
    } | null;
    sentSats: bigint;
    feeSats: bigint;
}
export interface ChainPort {
    /** Balance per address in satoshis; MUST throw on any unclear answer (never a silent 0). */
    balances(addresses: string[], network: OfflineNetwork): Promise<Map<string, bigint>>;
    /** Spendable outputs of one address (the wallet's pending-aware view). MUST throw on error. */
    utxos(address: string, network: OfflineNetwork): Promise<{
        txid: string;
        vout: number;
        satoshis: bigint;
    }[]>;
    /**
     * K-8: raw hex of a previous transaction (the wallet's own pending copy or the data server). The controller checks
     * it against the claimed txid, amount and own script before a request is built. MUST throw on error.
     */
    rawTx(txid: string, network: OfflineNetwork): Promise<string>;
    /** Which of these addresses have ever been used. MUST throw on error. */
    used(addresses: string[], network: OfflineNetwork): Promise<Set<string>>;
    /** Broadcasts the raw signed transaction. Returns the txid (the controller compares it with the verified one). */
    broadcast(rawHex: string, info: BroadcastInfo): Promise<string>;
}
export interface Deps {
    kv: KV;
    chain: ChainPort;
    now?: () => number;
}
export declare const STORE_KEY = "kallubi.offline.v1";
export declare const REQUEST_TTL_MS: number;
export declare const MAX_SIGNERS = 5;
export declare const MAX_PENDING = 5;
export declare const MAX_DONE = 200;
/** Fee rule for offline payments: "normal" = same rule as the wallets (100 sat/kB + 10 %, at least 50 sats; cap 10× normal). */
export declare const DEFAULT_FEE_RATE: "normal";
export interface StoredSigner {
    id: string;
    name: string;
    setHex: string;
    pairedAt: number;
    changeCursor: number;
}
export interface StoredPending {
    requestIdHex: string;
    signerId: string;
    requestHex: string;
    intent: {
        to: string;
        amount: string;
        fee: string;
        change: string;
        changeIndex: number;
    };
    fingerprint: string;
    createdAt: number;
    /** "open" = waiting for the signed answer; "broadcasting" = verified, broadcast started (may be uncertain). */
    status: "open" | "broadcasting";
    txid: string | null;
}
export interface SignerView {
    id: string;
    name: string;
    label: string;
    network: AddressSet["network"];
    fingerprint: string;
    pairedAt: number;
    receiveAddresses: string[];
    changeAddresses: string[];
}
export interface FundsView {
    total: bigint;
    receive: {
        address: string;
        sats: bigint;
    }[];
    change: {
        address: string;
        sats: bigint;
    }[];
    utxos: WatchUtxo[];
}
export interface PendingView {
    requestIdHex: string;
    signerId: string;
    signerName: string;
    to: string;
    amount: bigint;
    fee: bigint;
    fingerprint: string;
    createdAt: number;
    expiresAt: number;
    expired: boolean;
    status: "open" | "broadcasting";
    txid: string | null;
}
export interface FinishResult {
    txid: string;
    to: string;
    amount: bigint;
    fee: bigint;
}
export declare class OfflineController {
    private readonly kv;
    private readonly chain;
    private readonly now;
    private lock;
    constructor(d: Deps);
    /** Serializes every read-modify-write (two quick scans must not overwrite each other). */
    private serial;
    private load;
    private save;
    private setOf;
    private view;
    signers(): Promise<SignerView[]>;
    /** Strictly parses a scanned address set WITHOUT storing it (the user compares the words first). */
    preview(raw: Uint8Array): SignerView;
    /** Stores the signer after the user confirmed the fingerprint. Re-pairing the same device updates the set but keeps the cursor. */
    pair(raw: Uint8Array, name: string): Promise<SignerView>;
    remove(id: string): Promise<void>;
    /** Wipes all stored offline data (watch-only data only; no key, no funds). */
    reset(): Promise<void>;
    private fundsOf;
    funds(signerId: string): Promise<FundsView>;
    /** Builds the unsigned request from FRESH chain data and stores it as pending. Nothing is signed or sent. */
    prepare(signerId: string, to: string, amount: bigint, feeRate?: number | "normal"): Promise<PreparedPayment & {
        signerName: string;
    }>;
    pending(): Promise<PendingView[]>;
    /** Removes an open request. A request whose broadcast started needs `force` (the user accepts that it may still confirm). */
    cancel(requestIdHex: string, force?: boolean): Promise<void>;
    /**
     * The signed answer arrived (from QR). Finds the OWN stored request by the id in the answer, verifies everything,
     * stores "broadcasting" BEFORE the broadcast, broadcasts, then closes the request. An answer is accepted once.
     */
    finish(responseBytes: Uint8Array): Promise<FinishResult>;
}
