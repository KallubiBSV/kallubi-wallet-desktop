import { bytesToHex } from "@noble/hashes/utils.js";
export { bytesToHex };
/** Strict hex decoding: even length, hex digits only, optional size cap (in bytes). */
export declare function hexDecode(value: unknown, what: string, maxBytes?: number): Uint8Array;
export declare function hexDecodeFixed(value: unknown, what: string, length: number): Uint8Array;
export declare function concat(...parts: Uint8Array[]): Uint8Array;
export declare function bytesEqual(a: Uint8Array, b: Uint8Array): boolean;
export declare function reversed(bytes: Uint8Array): Uint8Array;
/** Bounds-checked sequential reader. Every read throws on truncated input. */
export declare class Reader {
    private readonly buf;
    private pos;
    constructor(buf: Uint8Array);
    get remaining(): number;
    bytes(n: number): Uint8Array;
    u32(): number;
    u64(): bigint;
    varint(): number;
}
export declare function u32le(n: number): Uint8Array;
export declare function u64le(value: bigint): Uint8Array;
export declare function varintBytes(n: number): Uint8Array;
