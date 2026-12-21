/**
 * The library panel's shared data plane: one deduplicating, short-TTL face
 * over the wire reads. Identical in-flight requests collapse into one, and a
 * settled read answers an identical request within its TTL window. The cache
 * is pinned to one Zotero instance: `setInstance` re-keys the cache when the
 * confirmed `serverId` changes, so a restart starts with a fresh cache.
 * `invalidate()` drops the cache and bumps the key generation; the feed calls
 * it on every refresh.
 *
 * Callers may abandon a read. Interest in one shared in-flight request is
 * reference-counted, and the wire call is aborted only when its last waiter
 * leaves: one surface's cleanup never cancels a request another surface is
 * still waiting for, and an abandoned read frees the host instead of running
 * to completion for an answer nobody reads.
 *
 * Only successful reads are cached; a failed or aborted read is not, so a retry
 * re-requests. Settled entries are pruned as they expire and the map is
 * capped, so a long session cannot retain every payload. Writes do not pass
 * through here.
 */

import type { RemoteResult } from '@deepseek-ai/dsh-api-remotes/client'
import type {
  SupportedLocalLibrary,
  ZoteroLibraryBrowseRequestView,
  ZoteroLibraryChildPageRequestView,
  ZoteroLibraryExportRequestView,
  ZoteroLibraryItemRequestView,
  ZoteroLibrarySearchRequestView,
} from '../../../contract.ts'
import type { LibraryPanelWireFace } from './library-feed-types.ts'
import { awaitSharedWaiter } from '../../../race-signal.ts'
import { refFieldsOf } from '../../../ref-grammar.ts'
import { objectIdentity } from './navigation-identity.ts'

/** The wire reads the plane deduplicates. */
type PlaneMethod = 'collectionPath' | 'browse' | 'search' | 'item' | 'childPage' | 'export'

interface ReadScope {
  readonly library?: SupportedLocalLibrary
  readonly refs?: readonly string[]
  readonly listing?: true
}

const personal: SupportedLocalLibrary = { type: 'user', id: 0 }

/** How long a settled read may answer a later identical request. */
const TTL_MS: Record<PlaneMethod, number> = {
  browse: 30_000,
  collectionPath: 0,
  item: 10_000,
  export: 10_000,
  search: 2_000,
  childPage: 2_000,
}

/** The most settled reads the plane retains, regardless of TTL. */
const MAX_SETTLED_ENTRIES = 128

/** One in-flight wire read, shared by every caller asking for the same thing. */
interface Flight {
  /** Aborts the wire call when the last interested caller leaves. */
  readonly controller: AbortController
  readonly logicalKey: string
  readonly scope: ReadScope
  stale: boolean
  /** Cancellable callers still waiting for the answer. */
  cancelWaiters: number
  /**
   * Whether a caller that cannot be cancelled waits for it. Such a caller holds
   * the flight until the wire answers, so it also blocks the abort.
   */
  pinned: boolean
  /** Whether the wire call settled; a settled flight never aborts. */
  readonly isSettled: () => boolean
  readonly promise: Promise<RemoteResult<unknown>>
}

function retireFlight(flight: Flight, abandon: () => void): void {
  if (flight.isSettled() || flight.pinned || flight.cancelWaiters > 0) return
  abandon()
  flight.controller.abort()
  void flight.promise.catch(() => undefined)
}

/**
 * Wait for one shared flight, giving up when the caller's own signal aborts.
 *
 * Interest is reference-counted: a caller that goes away stops waiting, and
 * the wire call aborts only when nobody is left to use its answer. The last
 * waiter rejects with its own abort reason; the shared rejection is kept
 * observed so it is never reported as an unhandled rejection.
 * @param flight - the shared wire read.
 * @param signal - the caller's cancellation, when it has one.
 * @param abandon - called once the flight is aborted, so a later read starts a
 *   fresh wire call instead of joining the abandoned one.
 * @returns the shared result, or a rejection with the caller's abort reason.
 */
function joinFlight<R>(
  flight: Flight,
  signal: AbortSignal | undefined,
  abandon: () => void,
): Promise<RemoteResult<R>> {
  if (signal === undefined) {
    // A caller that cannot be cancelled pins the flight and gets the shared
    // promise itself, so two such callers observe one promise.
    flight.pinned = true
    return flight.promise as Promise<RemoteResult<R>>
  }
  return awaitSharedWaiter(flight.promise as Promise<RemoteResult<R>>, signal, {
    onJoin: () => {
      flight.cancelWaiters += 1
    },
    onLeave: (aborted) => {
      flight.cancelWaiters -= 1
      if (!aborted || flight.isSettled() || flight.pinned || flight.cancelWaiters > 0) return
      retireFlight(flight, abandon)
    },
  })
}

interface LibraryDataPlane extends LibraryPanelWireFace {
  /** Drop every cached read; later requests re-fetch. */
  invalidate: () => void
  invalidateLibrary: (
    library: SupportedLocalLibrary,
    refs?: readonly string[],
    serverId?: string,
  ) => void
  /** Re-key the cache to one Zotero instance; a change clears it. */
  setInstance: (serverId: string | undefined) => void
}

export function createLibraryDataPlane(
  face: LibraryPanelWireFace,
  report?: (event: 'staleFlightAborted' | 'refreshWireOverlap') => void,
): LibraryDataPlane {
  let generation = 0
  let refreshGeneration = 0
  let instance: string | undefined
  const inflight = new Map<string, Flight>()
  const settled = new Map<
    string,
    { at: number; ttlMs: number; result: RemoteResult<unknown>; scope: ReadScope }
  >()
  const abandon = (key: string, flight: Flight): void => {
    if (inflight.get(key) === flight) inflight.delete(key)
    if (flight.stale) report?.('staleFlightAborted')
  }
  const invalidate = (): void => {
    generation += 1
    settled.clear()
    for (const [key, flight] of inflight) {
      flight.stale = true
      retireFlight(flight, () => abandon(key, flight))
    }
  }

  const invalidateLibrary = (
    library: SupportedLocalLibrary,
    refs?: readonly string[],
    serverId?: string,
  ): void => {
    if (serverId !== undefined && instance !== undefined && serverId !== instance) return
    if (
      refs?.length &&
      instance !== undefined &&
      refs.every((ref) => {
        const serverId = refFieldsOf(ref)?.serverId
        return serverId !== undefined && serverId !== instance
      })
    )
      return
    const identities =
      refs === undefined ? undefined : new Set(refs.map((ref) => objectIdentity(ref, instance)))
    const matches = (scope: ReadScope) => {
      if (scope.library?.type === library.type && scope.library.id === library.id) return true
      return (
        scope.refs?.some((ref) => {
          if (identities !== undefined && !scope.listing)
            return identities.has(objectIdentity(ref, instance))
          const fields = refFieldsOf(ref)
          return (
            fields?.libraryType === library.type &&
            Number(fields.libraryId) === library.id &&
            (fields.serverId === undefined ||
              instance === undefined ||
              fields.serverId === instance)
          )
        }) ?? false
      )
    }
    refreshGeneration += 1
    for (const [key, entry] of settled) if (matches(entry.scope)) settled.delete(key)
    for (const [key, flight] of inflight) {
      if (!matches(flight.scope)) continue
      flight.stale = true
      // Existing waiters can settle; new reads must never join this flight.
      inflight.delete(key)
      retireFlight(flight, () => abandon(key, flight))
    }
  }

  const pruneExpired = (now: number): void => {
    for (const [key, entry] of settled) {
      if (now - entry.at >= entry.ttlMs) settled.delete(key)
    }
  }

  const call = <R>(
    method: PlaneMethod,
    request: unknown,
    scope: ReadScope,
    signal: AbortSignal | undefined,
    send: (wire: AbortSignal | undefined) => Promise<RemoteResult<R>>,
  ): Promise<RemoteResult<R>> => {
    if (signal?.aborted === true) return Promise.reject(signal.reason)
    const requestGeneration = generation
    const logicalKey = JSON.stringify([instance, method, request])
    const key = `${requestGeneration}:${logicalKey}`
    const now = Date.now()
    pruneExpired(now)
    const cached = settled.get(key)
    if (cached !== undefined && now - cached.at < cached.ttlMs) {
      return Promise.resolve(cached.result) as Promise<RemoteResult<R>>
    }
    let flight = inflight.get(key)
    if (flight === undefined) {
      if (
        report !== undefined &&
        [...inflight.values()].some(
          (previous) => previous.stale && previous.logicalKey === logicalKey,
        )
      )
        report('refreshWireOverlap')
      const controller = new AbortController()
      // The wire call carries a signal only when the caller that started this
      // flight had one: a flight nobody can cancel must not pretend otherwise,
      // and a read created without one keeps the one-argument call shape.
      const wire = signal === undefined ? undefined : controller.signal
      let done = false
      const promise = send(wire).then(
        (result) => {
          done = true
          if (inflight.get(key) === created) inflight.delete(key)
          // An abandoned read (every caller left) is never cached: its answer
          // belongs to nobody, and a later read must re-request.
          if (
            result.ok &&
            requestGeneration === generation &&
            !created.stale &&
            TTL_MS[method] > 0 &&
            !controller.signal.aborted
          ) {
            const at = Date.now()
            pruneExpired(at)
            settled.set(key, { at, ttlMs: TTL_MS[method], result, scope })
            while (settled.size > MAX_SETTLED_ENTRIES) {
              const oldest = settled.keys().next().value
              if (oldest === undefined) break
              settled.delete(oldest)
            }
          }
          return result as RemoteResult<unknown>
        },
        (cause: unknown) => {
          done = true
          if (inflight.get(key) === created) inflight.delete(key)
          throw cause
        },
      )
      const created: Flight = {
        controller,
        logicalKey,
        scope,
        stale: requestGeneration !== generation,
        cancelWaiters: 0,
        pinned: false,
        isSettled: () => done,
        promise,
      }
      inflight.set(key, created)
      flight = created
    }
    return joinFlight(flight, signal, () => abandon(key, flight))
  }

  return {
    collectionPath: (request, signal) =>
      call('collectionPath', request, { refs: [request.ref], listing: true }, signal, (wire) =>
        wire === undefined ? face.collectionPath(request) : face.collectionPath(request, wire),
      ),
    browse: (request: ZoteroLibraryBrowseRequestView, signal?: AbortSignal) =>
      call(
        'browse',
        request,
        request.kind === 'itemTypes' ? {} : { library: request.library ?? personal },
        signal,
        (wire) => (wire === undefined ? face.browse(request) : face.browse(request, wire)),
      ),
    search: (request: ZoteroLibrarySearchRequestView, signal?: AbortSignal) => {
      const query = { ...request, cacheGeneration: refreshGeneration }
      const scope: ReadScope =
        'refOrName' in request.scope && refFieldsOf(request.scope.refOrName) !== undefined
          ? { refs: [request.scope.refOrName], listing: true }
          : { library: request.library ?? personal }
      return call('search', request, scope, signal, (wire) =>
        wire === undefined ? face.search(query) : face.search(query, wire),
      )
    },
    item: (request: ZoteroLibraryItemRequestView, signal?: AbortSignal) =>
      call('item', request, { refs: [request.ref] }, signal, (wire) =>
        wire === undefined ? face.item(request) : face.item(request, wire),
      ),
    childPage: (request: ZoteroLibraryChildPageRequestView, signal?: AbortSignal) =>
      call('childPage', request, { refs: [request.ref] }, signal, (wire) =>
        wire === undefined ? face.childPage(request) : face.childPage(request, wire),
      ),
    export: (request: ZoteroLibraryExportRequestView, signal?: AbortSignal) =>
      call('export', request, { refs: request.refs }, signal, (wire) =>
        wire === undefined ? face.export(request) : face.export(request, wire),
      ),
    invalidate: () => {
      refreshGeneration += 1
      invalidate()
    },
    invalidateLibrary,
    setInstance: (serverId: string | undefined) => {
      if (serverId === instance) return
      instance = serverId
      refreshGeneration = 0
      invalidate()
    },
  }
}
