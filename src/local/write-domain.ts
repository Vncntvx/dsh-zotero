/**
 * The core item write domain: item creation/update plus the shared identity,
 * authorization, and versioned-write primitives used by the focused note,
 * collection, list, batch, and maintenance modules. Every write follows the
 * lifecycle the Zotero 10 protocol implies:
 *
 * - the target is always the personal library (`users/0`); a ref naming a
 *   group or a foreign user id is refused before any network happens;
 * - the serving instance id is established (and pinned) before any read or
 *   write, because every write must carry `Zotero-Server-ID`;
 * - the API key comes from {@link WriteAuthorizer}, and a 401 replays the
 *   same request exactly once after a fresh authorization: single-use keys
 *   are consumed at authentication time, so a burned key is forgotten;
 * - tag, collection-membership, and scalar updates are read-merge-write under
 *   an `If-Unmodified-Since-Version` precondition: PATCH replaces arrays
 *   wholesale, so the merged list must be sent whole;
 * - collection and tag deletes carry the library version of their preceding
 *   read; item Trash PATCHes carry each object's version while processing its
 *   complete child graph, so concurrent changes fail closed;
 * - one object per batch means a Zotero refusal surfaces as a typed error,
 *   never as a silently skipped entry in a bucket.
 *
 * There is no retry beyond the re-authorization replay, and a version
 * conflict (412) is reported as `ZOTERO_WRITE_CONFLICT` for the model to
 * re-run: the tool re-reads and reapplies on top of what is there now.
 * Non-idempotent creates (note, item, collection) never retry: an unprovable
 * commit surfaces as `committed-unverified` with `retryable: false`.
 */

import { numericHeader } from './wire.js'
import { ZOTERO_LIBRARY_VERSION_HEADER } from '../constants.js'
import {
  WRITE_IDENTITY_UNSUPPORTED_MESSAGE,
  WRITE_CONFLICT_MESSAGE,
  WRITE_APPROVED_INSTANCE_CHANGED_MESSAGE,
  WRITE_PRECONDITION_READ_LIBRARY_VERSION_MESSAGE,
  WRITE_UNAUTHORIZED_AFTER_AUTH_MESSAGE,
  WRITE_ITEM_TYPE_MISSING_MESSAGE,
  WRITE_LIST_SELECTION_MESSAGE,
  WRITE_VERSION_MISSING_MESSAGE,
  writeObjectStateMissingMessage,
  requireNonBlank,
  ZOTERO_INVALID_ARGUMENT,
  ZOTERO_NOT_FOUND,
  ZOTERO_UNEXPECTED,
  ZOTERO_WRITE_CONFLICT,
  ZOTERO_WRITE_UNAUTHORIZED,
  ZoteroError,
} from '../errors.js'
import { asRecord, asString, isNonNegativeSafeInteger, isObjectKey } from '../json.js'
import {
  formatRef,
  isRefString,
  libraryPrefix,
  parseRef,
  PERSONAL_LIBRARY,
  refStringFor,
  requireSupportedLocalRef,
  requireWritableRef,
} from '../refs.js'
import { assertServerIdMatches, serverIdFromHeaders } from './identity.js'
import {
  normalizeCreator,
  requireCreatableItemType,
  requireTitleOrUrl,
  validateItemUpdateFields,
  wireFieldOf,
} from '../write-item-rules.js'
import { receiptOfCommitUnknown, settleCreate } from './write-verdicts.js'
import { proveItemRead } from './write-item-proof.js'
import { submittedFieldsMatch } from './write-content-proof.js'
import type { ItemSnapshot, WriteDomainDeps } from './write-deps.js'
import type { WriteAuthorizer } from '../write-auth.js'
import {
  type ZoteroCreateItemCommittedOutcome,
  type ZoteroCreateItemRequest,
  type ZoteroObjectRef,
  type ZoteroUpdateItemRequest,
  type ZoteroUpdateItemResult,
  type ZoteroWriteCommittedUnverified,
} from '../types.js'

type ItemTags = readonly { readonly tag: string; readonly type?: number }[]
type ItemStateReader<S> = (data: Record<string, unknown>) => S

export function tagState(data: Record<string, unknown>): { tags: ItemTags } {
  const tags = tagsOf(data)
  if (data.tags === undefined || tags === undefined)
    throw new ZoteroError(writeObjectStateMissingMessage('tags'), ZOTERO_UNEXPECTED)
  return { tags }
}

export function collectionState(data: Record<string, unknown>): {
  collectionKeys: readonly string[]
} {
  if (typeof data.parentItem === 'string' && data.parentItem !== '') {
    throw new ZoteroError(
      'Child items inherit collection membership from their parent; update the parent instead.',
      ZOTERO_INVALID_ARGUMENT,
    )
  }
  const collectionKeys = strictCollectionKeysOf(data)
  if (data.collections === undefined || collectionKeys === undefined)
    throw new ZoteroError(writeObjectStateMissingMessage('collections'), ZOTERO_UNEXPECTED)
  return { collectionKeys }
}

/** True when the error is Zotero refusing the write for a missing or consumed key. */
export function isWriteUnauthorized(error: unknown): boolean {
  return error instanceof ZoteroError && error.code === ZOTERO_WRITE_UNAUTHORIZED
}

/**
 * The one legitimate write replay: authorize, send once; on a 401 forget the
 * key (single-use keys are consumed at authentication, and a stored grant may
 * have been revoked), authorize again, send the identical request once more.
 * A second 401 escalates with the after-authorization guidance; a one-time
 * key is always forgotten once its write settles, consumed either way.
 */
export async function withWriteKey<T>(
  deps: WriteDomainDeps,
  serverId: string,
  signal: AbortSignal | undefined,
  send: (apiKey: string) => Promise<T>,
): Promise<T> {
  const revokeRefusedGrant = async (key: string, refusal: unknown): Promise<void> => {
    try {
      await deps.authorizer.invalidate(serverId, key)
    } catch (storageError) {
      throw new ZoteroError(
        'Zotero rejected the write key (401), and credentials storage could not revoke the rejected grant. Restore credentials storage before authorizing again.',
        ZOTERO_WRITE_UNAUTHORIZED,
        {
          cause: new AggregateError(
            [refusal, storageError],
            'Write authorization refusal and credential revocation failure',
            { cause: refusal },
          ),
        },
      )
    }
  }
  return deps.authorizer.exclusive(signal, async () => {
    const first = await deps.authorizer.keyFor(serverId, signal)
    try {
      return await send(first.key)
    } catch (error) {
      if (!isWriteUnauthorized(error)) throw error
      await revokeRefusedGrant(first.key, error)
      const second = await deps.authorizer.keyFor(serverId, signal)
      try {
        return await send(second.key)
      } catch (retried) {
        if (isWriteUnauthorized(retried)) {
          await revokeRefusedGrant(second.key, retried)
          throw new ZoteroError(WRITE_UNAUTHORIZED_AFTER_AUTH_MESSAGE, ZOTERO_WRITE_UNAUTHORIZED, {
            cause: retried,
          })
        }
        throw retried
      } finally {
        if (second.oneTime) deps.authorizer.forget(second.key)
      }
    } finally {
      if (first.oneTime) deps.authorizer.forget(first.key)
    }
  })
}

/**
 * The instance id every write must carry. The read client remembers it from
 * the latest response; when this process has read nothing yet, one probe of
 * `/api/` establishes it. A build that reports no instance id has no local
 * write protocol to talk to.
 */
export async function ensureServerId(deps: WriteDomainDeps, signal?: AbortSignal): Promise<string> {
  const remembered = deps.client.serverId
  if (remembered !== undefined) return remembered
  await deps.client.get('', undefined, { signal })
  const id = deps.client.serverId
  if (id === undefined) {
    throw new ZoteroError(WRITE_IDENTITY_UNSUPPORTED_MESSAGE, ZOTERO_UNEXPECTED)
  }
  return id
}

/** Refuse a qualified ref that names another Zotero instance before any write. */
export function requireWritableRefAtServer(
  ref: ZoteroObjectRef,
  kinds: readonly ZoteroObjectRef['kind'][],
  serverId: string,
): ZoteroObjectRef {
  const checked = requireWritableRef(ref, kinds)
  assertServerIdMatches(ref.serverId, serverId)
  return checked
}

/** Refuse a qualified ref that names another Zotero instance before citing as relation source. */
export function requireSupportedRefAtServer(
  ref: ZoteroObjectRef,
  kinds: readonly ZoteroObjectRef['kind'][],
  serverId: string,
): ZoteroObjectRef {
  const checked = requireSupportedLocalRef(ref, kinds)
  assertServerIdMatches(ref.serverId, serverId)
  return checked
}

export function normalizeWriteList(name: string, values: readonly string[]): string[] {
  return [...new Set(values.map((value) => requireNonBlank(name, value)))]
}

/** Validate a ref-shaped collection argument locally; names remain live lookups. */
export function normalizeCollectionInput(name: string, value: string): string {
  const collection = requireNonBlank(name, value)
  if (isRefString(collection)) requireWritableRef(parseRef(collection), ['collection'])
  return collection
}

/**
 * Merge string lists: `merged = (existing − remove) ∪ (add − existing)`.
 * Order is existing-first, then genuinely new additions in request order;
 * duplicates collapse. `added`/`removed` name the actual changes, not the
 * request, and `changed` is false exactly when nothing would move.
 */
export function mergeList(
  existing: readonly string[],
  remove: readonly string[],
  add: readonly string[],
): { merged: string[]; added: string[]; removed: string[]; changed: boolean } {
  const existingSet = new Set(existing)
  const removeSet = new Set(remove)
  const remaining = existing.filter((entry) => !removeSet.has(entry))
  const seen = new Set(remaining)
  const merged = [...remaining]
  const added: string[] = []
  for (const entry of add) {
    // (add − existing): an entry already present is not an addition, even when
    // it was also removed; the removal wins for saved entries.
    if (existingSet.has(entry)) continue
    if (seen.has(entry)) continue
    seen.add(entry)
    merged.push(entry)
    added.push(entry)
  }
  const mergedSet = new Set(merged)
  const removed = existing.filter((entry) => !mergedSet.has(entry))
  // Deduplicate the removed report while preserving first-seen order; the
  // existing list itself should hold no duplicates, but a malformed saved
  // state must not report one removal twice.
  const dedupedRemoved = [...new Set(removed)]
  return {
    merged,
    added,
    removed: dedupedRemoved,
    changed: added.length > 0 || dedupedRemoved.length > 0,
  }
}

/**
 * Merge tag entries, preserving each retained tag's type. New tags carry no
 * type; removed tags are gone. Shape mirrors {@link mergeList} for the
 * collection and tag tools to share one semantic.
 */
export function mergeTagList(
  existing: readonly { readonly tag: string; readonly type?: number }[],
  remove: readonly string[],
  add: readonly string[],
): {
  merged: { tag: string; type?: number }[]
  added: string[]
  removed: string[]
  changed: boolean
} {
  const names = existing.map((entry) => entry.tag)
  const { merged, added, removed, changed } = mergeList(names, remove, add)
  const typeOf = new Map(existing.map((entry) => [entry.tag, entry.type] as const))
  return {
    merged: merged.map((tag) => {
      const type = typeOf.get(tag)
      return type === undefined ? { tag } : { tag, type }
    }),
    added,
    removed,
    changed,
  }
}

/**
 * Read one item's write-relevant state, pinning the read to the instance the
 * write will target. Only the operation's reader requires list state;
 * child items legitimately omit collections in Zotero's JSON.
 */
export async function readItemForWrite<S>(
  deps: WriteDomainDeps,
  ref: ZoteroObjectRef,
  serverId: string,
  readState: ItemStateReader<S>,
  signal?: AbortSignal,
): Promise<ItemSnapshot & S> {
  const { json, headers } = await deps.client.getJson<unknown>(
    `${libraryPrefix(PERSONAL_LIBRARY)}/items/${ref.key}`,
    undefined,
    { signal, serverId },
  )
  const { data, version, itemType } = proveItemRead(json, ref.key, {
    version: WRITE_VERSION_MISSING_MESSAGE,
    identity: `Zotero answered the write read with a different item than ${ref.key}; the response cannot be used for this write.`,
    itemType: WRITE_ITEM_TYPE_MISSING_MESSAGE,
  })
  const observedServerId = serverIdFromHeaders(headers)
  assertServerIdMatches(observedServerId, serverId)
  return {
    ...readState(data),
    version,
    itemType,
    serverId: observedServerId ?? serverId,
  }
}

/**
 * Read one collection or saved search under the instance pin and prove the
 * object version its update must carry. Deletes additionally use the library
 * version this same read reports as their precondition, so any concurrent
 * write fails the delete instead of slipping past it.
 */
export async function readRecordForWrite(
  deps: WriteDomainDeps,
  object: 'collection' | 'search',
  key: string,
  serverId: string,
  signal?: AbortSignal,
): Promise<{
  data: Record<string, unknown> | undefined
  version: number
  libraryVersion: number | undefined
  serverId: string
}> {
  const segment = object === 'collection' ? 'collections' : 'searches'
  const { json, headers } = await deps.client.getJson<unknown>(
    `${libraryPrefix(PERSONAL_LIBRARY)}/${segment}/${key}`,
    undefined,
    { signal, serverId },
  )
  const record = asRecord(json)
  const data = asRecord(record?.data)
  const version = isNonNegativeSafeInteger(record?.version) ? record.version : undefined
  if (version === undefined) {
    throw new ZoteroError(WRITE_VERSION_MISSING_MESSAGE, ZOTERO_UNEXPECTED)
  }
  if (asString(record?.key) !== key || asString(data?.key) !== key) {
    throw new ZoteroError(
      `Zotero answered the write read with a different ${object} than ${key}; the response cannot be used for this write.`,
      ZOTERO_UNEXPECTED,
    )
  }
  const observed = serverIdFromHeaders(headers)
  assertServerIdMatches(observed, serverId)
  return {
    data,
    version,
    libraryVersion: numericHeader(headers, ZOTERO_LIBRARY_VERSION_HEADER),
    serverId: observed ?? serverId,
  }
}

/** The delete paths cannot proceed without the library version their read reported. */
export function requireLibraryVersion(libraryVersion: number | undefined): number {
  if (libraryVersion === undefined) {
    throw new ZoteroError(WRITE_PRECONDITION_READ_LIBRARY_VERSION_MESSAGE, ZOTERO_UNEXPECTED)
  }
  return libraryVersion
}

/** Parse a saved tag array strictly; undefined means malformed, absent means empty. */
export function tagsOf(data: Record<string, unknown> | undefined): ItemTags | undefined {
  const raw = data?.tags
  if (raw === undefined) return []
  if (!Array.isArray(raw)) return undefined
  const entries: { tag: string; type?: number }[] = []
  for (const row of raw) {
    const record = asRecord(row)
    const tag = record === undefined ? asString(row) : asString(record.tag)
    if (tag === undefined || tag.trim() === '') return undefined
    const type = record?.type
    if (type !== undefined && !isNonNegativeSafeInteger(type)) return undefined
    entries.push(type === undefined ? { tag } : { tag, type })
  }
  return entries
}

/** Parse a saved collection-key array strictly; undefined means malformed. */
export function strictCollectionKeysOf(
  data: Record<string, unknown> | undefined,
): string[] | undefined {
  const raw = data?.collections
  if (raw === undefined) return []
  if (
    !Array.isArray(raw) ||
    raw.some((entry) => typeof entry !== 'string' || !isObjectKey(entry))
  ) {
    return undefined
  }
  return raw as string[]
}

import { collectionRef, itemRef } from './write-refs.js'
import { updateMetadata } from './write-metadata.js'

/** What one read-merge-write plan receives, and how it sends its patch. */
interface ItemWriteContext<S> {
  /** The item's write-relevant state as read under the pinned instance. */
  readonly snapshot: ItemSnapshot & S
  /** The serving instance id the read was answered under. */
  readonly serverId: string
  /** The provenance-qualified result ref for the outcome. */
  readonly resultRef: string
  /** Send one whole-object PATCH under the read's version precondition. */
  readonly send: (body: Record<string, unknown>) => Promise<{ libraryVersion: number }>
}

/**
 * The read-merge-write scaffold every item update shares: pin the instance,
 * check the ref against it, read the item or list state once, and hand the
 * plan a snapshot plus a `send` that carries the version precondition. The
 * plan owns the merge and the result shaping; an unchanged plan simply never
 * calls `send`.
 */
export async function withItemStateWrite<S, T>(
  deps: WriteDomainDeps,
  item: ZoteroObjectRef,
  signal: AbortSignal | undefined,
  readState: ItemStateReader<S>,
  plan: (context: ItemWriteContext<S>) => Promise<T>,
): Promise<T> {
  const serverId = await ensureServerId(deps, signal)
  const ref = requireWritableRefAtServer(item, ['item', 'annotation'], serverId)
  const snapshot = await readItemForWrite(deps, ref, serverId, readState, signal)
  // The read pins the serving instance and always reports it, so the write
  // carries the identity the item was actually read under.
  const send = (body: Record<string, unknown>): Promise<{ libraryVersion: number }> =>
    withWriteKey(
      deps,
      snapshot.serverId,
      signal,
      async (apiKey) =>
        await deps.writer.patch(`${libraryPrefix(PERSONAL_LIBRARY)}/items/${ref.key}`, body, {
          serverId: snapshot.serverId,
          apiKey,
          ifUnmodifiedSinceVersion: snapshot.version,
          signal,
        }),
    )
  return await plan({
    snapshot,
    serverId: snapshot.serverId,
    resultRef: refStringFor(PERSONAL_LIBRARY, ref.kind, ref.key, snapshot.serverId),
    send,
  })
}

export interface CheckedCreateItem {
  readonly itemType: string
  readonly title: string | undefined
  readonly url: string | undefined
  readonly date: string | undefined
  readonly doi: string | undefined
  readonly abstractNote: string | undefined
  readonly publicationTitle: string | undefined
  readonly creators: ReturnType<typeof normalizeCreator>[] | undefined
  readonly tags: string[]
  readonly colInputs: string[]
}

interface CreateItemFieldsInput {
  readonly itemType: string
  readonly title?: string
  readonly url?: string
  readonly date?: string
  readonly doi?: string
  readonly abstractNote?: string
  readonly publicationTitle?: string
  readonly creators?: readonly Parameters<typeof normalizeCreator>[0][]
  readonly tags?: readonly string[]
  readonly collections?: readonly (string | ZoteroObjectRef)[]
}

export function normalizeCreateFields(
  raw: CreateItemFieldsInput,
  labels: { readonly collections: string },
): CheckedCreateItem {
  const itemType = requireCreatableItemType(requireNonBlank('itemType', raw.itemType))
  const title = raw.title?.trim() ?? ''
  const url = raw.url?.trim() ?? ''
  requireTitleOrUrl(title, url)
  const tags = normalizeWriteList('tags', raw.tags ?? [])
  const colInputs = (raw.collections ?? []).map((collection) =>
    typeof collection === 'string'
      ? normalizeCollectionInput(labels.collections, collection)
      : formatRef(collection),
  )
  const creators = (raw.creators ?? []).map((creator, index) => normalizeCreator(creator, index))
  return {
    itemType,
    title: title !== '' ? title : undefined,
    url: url !== '' ? url : undefined,
    date: raw.date?.trim() || undefined,
    doi: raw.doi?.trim() || undefined,
    abstractNote: raw.abstractNote?.trim() || undefined,
    publicationTitle: raw.publicationTitle?.trim() || undefined,
    creators: creators.length > 0 ? creators : undefined,
    tags,
    colInputs,
  }
}

export function createWireEntry(
  checked: CheckedCreateItem,
  collectionKeys: readonly string[],
): Record<string, unknown> {
  return {
    itemType: checked.itemType,
    ...(checked.title !== undefined ? { title: checked.title } : {}),
    ...(checked.url !== undefined ? { url: checked.url } : {}),
    ...(checked.date !== undefined ? { date: checked.date } : {}),
    ...(checked.doi !== undefined ? { DOI: checked.doi } : {}),
    ...(checked.abstractNote !== undefined ? { abstractNote: checked.abstractNote } : {}),
    ...(checked.publicationTitle !== undefined
      ? { publicationTitle: checked.publicationTitle }
      : {}),
    ...(checked.creators !== undefined ? { creators: checked.creators } : {}),
    ...(checked.tags.length > 0 ? { tags: checked.tags.map((tag) => ({ tag })) } : {}),
    ...(collectionKeys.length > 0 ? { collections: collectionKeys } : {}),
  }
}

/**
 * Create a bibliographic item from the closed field set. No BibTeX/CSL-JSON
 * channel exists: `POST /items` only accepts Zotero item JSON, so the entry
 * is assembled field-by-field and anything outside the set never leaves this
 * module.
 */
export async function createItem(
  deps: WriteDomainDeps,
  request: ZoteroCreateItemRequest,
  signal?: AbortSignal,
): Promise<ZoteroCreateItemCommittedOutcome> {
  const checked = normalizeCreateFields(request, { collections: 'collection' })
  const serverId = await ensureServerId(deps, signal)
  const collectionRefs =
    checked.colInputs.length > 0 ? await deps.resolveCollections(checked.colInputs, signal) : []
  for (const ref of collectionRefs) requireWritableRefAtServer(ref, ['collection'], serverId)
  const entry = createWireEntry(
    checked,
    collectionRefs.map((ref) => ref.key),
  )
  return await withWriteKey(deps, serverId, signal, async (apiKey) => {
    const proven = (
      data: Record<string, unknown>,
    ):
      | { savedTitle: string | undefined; savedTags: string[]; savedCollections: string[] }
      | undefined => {
      if (!submittedFieldsMatch(data, entry)) return undefined
      const savedTags = tagsOf(data)
      const savedCollections = strictCollectionKeysOf(data)
      if (savedTags === undefined || savedCollections === undefined) return undefined
      return {
        savedTitle: asString(data.title),
        savedTags: savedTags.map((entry) => entry.tag),
        savedCollections: savedCollections.map((key) => collectionRef(key, serverId)),
      }
    }
    const settled = await settleCreate(
      deps,
      {
        path: `${libraryPrefix(PERSONAL_LIBRARY)}/items`,
        entry,
        serverId,
        apiKey,
        signal,
        kind: 'item',
      },
      proven,
    )
    if (settled.status === 'unverified') return settled.result
    const { key, version, payload } = settled.entry
    return {
      kind: 'applied',
      ref: itemRef(key, serverId),
      key,
      version,
      itemType: checked.itemType,
      // Saved state comes only from the echo. An echo that names no title
      // reports none: filling it from the request would claim a save the
      // response did not prove (the note-create rule, applied here too).
      ...(payload.savedTitle !== undefined ? { title: payload.savedTitle } : {}),
      tags: payload.savedTags,
      collections: payload.savedCollections,
      libraryVersion: settled.entry.libraryVersion,
      serverId,
    }
  })
}

export function annotationWriteState(data: Record<string, unknown>) {
  return {
    annotationType: data.annotationType,
    parentItem: asString(data.parentItem),
    deleted: data.deleted === true || data.deleted === 1,
  }
}

/**
 * Compare the instance an approval was granted against with the instance that
 * now serves the target. Object keys are unique per instance, so the same key
 * names a different object after a switch: the approved target no longer
 * exists, and the write would land on something the user never reviewed.
 */
export function assertApprovedInstance(
  approvedServerId: string | undefined,
  servingServerId: string,
): void {
  if (approvedServerId !== undefined && approvedServerId !== servingServerId)
    throw new ZoteroError(WRITE_APPROVED_INSTANCE_CHANGED_MESSAGE, ZOTERO_WRITE_CONFLICT)
}

export function assertCurrentTextAnnotation(
  snapshot: ItemSnapshot & ReturnType<typeof annotationWriteState>,
  expectedVersion: number | undefined,
): void {
  if (
    snapshot.itemType !== 'annotation' ||
    (snapshot.annotationType !== 'highlight' && snapshot.annotationType !== 'underline')
  )
    throw new ZoteroError('The target must be a highlight or underline.', ZOTERO_INVALID_ARGUMENT)
  if (snapshot.deleted) throw new ZoteroError('The annotation has been deleted.', ZOTERO_NOT_FOUND)
  if (expectedVersion !== snapshot.version)
    throw new ZoteroError(WRITE_CONFLICT_MESSAGE, ZOTERO_WRITE_CONFLICT)
}

export function normalizeAnnotationTagChanges(
  changes: ZoteroUpdateItemRequest['tagChanges'],
  annotation: boolean,
) {
  if (changes === undefined) return undefined
  if (!annotation)
    throw new ZoteroError(
      'Use zotero_update_item_tags to change item tags.',
      ZOTERO_INVALID_ARGUMENT,
    )
  const add = normalizeWriteList('tagChanges.add', changes.add ?? [])
  const remove = normalizeWriteList('tagChanges.remove', changes.remove ?? [])
  if (add.length === 0 && remove.length === 0)
    throw new ZoteroError(WRITE_LIST_SELECTION_MESSAGE, ZOTERO_INVALID_ARGUMENT)
  return { add, remove }
}

/**
 * Update one item's scalar metadata. Every requested field must belong to the
 * closed set and be valid for the item's own type (checked against the
 * injected `itemTypeFields` reader); the PATCH then carries only wire names
 * under the version precondition. Native annotation tags can share that PATCH.
 */
export async function updateItem(
  deps: WriteDomainDeps,
  request: ZoteroUpdateItemRequest,
  signal?: AbortSignal,
): Promise<ZoteroUpdateItemResult | ZoteroWriteCommittedUnverified> {
  const localRef = requireWritableRef(request.item, ['item', 'annotation'])
  const annotation = localRef.kind === 'annotation'
  const { expectedVersion } = request
  const approvedVersion = request.approvedVersion ?? expectedVersion
  const tagChanges = normalizeAnnotationTagChanges(request.tagChanges, annotation)
  if (!annotation) return updateMetadata(deps, request, signal)
  if (request.clear !== undefined || request.set === undefined)
    throw new ZoteroError(
      'Annotations require set and do not accept clear.',
      ZOTERO_INVALID_ARGUMENT,
    )
  const updates = validateItemUpdateFields(
    request.set,
    annotation,
    expectedVersion,
    tagChanges !== undefined,
  )
  return await withItemStateWrite(
    deps,
    localRef,
    signal,
    (data) => ({
      ...annotationWriteState(data),
      fields: Object.fromEntries(
        updates.map(([field]) => [wireFieldOf(field), data[wireFieldOf(field)]]),
      ),
      ...(tagChanges === undefined ? {} : { tags: data.tags }),
    }),
    async ({ snapshot, serverId, resultRef, send }) => {
      // The approval named one instance and one version. Object keys are unique
      // per instance, so a switch makes the same key a different object: the
      // write would land on a target the user never reviewed.
      assertApprovedInstance(request.approvedServerId, snapshot.serverId)
      assertCurrentTextAnnotation(snapshot, approvedVersion)
      const parentRef =
        snapshot.parentItem === undefined ? undefined : itemRef(snapshot.parentItem, serverId)
      const patch: Record<string, unknown> = {}
      const changed: string[] = []
      for (const [field, value] of updates) {
        const wire = wireFieldOf(field)
        if (snapshot.fields[wire] !== value) {
          patch[wire] = value
          changed.push(field)
        }
      }
      if (tagChanges) {
        const { tags } = tagState({ tags: snapshot.tags })
        const next = mergeTagList(tags, tagChanges.remove, tagChanges.add)
        if (next.changed) {
          patch.tags = next.merged
          changed.push('tags')
        }
      }
      if (changed.length === 0)
        return {
          kind: 'applied',
          ref: resultRef,
          version: snapshot.version,
          changed: [],
          unchanged: true,
          serverId,
        }
      changed.sort()
      let libraryVersion: number
      try {
        ;({ libraryVersion } = await send({ ...patch, version: approvedVersion }))
      } catch (error) {
        return receiptOfCommitUnknown(error, {
          kind: 'annotation',
          key: localRef.key,
          serverId,
          ...(parentRef === undefined ? {} : { parentRef }),
        })
      }
      return {
        kind: 'applied',
        ref: resultRef,
        version: libraryVersion,
        changed,
        libraryVersion,
        ...(parentRef === undefined ? {} : { parentRef }),
        serverId,
      }
    },
  )
}

/**
 * The typed error a write-capability-less provider raises. It is unreachable
 * through the service's capability gate, but the direct-provider contract
 * fails with the same code instead of crashing.
 */
export function writeCapabilityUnavailableMessage(providerId: string): string {
  return `Zotero provider "${providerId}" does not support the write capability.`
}
