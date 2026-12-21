/**
 * Write operations for collection creation, hierarchy, and deletion.
 */

import {
  requireNonBlank,
  writeCollectionNameExistsMessage,
  ZOTERO_INVALID_ARGUMENT,
  ZOTERO_NOT_FOUND,
  ZOTERO_UNEXPECTED,
  ZOTERO_WRITE_CONFLICT,
  ZoteroError,
} from '../errors.js'
import { asRecord, asString, isNonNegativeSafeInteger, isObjectKey } from '../json.js'
import { ZOTERO_LIBRARY_VERSION_HEADER } from '../constants.js'
import { numericHeader } from './wire.js'
import { requireUpdateField } from '../write-item-rules.js'
import { isRefString, libraryPrefix, parseRef, PERSONAL_LIBRARY } from '../refs.js'
import { readAllPages } from './pagination.js'
import type { WriteDomainDeps } from './write-deps.js'
import { collectionRef } from './write-refs.js'
import {
  ensureServerId,
  normalizeCollectionInput,
  readRecordForWrite,
  requireWritableRefAtServer,
  withWriteKey,
} from './write-domain.js'
import {
  deleteCollectionForWrite,
  deleteRecordForWrite,
  patchRecordForWrite,
} from './write-record.js'
import { settleCreate } from './write-verdicts.js'
import type {
  ZoteroCreateCollectionCommittedOutcome,
  ZoteroCreateCollectionRequest,
  ZoteroDeleteCollectionRequest,
  ZoteroDeleteCollectionTarget,
  ZoteroDeleteCollectionResult,
  ZoteroUpdateCollectionRequest,
  ZoteroUpdateCollectionResult,
  ZoteroWriteCommittedUnverified,
} from '../types.js'

async function assertNoSiblingWithName(
  deps: WriteDomainDeps,
  name: string,
  parentKey: string | undefined,
  serverId: string,
  signal?: AbortSignal,
): Promise<void> {
  const listPath =
    parentKey === undefined
      ? `${libraryPrefix(PERSONAL_LIBRARY)}/collections/top`
      : `${libraryPrefix(PERSONAL_LIBRARY)}/collections/${parentKey}/collections`
  await readAllPages(
    deps.client,
    listPath,
    {},
    serverId,
    signal,
    { body: 'the collections listing', page: 'sibling collections' },
    undefined,
    (rows) => {
      for (const row of rows) {
        const record = asRecord(row)
        const key = asString(record?.key)
        const rowName = asString(asRecord(record?.data)?.name)
        if (key === undefined || !isObjectKey(key) || rowName === undefined) {
          throw new ZoteroError(
            'Zotero returned a malformed collection row in the sibling listing',
            ZOTERO_UNEXPECTED,
          )
        }
        if (rowName === name) {
          throw new ZoteroError(writeCollectionNameExistsMessage(name), ZOTERO_INVALID_ARGUMENT)
        }
      }
    },
  )
}

/** Resolve the exact parent and reject an existing sibling without obtaining a write grant. */
export async function prepareCreateCollection(
  deps: WriteDomainDeps,
  request: ZoteroCreateCollectionRequest,
  signal?: AbortSignal,
): Promise<{ name: string; serverId: string; parentKey: string | undefined }> {
  const name = requireNonBlank('name', request.name)
  const parentInput =
    request.parent === undefined ? undefined : normalizeCollectionInput('parent', request.parent)
  const serverId = await ensureServerId(deps, signal)
  const parent =
    parentInput === undefined
      ? undefined
      : requireWritableRefAtServer(
          await deps.resolveCollection(parentInput, signal),
          ['collection'],
          serverId,
        )
  const parentKey = parent?.key
  await assertNoSiblingWithName(deps, name, parentKey, serverId, signal)
  return { name, serverId, parentKey }
}

export async function createCollection(
  deps: WriteDomainDeps,
  request: ZoteroCreateCollectionRequest,
  signal?: AbortSignal,
): Promise<ZoteroCreateCollectionCommittedOutcome> {
  const { name, serverId, parentKey } = await prepareCreateCollection(deps, request, signal)
  if (
    request.approvedServerId !== undefined &&
    (serverId !== request.approvedServerId || parentKey !== request.approvedParentKey)
  )
    throw new ZoteroError(
      'The collection parent or Zotero instance changed after approval. Review the operation again.',
      ZOTERO_WRITE_CONFLICT,
    )
  const entry: Record<string, unknown> = {
    name,
    ...(parentKey !== undefined ? { parentCollection: parentKey } : {}),
  }
  const created = await withWriteKey(deps, serverId, signal, async (apiKey) => {
    const proven = (data: Record<string, unknown>): string | undefined => {
      if (asString(data.name) !== name) return undefined
      const savedParent = asString(data.parentCollection)
      return (parentKey ?? undefined) === (savedParent ?? undefined) ? name : undefined
    }
    const settled = await settleCreate(
      deps,
      {
        path: `${libraryPrefix(PERSONAL_LIBRARY)}/collections`,
        entry,
        serverId,
        apiKey,
        signal,
        kind: 'collection',
      },
      proven,
    )
    if (settled.status === 'unverified') return settled.result
    const { key, version } = settled.entry
    return {
      kind: 'applied' as const,
      ref: collectionRef(key, serverId),
      key,
      version,
      name,
      ...(parentKey !== undefined ? { parentRef: collectionRef(parentKey, serverId) } : {}),
      libraryVersion: settled.entry.libraryVersion,
      serverId,
    }
  })
  if (created.key !== undefined) deps.onCollectionsChanged?.()
  return created
}

export async function deleteCollection(
  deps: WriteDomainDeps,
  request: ZoteroDeleteCollectionRequest,
  signal?: AbortSignal,
): Promise<ZoteroDeleteCollectionResult | ZoteroWriteCommittedUnverified> {
  const input = normalizeCollectionInput('collection', request.collection)
  const target = request.approvedTarget
  if (target === undefined) {
    const serverId = await ensureServerId(deps, signal)
    const ref = isRefString(input)
      ? requireWritableRefAtServer(parseRef(input), ['collection'], serverId)
      : requireWritableRefAtServer(
          await deps.resolveCollection(input, signal),
          ['collection'],
          serverId,
        )
    const result = await deleteRecordForWrite(
      deps,
      { kind: 'collection', key: ref.key, serverId },
      signal,
    )
    if (result.kind === 'deleted') deps.onCollectionsChanged?.()
    return result
  }
  const snapshot = await prepareDeleteCollection(deps, { collection: input }, signal)
  if (JSON.stringify(snapshot) !== JSON.stringify(target))
    throw new ZoteroError(
      'The collection or its descendants changed after approval. Refresh the deletion preview and review it again.',
      ZOTERO_WRITE_CONFLICT,
    )
  const checked = requireWritableRefAtServer(
    parseRef(snapshot.ref),
    ['collection'],
    snapshot.serverId,
  )
  const result = await deleteCollectionForWrite(
    deps,
    { key: checked.key, serverId: snapshot.serverId, libraryVersion: target.libraryVersion },
    signal,
  )
  if (result.kind === 'deleted') deps.onCollectionsChanged?.()
  return result
}

/** Capture the exact collection identity, version, and descendant set for review. */
export async function prepareDeleteCollection(
  deps: WriteDomainDeps,
  request: Pick<ZoteroDeleteCollectionRequest, 'collection'>,
  signal?: AbortSignal,
): Promise<ZoteroDeleteCollectionTarget> {
  const input = normalizeCollectionInput('collection', request.collection)
  const serverId = await ensureServerId(deps, signal)
  const checked = isRefString(input)
    ? requireWritableRefAtServer(parseRef(input), ['collection'], serverId)
    : requireWritableRefAtServer(
        await deps.resolveCollection(input, signal),
        ['collection'],
        serverId,
      )
  const collections = new Map<string, { readonly version: number; readonly parentKey?: string }>()
  let libraryVersion: number | undefined
  await readAllPages(
    deps.client,
    `${libraryPrefix(PERSONAL_LIBRARY)}/collections`,
    {},
    serverId,
    signal,
    { body: 'the collection tree', page: 'collection tree' },
    undefined,
    (rows, headers) => {
      const observedVersion = numericHeader(headers, ZOTERO_LIBRARY_VERSION_HEADER)
      if (observedVersion === undefined)
        throw new ZoteroError(
          'Zotero did not return a library version for the collection tree.',
          ZOTERO_UNEXPECTED,
        )
      if (libraryVersion !== undefined && observedVersion !== libraryVersion)
        throw new ZoteroError('The collection tree changed during preview.', ZOTERO_WRITE_CONFLICT)
      libraryVersion = observedVersion
      for (const value of rows) {
        const row = asRecord(value)
        const data = asRecord(row?.data)
        const key = asString(row?.key)
        const version = isNonNegativeSafeInteger(row?.version) ? row.version : undefined
        const dataKey = asString(data?.key)
        const dataVersion = isNonNegativeSafeInteger(data?.version) ? data.version : version
        const rawParent = data?.parentCollection
        const parentKey =
          rawParent === undefined || rawParent === false || rawParent === ''
            ? undefined
            : typeof rawParent === 'string' && isObjectKey(rawParent)
              ? rawParent
              : null
        if (
          key === undefined ||
          !isObjectKey(key) ||
          dataKey !== key ||
          version === undefined ||
          dataVersion !== version ||
          parentKey === null ||
          collections.has(key)
        ) {
          throw new ZoteroError('Zotero returned an invalid collection tree.', ZOTERO_UNEXPECTED)
        }
        collections.set(key, { version, ...(parentKey === undefined ? {} : { parentKey }) })
      }
    },
  )
  const root = collections.get(checked.key)
  if (root === undefined || libraryVersion === undefined)
    throw new ZoteroError(
      'The target collection is missing from the collection tree.',
      ZOTERO_NOT_FOUND,
    )
  const children = new Map<string, string[]>()
  for (const [key, collection] of collections) {
    if (collection.parentKey === undefined) continue
    const siblings = children.get(collection.parentKey) ?? []
    siblings.push(key)
    children.set(collection.parentKey, siblings)
  }
  const pending = [checked.key]
  const seen = new Set(pending)
  const descendantKeys: string[] = []
  for (let index = 0; index < pending.length; index += 1) {
    for (const key of children.get(pending[index]!) ?? []) {
      if (seen.has(key))
        throw new ZoteroError('Zotero returned a cyclic collection tree.', ZOTERO_UNEXPECTED)
      seen.add(key)
      pending.push(key)
      descendantKeys.push(key)
    }
  }
  const descendants = descendantKeys.map((key) => ({
    ref: collectionRef(key, serverId),
    version: collections.get(key)!.version,
  }))
  descendants.sort((left, right) => left.ref.localeCompare(right.ref))
  return {
    ref: collectionRef(checked.key, serverId),
    serverId,
    version: root.version,
    libraryVersion,
    descendants,
  }
}

export async function updateCollection(
  deps: WriteDomainDeps,
  request: ZoteroUpdateCollectionRequest,
  signal?: AbortSignal,
): Promise<ZoteroUpdateCollectionResult | ZoteroWriteCommittedUnverified> {
  requireUpdateField({ name: request.name, parent: request.parent })
  const name = request.name !== undefined ? requireNonBlank('name', request.name) : undefined
  const serverId = await ensureServerId(deps, signal)
  const ref = requireWritableRefAtServer(request.collection, ['collection'], serverId)
  const { data, version } = await readRecordForWrite(deps, 'collection', ref.key, serverId, signal)
  const previousParentKey = asString(data?.parentCollection)
  const previousParentRef =
    previousParentKey === undefined ? undefined : collectionRef(previousParentKey, serverId)
  const patch: Record<string, unknown> = {}
  if (name !== undefined) patch.name = name
  let nextParentRef: string | undefined
  if (request.parent !== undefined) {
    if (request.parent === null) patch.parentCollection = false
    else {
      const parent = requireWritableRefAtServer(request.parent, ['collection'], serverId)
      patch.parentCollection = parent.key
      nextParentRef = collectionRef(parent.key, serverId)
    }
  }
  const outcome = await patchRecordForWrite(
    deps,
    { kind: 'collection', key: ref.key, serverId },
    version,
    patch,
    signal,
  )
  if (outcome.status === 'unverified')
    return {
      ...outcome.value,
      ...(nextParentRef === undefined ? {} : { parentRef: nextParentRef }),
      ...(previousParentRef === undefined ? {} : { previousParentRef }),
    }
  const { libraryVersion } = outcome
  deps.onCollectionsChanged?.()
  return {
    kind: 'applied',
    ref: collectionRef(ref.key, serverId),
    version: libraryVersion,
    ...(name !== undefined ? { name } : {}),
    ...(nextParentRef === undefined ? {} : { parentRef: nextParentRef }),
    ...(previousParentRef === undefined ? {} : { previousParentRef }),
    libraryVersion,
    serverId,
  }
}
