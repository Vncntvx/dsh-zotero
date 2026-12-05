/**
 * Read-merge-write operations for item tags and collection membership.
 * @module dsh-zotero/local/write-item-lists
 */

import {
  WRITE_CONFLICT_MESSAGE,
  WRITE_LIST_SELECTION_MESSAGE,
  ZOTERO_INVALID_ARGUMENT,
  ZOTERO_WRITE_CONFLICT,
  ZoteroError,
} from '../errors.js'
import { requireWritableRef } from '../refs.js'
import type {
  ZoteroUpdateItemCollectionsRequest,
  ZoteroUpdateItemCollectionsResult,
  ZoteroUpdateItemTagsRequest,
  ZoteroUpdateItemTagsResult,
  ZoteroWriteCommittedUnverified,
} from '../types.js'
import type { WriteDomainDeps } from './write-deps.js'
import { collectionRef } from './write-refs.js'
import {
  collectionState,
  ensureServerId,
  mergeList,
  mergeTagList,
  normalizeCollectionInput,
  normalizeWriteList,
  requireWritableRefAtServer,
  tagState,
  withItemStateWrite,
} from './write-domain.js'
import { receiptOfCommitUnknown } from './write-verdicts.js'

export async function updateItemTags(
  deps: WriteDomainDeps,
  request: ZoteroUpdateItemTagsRequest,
  signal?: AbortSignal,
): Promise<ZoteroUpdateItemTagsResult | ZoteroWriteCommittedUnverified> {
  const localRef = requireWritableRef(request.item, ['item'])
  const add = normalizeWriteList('add', request.add ?? [])
  const remove = normalizeWriteList('remove', request.remove ?? [])
  if (add.length === 0 && remove.length === 0) {
    throw new ZoteroError(WRITE_LIST_SELECTION_MESSAGE, ZOTERO_INVALID_ARGUMENT)
  }
  return await withItemStateWrite(
    deps,
    localRef,
    signal,
    tagState,
    async ({ snapshot, serverId, resultRef, send }) => {
      if (request.expectedVersion !== undefined && request.expectedVersion !== snapshot.version)
        throw new ZoteroError(WRITE_CONFLICT_MESSAGE, ZOTERO_WRITE_CONFLICT)
      const { merged, added, removed, changed } = mergeTagList(snapshot.tags, remove, add)
      if (!changed) {
        return {
          kind: 'applied',
          ref: resultRef,
          version: snapshot.version,
          tags: merged.map((entry) => entry.tag),
          added: [],
          removed: [],
          unchanged: true,
          serverId,
        }
      }
      let libraryVersion: number
      try {
        ;({ libraryVersion } = await send({ tags: merged }))
      } catch (error) {
        return receiptOfCommitUnknown(error, { kind: 'item', key: localRef.key, serverId })
      }
      return {
        kind: 'applied',
        ref: resultRef,
        version: libraryVersion,
        tags: merged.map((entry) => entry.tag),
        added,
        removed,
        unchanged: false,
        libraryVersion,
        serverId,
      }
    },
  )
}

export async function updateItemCollections(
  deps: WriteDomainDeps,
  request: ZoteroUpdateItemCollectionsRequest,
  signal?: AbortSignal,
): Promise<ZoteroUpdateItemCollectionsResult | ZoteroWriteCommittedUnverified> {
  const localRef = requireWritableRef(request.item, ['item'])
  const addInputs = (request.add ?? []).map((value) => normalizeCollectionInput('add', value))
  const removeInputs = (request.remove ?? []).map((value) =>
    normalizeCollectionInput('remove', value),
  )
  if (addInputs.length === 0 && removeInputs.length === 0) {
    throw new ZoteroError(WRITE_LIST_SELECTION_MESSAGE, ZOTERO_INVALID_ARGUMENT)
  }
  const serverId = await ensureServerId(deps, signal)
  const resolved = await deps.resolveCollections([...addInputs, ...removeInputs], signal)
  const addKeys = resolved
    .slice(0, addInputs.length)
    .map((target) => requireWritableRefAtServer(target, ['collection'], serverId).key)
  const removeKeys = resolved
    .slice(addInputs.length)
    .map((target) => requireWritableRefAtServer(target, ['collection'], serverId).key)
  return await withItemStateWrite(
    deps,
    localRef,
    signal,
    collectionState,
    async ({ snapshot, serverId: effectiveServerId, resultRef, send }) => {
      if (request.expectedVersion !== undefined && request.expectedVersion !== snapshot.version)
        throw new ZoteroError(WRITE_CONFLICT_MESSAGE, ZOTERO_WRITE_CONFLICT)
      const { merged, added, removed, changed } = mergeList(
        snapshot.collectionKeys,
        removeKeys,
        addKeys,
      )
      const toRefs = (keys: readonly string[]): string[] =>
        keys.map((key) => collectionRef(key, effectiveServerId))
      if (!changed) {
        return {
          kind: 'applied',
          ref: resultRef,
          version: snapshot.version,
          collections: toRefs(merged),
          added: [],
          removed: [],
          unchanged: true,
          serverId: effectiveServerId,
        }
      }
      let libraryVersion: number
      try {
        ;({ libraryVersion } = await send({ collections: merged }))
      } catch (error) {
        return receiptOfCommitUnknown(error, {
          kind: 'item',
          key: localRef.key,
          serverId: effectiveServerId,
        })
      }
      return {
        kind: 'applied',
        ref: resultRef,
        version: libraryVersion,
        collections: toRefs(merged),
        added: toRefs(added),
        removed: toRefs(removed),
        unchanged: false,
        libraryVersion,
        serverId: effectiveServerId,
      }
    },
  )
}
