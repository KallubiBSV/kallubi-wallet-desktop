/**
 * Secure random bytes from the platform (Web Crypto). There is deliberately NO fallback:
 * if no secure generator exists, the caller gets an error, never weak randomness.
 */
export declare function randomBytes(n: number): Uint8Array;
