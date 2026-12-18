/**
 * Return a fresh string that shares no backing storage with `text`.
 *
 * V8 slices (`slice`/`substring`/`trim`) keep the parent string's characters
 * alive as long as the excerpt lives; the engine flattens a sliced string into
 * a standalone copy only after enough characters are consumed. An excerpt that
 * enters durable state — a session's tool/result meta, a projection
 * checkpoint, a storage record — would otherwise pin its full-length parent
 * (an entire fulltext body, a whole page's evidence text) for the session's
 * lifetime. Copying code units preserves the exact UTF-16 sequence, including
 * the BOM and unpaired surrogates.
 */
export declare function detachUtf16(text: string): string;
/**
 * Returns the longest prefix up to `limit` UTF-16 code units without splitting
 * a surrogate pair at the end. Lone surrogates elsewhere remain unchanged.
 */
export declare function clipUtf16Prefix(text: string, limit: number): string;
//# sourceMappingURL=utf16.d.ts.map