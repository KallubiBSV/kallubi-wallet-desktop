/** ASCII only, on purpose: no dependence on TextEncoder/TextDecoder (missing or partial on some JS engines). */
export declare function asciiBytes(s: string): Uint8Array;
export declare function asciiString(b: Uint8Array): string;
