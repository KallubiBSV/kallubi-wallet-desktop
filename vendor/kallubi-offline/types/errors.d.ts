/**
 * Error type for every failure the tool reports on purpose. Messages must never
 * contain key material or the contents of key files.
 */
export declare class KsError extends Error {
    readonly code: string;
    constructor(code: string, message: string);
}
