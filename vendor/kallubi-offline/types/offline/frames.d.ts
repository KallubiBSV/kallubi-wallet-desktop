/**
 * Animated / multi-part QR transport. One message is cut into frames; each frame is one QR code.
 *
 *   frame = "KF" | version(1) | session(4) | index(u16 BE) | total(u16 BE) | payload | crc32(4)   → Base45
 *
 * - `session` = first 4 bytes of SHA-256(message): frames of different messages cannot be mixed.
 * - `crc32` catches a misread frame immediately (the message itself carries a stronger checksum).
 * - Frames can be scanned in any order and any number of times.
 */
export declare const FRAME_VERSION = 1;
export declare const DEFAULT_CHUNK_BYTES = 140;
export declare const MAX_FRAMES = 400;
export declare const MAX_MESSAGE_BYTES: number;
export declare function crc32(data: Uint8Array): number;
/** Cuts a message into QR frame strings (Base45). */
export declare function splitIntoFrames(message: Uint8Array, chunkBytes?: number): string[];
export interface ParsedFrame {
    session: string;
    index: number;
    total: number;
    payload: Uint8Array;
}
/** Strict single-frame parser. */
export declare function parseFrame(text: unknown): ParsedFrame;
export interface AssemblerState {
    session: string | null;
    total: number;
    received: number;
    missing: number[];
    complete: boolean;
}
/**
 * Collects frames of ONE message. Rejects mixed sessions, inconsistent sizes and conflicting
 * duplicates; accepts harmless duplicates. When complete, `message()` returns the bytes and the
 * session is verified against the hash of the assembled message.
 */
export declare class FrameAssembler {
    private session;
    private total;
    private chunk;
    private parts;
    private done;
    reset(): void;
    state(): AssemblerState;
    add(text: unknown): AssemblerState;
    private finish;
    message(): Uint8Array;
}
