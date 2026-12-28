/**
 * The positive numeric byte limit carried in a host "too large" error's
 * `details`, or undefined when the error has no usable limit.
 *
 * Dependency-free so both the host PDF digest worker and the browser PDF file
 * reader can import it without pulling the wire contract's runtime helpers.
 */
export function tooLargeLimitOf(error) {
    if (typeof error !== 'object' || error === null || !('details' in error))
        return undefined;
    const details = error.details;
    if (typeof details !== 'object' || details === null || !('limit' in details))
        return undefined;
    const limit = details.limit;
    return Number.isSafeInteger(limit) && typeof limit === 'number' && limit > 0 ? limit : undefined;
}
//# sourceMappingURL=too-large-limit.js.map