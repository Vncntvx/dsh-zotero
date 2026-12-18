/**
 * The positive numeric byte limit carried in a host "too large" error's
 * `details`, or undefined when the error has no usable limit.
 *
 * Dependency-free so both the host PDF digest worker and the browser PDF file
 * reader can import it without pulling the wire contract's runtime helpers.
 */
export declare function tooLargeLimitOf(error: unknown): number | undefined;
//# sourceMappingURL=too-large-limit.d.ts.map