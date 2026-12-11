/**
 * ONE switch for the whole offline-signing stack (PC signer kallubi-sign, Android wallet, Desktop wallet).
 * While this is `false`, every parser and signer refuses network byte "mainnet".
 * Switched on 2026-12-02 by the maintainer's explicit decision (mainnet PC signer with password-encrypted key).
 * grep for MAINNET_ENABLED to find every place that depends on it.
 */
export declare const MAINNET_ENABLED: boolean;
/** Largest fee the signer accepts in this beta, in satoshis (0.01 coin), on top of the sat/byte rule. */
export declare const BETA_MAX_FEE_SATS = 1000000n;
/** Largest total value (all outputs that are not change) the beta signer signs in one request: 1 coin. */
export declare const BETA_MAX_SEND_SATS = 100000000n;
/**
 * Limits per network. Testnet keeps the beta limits. Mainnet (decision 2026-12-02): NO amount cap (the limit is the
 * total coin supply, so it can never trigger for a valid transaction) but a hard fee cap of 0.001 coin per request,
 * on top of the "10 x normal fee" rule of feepolicy.ts.
 */
export declare const MAINNET_MAX_FEE_SATS = 100000n;
export declare const MAINNET_MAX_SEND_SATS = 2100000000000000n;
export declare function limitsFor(network: "mainnet" | "testnet" | "regtest"): {
    maxFeeSats: bigint;
    maxSendSats: bigint;
};
