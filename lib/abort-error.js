/**
 * The host-side constructor for a caller cancellation. Every internal host
 * entry — a shared operation, a write approval, a queue slot, an HTTP gate —
 * raises this one identity so a cancelled call is recognized by `code` and by
 * the harness's `AbortError` name, with the caller's reason kept as the cause.
 * @module dsh-zotero/abort-error
 */
import { HarnessError } from '@deepseek-ai/dsh-error';
import { TOOL_ABORTED } from '@deepseek-ai/dsh-tools';
import { TOOL_ABORTED_MESSAGE } from './abort.js';
/**
 * Build the cancellation error for `signal`, or re-raise one that already
 * carries the harness cancellation code. The message is always the harness's
 * canonical text so every cancelled call renders and routes identically; the
 * caller's reason stays visible as the cause.
 * @param signal - the caller cancellation, when one caused this path.
 * @param cause - a lower-level failure to chain when no signal reason exists.
 * @returns the harness cancellation error.
 */
export function abortError(signal, cause) {
    const reason = signal?.reason ?? cause;
    if (reason instanceof HarnessError && reason.code === TOOL_ABORTED)
        return reason;
    const error = new HarnessError(TOOL_ABORTED_MESSAGE, TOOL_ABORTED, reason === undefined ? undefined : { cause: reason });
    error.name = 'AbortError';
    return error;
}
//# sourceMappingURL=abort-error.js.map