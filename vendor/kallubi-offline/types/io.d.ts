/** Reads a small regular UTF-8 text file (size-capped, no devices/FIFOs). */
export declare function readTextFile(path: string, maxBytes: number, what: string): string;
/** Writes every byte of `content` to an already-open file descriptor. */
export declare function writeAll(fd: number, content: string): void;
export interface ExclusiveWriteOptions {
    /** Unix file mode used with O_CREAT (e.g. 0o600 for key files, 0o644 for public files). */
    mode: number;
    /** If true, fsync the file before closing (used for key material). */
    fsync?: boolean;
    existsCode: string;
    existsMessage: string;
    writeCode: string;
    writeMessage: string;
}
/**
 * Creates a NEW file at `path` and writes `content`. Refuses to overwrite or
 * follow an existing path (O_EXCL). Optionally fsyncs before close.
 */
export declare function writeExclusiveFile(path: string, content: string, opts: ExclusiveWriteOptions): void;
/** Writes a NEW public (non-secret) file. Refuses to overwrite an existing path. */
export declare function writeNewFile(path: string, content: string, what: string): void;
