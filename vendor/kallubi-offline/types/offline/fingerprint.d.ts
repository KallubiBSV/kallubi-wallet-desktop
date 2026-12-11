/**
 * Human-comparable fingerprint of a 32-byte digest: "AMBER FALCON BRAVE OTTER 4821" (about 45 bits: two
 * adjective/noun pairs and a four-digit number). It is a CHECK against accidents and tampering: compare both
 * screens. Faking a match means searching ~3.5e13 variants (version 2; version 1 had ~22 bits and was grindable
 * in seconds). It is still NOT authentication: for a payment the real protection is the signer's own review of
 * amount and recipient, derived from the raw bytes.
 */
export declare function fingerprintWords(digest: Uint8Array): string;
/** Fingerprint of a payment: commits to the request id and the whole unsigned transaction. */
export declare function paymentFingerprint(requestId: Uint8Array, unsignedTx: Uint8Array): string;
/** Fingerprint of an address set (shown when a signer is paired with a wallet). */
export declare function setFingerprint(deviceId: Uint8Array, pkhs: Uint8Array[]): string;
