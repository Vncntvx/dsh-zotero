/**
 * The host-side constructor for a caller cancellation. Every internal host
 * entry — a shared operation, a write approval, a queue slot, an HTTP gate —
 * raises this one identity so a cancelled call is recognized by `code` and by
 * the harness's `AbortError` name, with the caller's reason kept as the cause.
 * @module dsh-zotero/abort-error
 */
import { HarnessError } from '@deepseek-ai/dsh-error';
/**
 * Build the cancellation error for `signal`, or re-raise one that already
 * carries the harness cancellation code. The message is always the harness's
 * canonical text so every cancelled call renders and routes identically; the
 * caller's reason stays visible as the cause.
 * @param signal - the caller cancellation, when one caused this path.
 * @param cause - a lower-level failure to chain when no signal reason exists.
 * @returns the harness cancellation error.
 */
export declare function abortError(signal?: AbortSignal, cause?: unknown): HarnessError;
//# sourceMappingURL=abort-error.d.ts.map