import { submittedFieldsMatch } from './write-content-proof.js'
/**
 * Shared proof rules for write results returned by Zotero's batch endpoints.
 */

import {
  WRITE_ABORTED_AFTER_DISPATCH_MESSAGE,
  writeObjectRefusedMessage,
  ZOTERO_INVALID_ARGUMENT,
  ZOTERO_NOT_FOUND,
  ZOTERO_UNEXPECTED,
  ZOTERO_WRITE_CONFLICT,
  ZoteroError,
} from '../errors.js'
import { TOOL_ABORTED } from '@deepseek-ai/dsh-tools'
import { asRecord, asString, isNonNegativeSafeInteger, isObjectKey } from '../json.js'
import type { WriteDomainDeps } from './write-deps.js'
import { collectionRef, itemRef, searchRef } from './write-refs.js'
import { PERSONAL_LIBRARY, refStringFor } from '../refs.js'
import { ZoteroWriteCommitUnknownError } from '../errors.js'
import { type ZoteroBatchWrite, type ZoteroWriteObjectFailure } from '../write-http.js'
import type {
  ZoteroBatchCreateItemResult,
  ZoteroBatchCreateUnverified,
  ZoteroBatchOperationUnverified,
  ZoteroBatchOperationFailure,
  ZoteroWriteCommittedUnverified,
} from '../types.js'

/**
 * The object vocabulary a committed-unverified receipt can name. A `tag`
 * settles a library-wide tag write, which names no object and carries no ref.
 */
type CommittedUnverifiedKind = 'note' | 'item' | 'tag' | 'collection' | 'search' | 'annotation'

export function isWriteReceiptIndex(index: string, length: number): boolean {
  return /^(?:0|[1-9][0-9]*)$/.test(index) && Number(index) < length
}

interface CommittedUnverifiedOptions {
  readonly kind: CommittedUnverifiedKind
  readonly serverId: string
  readonly batch?: ZoteroBatchWrite
  readonly key?: string
  readonly version?: number
  readonly reason?: 'saved-state-unverified' | 'commit-unknown' | 'receipt-unknown'
  /** The graph write's root object, when the uncertain node is a child. */
  readonly parentRef?: string
  /** Refs the same graph write acknowledged before this outcome. */
  readonly completedRefs?: readonly string[]
}

function objectRefusedError(refused: ZoteroWriteObjectFailure): ZoteroError {
  switch (refused.code) {
    case 400:
      return new ZoteroError(
        writeObjectRefusedMessage(refused.message, refused.code),
        ZOTERO_INVALID_ARGUMENT,
      )
    case 404:
      return new ZoteroError(
        writeObjectRefusedMessage(refused.message, refused.code),
        ZOTERO_NOT_FOUND,
      )
    case 412:
      return new ZoteroError(
        writeObjectRefusedMessage(refused.message, refused.code),
        ZOTERO_WRITE_CONFLICT,
      )
    default:
      return new ZoteroError(
        writeObjectRefusedMessage(refused.message, refused.code),
        ZOTERO_UNEXPECTED,
      )
  }
}

export function committedUnverified(
  options: CommittedUnverifiedOptions,
): ZoteroWriteCommittedUnverified {
  const {
    kind,
    batch,
    serverId,
    key,
    version,
    reason = 'saved-state-unverified',
    parentRef,
    completedRefs,
  } = options
  const safeKey = key !== undefined && isObjectKey(key) ? key : undefined
  const ref =
    safeKey === undefined || kind === 'tag'
      ? undefined
      : kind === 'collection'
        ? collectionRef(safeKey, serverId)
        : kind === 'search'
          ? searchRef(safeKey, serverId)
          : kind === 'annotation'
            ? refStringFor(PERSONAL_LIBRARY, 'annotation', safeKey, serverId)
            : itemRef(safeKey, serverId)
  return {
    kind: 'committed-unverified',
    committed: true,
    retryable: false,
    reason,
    ...(safeKey !== undefined
      ? {
          key: safeKey,
          ...(ref !== undefined ? { ref } : {}),
          ...(version !== undefined ? { version } : {}),
        }
      : {}),
    ...(parentRef !== undefined ? { parentRef } : {}),
    // A snapshot, not an alias of the caller's live accumulator: the receipt
    // must keep describing the moment the outcome turned unknown.
    ...(completedRefs !== undefined && completedRefs.length > 0
      ? { completedRefs: [...completedRefs] }
      : {}),
    ...(batch !== undefined ? { libraryVersion: batch.libraryVersion } : {}),
    serverId,
  }
}

/**
 * Settle a commit-unknown as a receipt-unknown verdict, or rethrow anything
 * else. Every versioned-PATCH catch block funnels through here, so the
 * reason and the non-commit-unknown rethrow stay spelled once.
 */
export function receiptOfCommitUnknown(
  error: unknown,
  options: CommittedUnverifiedOptions,
): ZoteroWriteCommittedUnverified {
  if (!(error instanceof ZoteroWriteCommitUnknownError)) throw error
  return committedUnverified({ ...options, reason: options.reason ?? 'receipt-unknown' })
}

/**
 * Rethrow a caller abort observed after a write was dispatched as the canonical
 * commit-unknown error, so the recorded result tells the model to reconcile
 * instead of settling as the pipeline's generic "tool call aborted" result.
 */
export function rethrowAbortAfterDispatch(error: unknown, signal?: AbortSignal): void {
  if (signal?.aborted)
    throw new ZoteroWriteCommitUnknownError(WRITE_ABORTED_AFTER_DISPATCH_MESSAGE, TOOL_ABORTED, {
      cause: error,
    })
}

/** The receipt-unknown shape for one batch operation slot. */
export function batchOperationUnverified(
  op: ZoteroBatchOperationUnverified['op'],
  index: number,
  ref: string,
  serverId: string,
): ZoteroBatchOperationUnverified {
  return { op, index, ref, committed: true, retryable: false, reason: 'receipt-unknown', serverId }
}

async function sendSingleCreate(
  deps: WriteDomainDeps,
  path: string,
  entry: Record<string, unknown>,
  serverId: string,
  apiKey: string,
  signal: AbortSignal | undefined,
  kind: CommittedUnverifiedKind,
): Promise<ZoteroBatchWrite | ZoteroWriteCommittedUnverified> {
  try {
    return await deps.writer.batch(path, [entry], { serverId, apiKey, signal })
  } catch (error) {
    // A caller abort leaves the caller's tool result masked by the
    // pipeline's canonical cancellation, which would hide the commit state
    // behind a plain "aborted". Rethrow instead: the recorded error result
    // carries the commit-unknown wording. A deadline keeps the receipt —
    // its caller is still listening.
    if (signal?.aborted) throw error
    return receiptOfCommitUnknown(error, { kind, serverId, reason: 'commit-unknown' })
  }
}

interface SettledEntry<P> {
  readonly key: string
  readonly version: number
  readonly data: Record<string, unknown>
  readonly libraryVersion: number
  readonly payload: P
}

type CreateSettlement<P> =
  | { status: 'applied'; entry: SettledEntry<P> }
  | { status: 'unverified'; result: ZoteroWriteCommittedUnverified }

/**
 * Send one single-object create and settle what the answer proves.
 *
 * Both failure shapes are settled here so every create path reports them
 * alike: a commit whose outcome is unknown, and a batch that does not prove
 * what it was asked to write, each become a committed-unverified receipt —
 * never a retry. Only a proven entry reaches the caller, which then names
 * the object in its own vocabulary.
 */
export async function settleCreate<P>(
  deps: WriteDomainDeps,
  request: {
    readonly path: string
    readonly entry: Record<string, unknown>
    readonly serverId: string
    readonly apiKey: string
    readonly signal: AbortSignal | undefined
    readonly kind: CommittedUnverifiedKind
  },
  proven: (data: Record<string, unknown>, key: string, version: number) => P | undefined,
): Promise<CreateSettlement<P>> {
  const batch = await sendSingleCreate(
    deps,
    request.path,
    request.entry,
    request.serverId,
    request.apiKey,
    request.signal,
    request.kind,
  )
  if ('kind' in batch) return { status: 'unverified', result: batch }
  return settleSingleEntryBatch(batch, request.kind, request.serverId, proven)
}

function settleSingleEntryBatch<P>(
  batch: ZoteroBatchWrite,
  kind: CommittedUnverifiedKind,
  serverId: string,
  proven: (data: Record<string, unknown>, key: string, version: number) => P | undefined,
):
  | { status: 'applied'; entry: SettledEntry<P> }
  | { status: 'unverified'; result: ZoteroWriteCommittedUnverified } {
  const has = (bucket: Record<string, unknown>, index: string): boolean =>
    Object.hasOwn(bucket, index)
  const hasUnexpectedIndex = (bucket: Record<string, unknown>): boolean =>
    Object.keys(bucket).some((index) => !isWriteReceiptIndex(index, 1))
  const failed = has(batch.failed, '0')
  const successful = has(batch.successful, '0')
  const success = has(batch.success, '0')
  const unchanged = has(batch.unchanged, '0')
  if (
    hasUnexpectedIndex(batch.failed) ||
    hasUnexpectedIndex(batch.successful) ||
    hasUnexpectedIndex(batch.success) ||
    hasUnexpectedIndex(batch.unchanged) ||
    (failed && (successful || success || unchanged)) ||
    (unchanged && (successful || success)) ||
    (!failed && !successful && !success && !unchanged)
  ) {
    return {
      status: 'unverified',
      result: committedUnverified({ kind, batch, serverId, reason: 'commit-unknown' }),
    }
  }
  const refused = batch.failed['0']
  if (refused !== undefined) throw objectRefusedError(refused)
  const written = batch.successful['0']
  const writtenKey = written === undefined ? undefined : asString(written.key)
  const successKey = asString(batch.success['0'])
  const key =
    writtenKey !== undefined && isObjectKey(writtenKey)
      ? writtenKey
      : successKey !== undefined && isObjectKey(successKey)
        ? successKey
        : undefined
  const keyConflict =
    writtenKey !== undefined &&
    successKey !== undefined &&
    isObjectKey(writtenKey) &&
    isObjectKey(successKey) &&
    writtenKey !== successKey
  if (
    (writtenKey !== undefined && !isObjectKey(writtenKey)) ||
    (successKey !== undefined && !isObjectKey(successKey)) ||
    (written !== undefined && writtenKey === undefined) ||
    keyConflict
  ) {
    return {
      status: 'unverified',
      result: committedUnverified({ kind, batch, serverId, key: keyConflict ? undefined : key }),
    }
  }
  if (key === undefined) {
    return { status: 'unverified', result: committedUnverified({ kind, batch, serverId }) }
  }
  const version = isNonNegativeSafeInteger(written?.version) ? written.version : undefined
  if (version === undefined) {
    return { status: 'unverified', result: committedUnverified({ kind, batch, serverId, key }) }
  }
  const data = asRecord(written.data)
  if (data === undefined || data.key !== key || data.version !== version) {
    return {
      status: 'unverified',
      result: committedUnverified({ kind, batch, serverId, key, version }),
    }
  }
  const payload = proven(data, key, version)
  if (payload === undefined) {
    return {
      status: 'unverified',
      result: committedUnverified({ kind, batch, serverId, key, version }),
    }
  }
  return {
    status: 'applied',
    entry: { key, version, data, libraryVersion: batch.libraryVersion, payload },
  }
}

export function batchCreateUnverified(
  index: number,
  reason: ZoteroBatchCreateUnverified['reason'],
  serverId: string,
): ZoteroBatchCreateUnverified {
  return { op: 'create', index, committed: true, retryable: false, reason, serverId }
}

export function settleBatchCreates(
  batch: ZoteroBatchWrite,
  creates: readonly Readonly<Record<string, unknown>>[],
  serverId: string,
  created: ZoteroBatchCreateItemResult[],
  unverified: ZoteroBatchOperationUnverified[],
  failed: ZoteroBatchOperationFailure[],
  kind: 'item' | 'annotation' = 'item',
): void {
  const buckets = [batch.successful, batch.success, batch.failed, batch.unchanged]
  const unexpectedIndex = buckets.some((bucket) =>
    Object.keys(bucket).some((index) => !isWriteReceiptIndex(index, creates.length)),
  )
  const owners = new Map<string, Set<number>>()
  for (let index = 0; index < creates.length; index++) {
    for (const key of [asString(batch.successful[index]?.key), batch.success[index]]) {
      if (key === undefined || !isObjectKey(key)) continue
      const indicesForKey = owners.get(key) ?? new Set<number>()
      indicesForKey.add(index)
      owners.set(key, indicesForKey)
    }
  }
  const at = <T>(bucket: Record<string, T>, index: number): Record<string, T> =>
    Object.hasOwn(bucket, String(index)) ? { '0': bucket[index] } : {}
  for (let index = 0; index < creates.length; index++) {
    const duplicateKey = [asString(batch.successful[index]?.key), batch.success[index]].some(
      (key) => key !== undefined && (owners.get(key)?.size ?? 0) > 1,
    )
    if (unexpectedIndex || duplicateKey) {
      unverified.push(batchCreateUnverified(index, 'commit-unknown', serverId))
      continue
    }
    try {
      const settled = settleSingleEntryBatch(
        {
          successful: at(batch.successful, index),
          success: at(batch.success, index),
          failed: at(batch.failed, index),
          unchanged: at(batch.unchanged, index),
          libraryVersion: batch.libraryVersion,
        },
        kind,
        serverId,
        (data) => {
          const itemType = asString(data.itemType)
          return typeof itemType === 'string' &&
            itemType === creates[index].itemType &&
            submittedFieldsMatch(data, creates[index]!)
            ? { itemType, title: asString(data.title), url: asString(data.url) }
            : undefined
        },
      )
      if (settled.status === 'unverified') {
        const { kind: _kind, ...receipt } = settled.result
        unverified.push({ ...receipt, op: 'create', index })
      } else {
        const { key, version, payload } = settled.entry
        created.push({
          index,
          ref: refStringFor(PERSONAL_LIBRARY, kind, key, serverId),
          key,
          version,
          itemType: payload.itemType,
          ...(payload.title !== undefined ? { title: payload.title } : {}),
          ...(payload.url !== undefined ? { url: payload.url } : {}),
        })
      }
    } catch (error) {
      if (!(error instanceof ZoteroError)) throw error
      failed.push({ op: 'create', index, code: error.code, message: error.message })
    }
  }
}
