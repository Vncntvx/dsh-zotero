/** Versioned record mutations share authorization, preconditions and uncertain-commit settlement. */
import { writeObjectRefusedMessage, ZOTERO_NOT_FOUND, ZoteroError } from '../errors.js'
import { formatRef, libraryPrefix, PERSONAL_LIBRARY } from '../refs.js'
import type { ZoteroDeleteSavedSearchResult, ZoteroWriteCommittedUnverified } from '../types.js'
import type { ZoteroDeleteCollectionResult } from '../types.js'
import type { WriteDomainDeps } from './write-deps.js'
import { readRecordForWrite, requireLibraryVersion, withWriteKey } from './write-domain.js'
import { receiptOfCommitUnknown } from './write-verdicts.js'

interface RecordTarget {
  readonly kind: 'collection' | 'search'
  readonly key: string
  readonly serverId: string
}
type RecordCommit =
  | { readonly status: 'acknowledged'; readonly libraryVersion: number }
  | { readonly status: 'unverified'; readonly value: ZoteroWriteCommittedUnverified }

async function mutateRecord(
  deps: WriteDomainDeps,
  target: RecordTarget,
  version: number,
  patch: Readonly<Record<string, unknown>> | undefined,
  signal?: AbortSignal,
  pathOverride?: string,
): Promise<RecordCommit> {
  const path =
    pathOverride ??
    `${libraryPrefix(PERSONAL_LIBRARY)}/${target.kind === 'collection' ? 'collections' : 'searches'}/${target.key}`
  try {
    const result = await withWriteKey(deps, target.serverId, signal, async (apiKey) => {
      const options = {
        serverId: target.serverId,
        apiKey,
        ifUnmodifiedSinceVersion: version,
        signal,
      }
      try {
        const result =
          patch === undefined
            ? await deps.writer.delete(path, options)
            : await deps.writer.patch(path, patch, options)
        if (target.kind === 'search') deps.onSavedSearchesChanged?.()
        return result
      } catch (error) {
        if (target.kind === 'search') deps.onSavedSearchesChanged?.()
        if (patch === undefined && error instanceof ZoteroError && error.code === ZOTERO_NOT_FOUND)
          throw new ZoteroError(
            writeObjectRefusedMessage(
              `The ${target.kind === 'collection' ? 'collection' : 'saved search'} no longer exists.`,
              404,
            ),
            ZOTERO_NOT_FOUND,
            { cause: error },
          )
        throw error
      }
    })
    return { status: 'acknowledged', libraryVersion: result.libraryVersion }
  } catch (error) {
    if (signal?.aborted) throw error
    return { status: 'unverified', value: receiptOfCommitUnknown(error, target) }
  }
}

/** Delete a reviewed collection subtree under Zotero's library-version fence. */
export async function deleteCollectionForWrite(
  deps: WriteDomainDeps,
  target: { readonly key: string; readonly serverId: string; readonly libraryVersion: number },
  signal?: AbortSignal,
): Promise<ZoteroDeleteCollectionResult | ZoteroWriteCommittedUnverified> {
  const outcome = await mutateRecord(
    deps,
    { kind: 'collection', key: target.key, serverId: target.serverId },
    target.libraryVersion,
    undefined,
    signal,
    `${libraryPrefix(PERSONAL_LIBRARY)}/collections?collectionKey=${encodeURIComponent(target.key)}`,
  )
  if (outcome.status === 'unverified') return outcome.value
  return {
    kind: 'deleted',
    ref: formatRef({
      library: PERSONAL_LIBRARY,
      kind: 'collection',
      key: target.key,
      serverId: target.serverId,
    }),
    key: target.key,
    deleted: true,
    libraryVersion: outcome.libraryVersion,
    serverId: target.serverId,
  }
}

export async function patchRecordForWrite(
  deps: WriteDomainDeps,
  target: RecordTarget,
  version: number,
  patch: Readonly<Record<string, unknown>>,
  signal?: AbortSignal,
): Promise<RecordCommit> {
  return await mutateRecord(deps, target, version, patch, signal)
}

export async function deleteRecordForWrite(
  deps: WriteDomainDeps,
  target: RecordTarget,
  signal?: AbortSignal,
  expectedLibraryVersion?: number,
): Promise<ZoteroDeleteSavedSearchResult | ZoteroWriteCommittedUnverified> {
  const read = await readRecordForWrite(deps, target.kind, target.key, target.serverId, signal)
  const pinned = { ...target, serverId: read.serverId }
  const outcome = await mutateRecord(
    deps,
    pinned,
    expectedLibraryVersion ?? requireLibraryVersion(read.libraryVersion),
    undefined,
    signal,
  )
  if (outcome.status === 'unverified') return outcome.value
  return {
    kind: 'deleted',
    ref: formatRef({
      library: PERSONAL_LIBRARY,
      kind: target.kind,
      key: target.key,
      serverId: read.serverId,
    }),
    key: target.key,
    deleted: true,
    libraryVersion: outcome.libraryVersion,
    serverId: read.serverId,
  }
}
