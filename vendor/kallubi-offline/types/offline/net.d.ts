/**
 * Networks of the offline-signing stack. "mainnet" is a real network in the protocol and in every parser, but
 * it stays REFUSED everywhere while MAINNET_ENABLED (policy.ts) is false: ONE value switches it on.
 * testnet and regtest share the same Base58 prefixes.
 */
export type OfflineNetwork = "mainnet" | "testnet" | "regtest";
export declare const OFFLINE_NETWORKS: readonly OfflineNetwork[];
export declare function isOfflineNetwork(v: unknown): v is OfflineNetwork;
/** The ONE place that decides whether a network may be used at all. */
export declare function assertNetworkAllowed(network: OfflineNetwork): void;
export declare function netAddressFromPkh(pkh: Uint8Array, network: OfflineNetwork): string;
/** P2PKH script for an address of exactly this network. An address of another network is refused loudly. */
export declare function netScriptFromAddress(address: string, network: OfflineNetwork): Uint8Array;
export declare const hash160Of: (b: Uint8Array) => Uint8Array;
/** Convenience for tests and display code that is testnet-only by construction. Production code passes the network explicitly. */
export declare function addressFromPubKeyHash(pkh: Uint8Array, network?: OfflineNetwork): string;
