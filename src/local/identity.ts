/**
 * Instance-scoped read identity for the local provider.
 *
 * Zotero 10+ stamps every response with a `Zotero-Server-ID`: the identity
 * of the running database instance. Object keys are unique per instance, not
 * globally, so a listing or record served by instance A must never be
 * consumed to answer a read pinned to instance B. After a profile or
 * database switch, same-key objects are different objects.
 *
 * The provider-wide invariant: **all Zotero objects composing one result
 * must come from the same Server-ID.** Reads carry their claimed identity in
 * a {@link LocalReadContext}; caches and helpers honor it, and a cache entry
 * served under a different identity is treated as stale regardless of TTL.
 * @module dsh-zotero/local/identity
 */

import { ZOTERO_SERVER_ID_HEADER } from '../constants.js'
import {
  SERVER_MISMATCH_MESSAGE,
  ZOTERO_SERVER_MISMATCH,
  ZOTERO_UNEXPECTED,
  ZoteroError,
} from '../errors.js'
import type { SupportedLocalLibrary } from '../types.js'
import { asRecord, asString } from '../json.js'

/**
 * Extract the instance id reported by a response header, falling back to a
 * known claim: a build that omits the header leaves a headerless first read
 * unclaimable when the claim is not also stored.
 */
export function serverIdFromHeaders(headers: Headers, fallback?: string): string | undefined {
  return normalizedServerId(headers.get(ZOTERO_SERVER_ID_HEADER)) ?? normalizedServerId(fallback)
}

/** Normalize the identity at both header and persisted-cursor boundaries. */
export function normalizedServerId(value: string | null | undefined): string | undefined {
  return value?.trim() || undefined
}

/** Require a single-object response to identify the key named by its URL. */
export function assertServedObjectKey(payload: unknown, expectedKey: string, what = 'item'): void {
  const record = asRecord(payload)
  if (asString(record?.key) === expectedKey) return
  throw new ZoteroError(
    `Zotero returned a different or invalid ${what} than ${expectedKey}.`,
    ZOTERO_UNEXPECTED,
  )
}

/**
 * Assert a response or qualified ref came from the expected instance.
 * Refuses foreign instance mismatches with `ZOTERO_SERVER_MISMATCH`.
 */
export function assertServerIdMatches(
  observed: string | null | undefined,
  expected: string | null | undefined,
): void {
  // An unqualified read discovers the serving instance; only a caller that
  // carries an explicit claim can be contradicted by the response.
  if (
    expected !== undefined &&
    expected !== null &&
    observed !== undefined &&
    observed !== null &&
    observed !== expected
  ) {
    throw new ZoteroError(SERVER_MISMATCH_MESSAGE, ZOTERO_SERVER_MISMATCH)
  }
}

/**
 * The instance id two responses composing one result agree on.
 *
 * Two reads issued in parallel can be served by different instances across a
 * profile switch, and merging their rows would attribute one instance's data
 * to the other's identity, the very mix this module forbids. A side that
 * reports no id proves nothing and defers to the other; only two ids that
 * disagree are a mismatch.
 * @param first - the first response's `Zotero-Server-ID`, if it reported one.
 * @param second - the second response's `Zotero-Server-ID`, if it reported one.
 * @returns the agreed id, or undefined when neither side reported one.
 */
export function requireAgreedServerId(
  first: string | null | undefined,
  second: string | null | undefined,
): string | undefined {
  if (first !== undefined && first !== null && second !== undefined && second !== null) {
    if (first !== second) {
      throw new ZoteroError(SERVER_MISMATCH_MESSAGE, ZOTERO_SERVER_MISMATCH)
    }
    return first
  }
  return first ?? second ?? undefined
}

/**
 * The library a read targets plus the instance identity it is pinned to.
 * `serverId` is omitted when the caller makes no provenance claim (e.g. a
 * first-page discovery call); present when answering a ref that carries
 * `?server=`, so every object feeding the result provably comes from that
 * instance.
 */
export interface LocalReadContext {
  readonly library: SupportedLocalLibrary
  readonly serverId?: string
}
