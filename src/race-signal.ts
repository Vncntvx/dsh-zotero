/**
 * The one shared spelling of "this wait can be cut short": race a promise
 * against an abort signal, reject with one cancellation identity, and remove
 * the listener once either side settles.
 *
 * Dependency-free: the scholarly transport's pure module
 * (`network.ts`) must stay clear of node and undici declaration files, so
 * this cannot live beside the rest of the concurrency pool, and the client
 * bundle imports the waiter below from here too.
 * @module dsh-zotero/race-signal
 */

import { TOOL_ABORTED_CODE, TOOL_ABORTED_MESSAGE } from './abort.js'

/** A caller cancellation that stays safe in the client graph (no host imports). */
export class AbortError extends Error {
  readonly code = TOOL_ABORTED_CODE

  constructor(message: string, options?: ErrorOptions) {
    super(message, options)
    this.name = 'AbortError'
  }
}

/**
 * The one cancellation identity for `signal`: keep an error that already
 * carries the harness code, otherwise wrap the caller's reason (or the
 * canonical text) in {@link AbortError}.
 * @param signal - the aborted signal.
 * @returns the cancellation error.
 */
export function abortReason(signal: AbortSignal): AbortError | Error {
  const reason: unknown = signal.reason
  if (
    reason instanceof Error &&
    (reason as Error & { readonly code?: unknown }).code === TOOL_ABORTED_CODE
  )
    return reason
  return new AbortError(
    reason instanceof Error && reason.message !== '' ? reason.message : TOOL_ABORTED_MESSAGE,
    reason === undefined ? undefined : { cause: reason },
  )
}

/**
 * Resolve with `promise`, or reject as soon as `signal` aborts — with the
 * signal's reason wrapped as {@link AbortError}, or the canonical text when it
 * carries none. An undefined signal passes the promise through; an
 * already-aborted signal rejects before the promise is touched.
 */
export async function raceWithSignal<T>(
  promise: PromiseLike<T>,
  signal: AbortSignal | undefined,
): Promise<T> {
  if (signal === undefined) return await promise
  if (signal.aborted) throw abortReason(signal)
  let onAbort: (() => void) | undefined
  const aborted = new Promise<never>((_, reject) => {
    onAbort = () => reject(abortReason(signal))
    signal.addEventListener('abort', onAbort, { once: true })
  })
  try {
    return await Promise.race([promise, aborted])
  } finally {
    if (onAbort !== undefined) signal.removeEventListener('abort', onAbort)
  }
}

/** The caller's bookkeeping hooks around one shared promise. */
interface WaiterHooks {
  /** A caller is about to wait. */
  readonly onJoin?: () => void
  /** The caller left: `aborted` distinguishes its own cancellation from settlement. */
  readonly onLeave?: (aborted: boolean) => void
}

/**
 * Await one shared promise under a caller's signal.
 *
 * The data plane, the semantic vector cache, and the semantic loader share one
 * wire/encoder promise among callers; each caller may leave without cancelling
 * the work another caller still waits for. The wiring owns the join/leave
 * bookkeeping once, and the shared promise is always observed (through the
 * race) so an abandoned flight is never an unhandled rejection. An undefined
 * signal bypasses the hooks: no join is counted.
 * @param done - the shared promise.
 * @param signal - the caller's cancellation; absent means an uncancellable caller.
 * @param hooks - the caller's waiter bookkeeping.
 * @returns the shared value, or a rejection with the caller's abort reason.
 */
export async function awaitSharedWaiter<T>(
  done: Promise<T>,
  signal: AbortSignal | undefined,
  hooks: WaiterHooks = {},
): Promise<T> {
  if (signal === undefined) return await done
  hooks.onJoin?.()
  let left = false
  const leave = (aborted: boolean): void => {
    if (left) return
    left = true
    hooks.onLeave?.(aborted)
  }
  try {
    return await raceWithSignal(done, signal)
  } finally {
    leave(signal.aborted)
  }
}
