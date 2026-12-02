/** Resolve a local document's attachment and parent from actual Zotero metadata. */
import type { ZoteroHttpClient } from '../http-client.js'
import { asRecord, asString, isObjectKey } from '../json.js'
import { normalizeSearchItem } from '../normalize-search.js'
import { formatRef, libraryPrefix, parseSupportedRef, refStringFor } from '../refs.js'
import { ZoteroError, ZOTERO_NOT_FOUND, ZOTERO_UNEXPECTED } from '../errors.js'
import type { SupportedLocalLibrary, ZoteroFulltextItem } from '../types.js'
import { assertAttachmentTarget } from './detail.js'
import { assertServerIdMatches, serverIdFromHeaders } from './identity.js'
import { fetchItemKeyBatches, ItemBatchVersionDriftError } from './item-batch.js'
import type { LocalApiLimits } from './limits.js'
import { listingRevision } from './pagination.js'

export interface FulltextIdentity {
  readonly serverId: string | undefined
  readonly attachmentRef: string
  readonly attachmentContentType?: string
  readonly item?: ZoteroFulltextItem
  readonly collectionKeys?: readonly string[]
}

function activeCollections(data: Record<string, unknown> | undefined): string[] {
  if (data?.deleted === true || data?.deleted === 1)
    throw new ZoteroError('The parsed document belongs to a trashed item.', ZOTERO_NOT_FOUND)
  if (data?.collections === undefined) return []
  if (!Array.isArray(data.collections) || !data.collections.every(isObjectKey))
    throw new ZoteroError('Zotero returned invalid collection membership.', ZOTERO_UNEXPECTED)
  return data.collections
}

/** Resolve active attachment rows and their bibliographic parents at one library revision. */
export async function parsedFulltextIdentities(
  deps: { client: ZoteroHttpClient; limits: LocalApiLimits },
  library: SupportedLocalLibrary,
  refs: readonly string[],
  serverId: string,
  signal: AbortSignal,
): Promise<{
  entries: ReadonlyMap<string, FulltextIdentity>
  libraryVersion?: number
  verify: () => Promise<void>
}> {
  const parsedRefs = refs.map((ref) => parseSupportedRef(ref, ['attachment']))
  if (refs.length === 0) return { entries: new Map(), verify: async () => {} }
  const options = {
    serverId,
    signal,
    onMissingKey: 'throw' as const,
    mapRow: asRecord,
    requireRevision: true,
  }
  const attachments = await fetchItemKeyBatches(
    deps,
    library,
    parsedRefs.map(({ key }) => key),
    {
      ...options,
      what: 'parsed attachment metadata',
    },
  )
  if (attachments.libraryVersion === undefined) {
    throw new ZoteroError(
      'Zotero did not identify the version of parsed search attachments.',
      ZOTERO_UNEXPECTED,
    )
  }
  const candidates = new Map<string, { parent?: string; attachment: FulltextIdentity }>()
  for (const ref of parsedRefs) {
    const data = asRecord(attachments.byKey.get(ref.key)?.data)
    if (data === undefined || data.deleted === true || data.deleted === 1) continue
    assertAttachmentTarget(asString(data.itemType) ?? '', ref.key)
    const collectionKeys = activeCollections(data)
    const attachmentRef = formatRef(ref)
    const rawParent = data.parentItem
    const parent =
      rawParent === undefined || rawParent === '' || rawParent === false ? undefined : rawParent
    if (parent !== undefined && (typeof parent !== 'string' || !isObjectKey(parent)))
      throw new ZoteroError(
        'Zotero returned an invalid parent for the fulltext attachment.',
        ZOTERO_UNEXPECTED,
      )
    candidates.set(attachmentRef, {
      parent,
      attachment: {
        serverId,
        attachmentRef,
        collectionKeys,
        attachmentContentType: asString(data.contentType),
      },
    })
  }
  const parentKeys = [...candidates.values()].flatMap(({ parent }) =>
    parent === undefined ? [] : [parent],
  )
  const parents = await fetchItemKeyBatches(deps, library, parentKeys, {
    ...options,
    what: 'parsed attachment parents',
    requiredLibraryVersion: attachments.libraryVersion,
  })
  const result = new Map<string, FulltextIdentity>()
  for (const [ref, { parent, attachment }] of candidates) {
    if (parent === undefined) {
      result.set(ref, attachment)
      continue
    }
    const row = parents.byKey.get(parent)
    const data = asRecord(row?.data)
    if (data === undefined || data.deleted === true || data.deleted === 1) continue
    const itemType = asString(data.itemType)
    if (!itemType || ['attachment', 'note', 'annotation'].includes(itemType))
      throw new ZoteroError(
        'Zotero returned invalid parent metadata for a parsed attachment.',
        ZOTERO_UNEXPECTED,
      )
    const {
      ref: itemRef,
      title,
      creatorSummary,
      year,
      venue,
    } = normalizeSearchItem(row, { library, serverId })
    result.set(ref, {
      ...attachment,
      collectionKeys: activeCollections(data),
      item: {
        ref: itemRef,
        title,
        creatorSummary,
        ...(year === undefined ? {} : { year }),
        ...(venue === undefined ? {} : { venue }),
      },
    })
  }
  return {
    entries: result,
    libraryVersion: attachments.libraryVersion,
    verify: async () => {
      const revision = await listingRevision(
        deps.client,
        `${libraryPrefix(library)}/items`,
        new URLSearchParams(),
        serverId,
        signal,
      )
      if (revision.serverId !== serverId || revision.libraryVersion !== attachments.libraryVersion)
        throw new ItemBatchVersionDriftError('parsed search membership')
    },
  }
}

export async function fulltextIdentityOf(
  client: ZoteroHttpClient,
  attachment: string,
  signal?: AbortSignal,
  activeOnly = false,
): Promise<FulltextIdentity> {
  const ref = parseSupportedRef(attachment, ['attachment'])
  const library = ref.library as SupportedLocalLibrary
  const prefix = libraryPrefix(library)
  const expected = ref.serverId ?? client.serverId
  const { json, headers } = await client.getJson<unknown>(`${prefix}/items/${ref.key}`, undefined, {
    signal,
    serverId: expected,
    sendServerId: false,
  })
  let serverId = serverIdFromHeaders(headers, activeOnly ? undefined : expected)
  if (activeOnly && serverId === undefined)
    throw new ZoteroError('Zotero did not identify the serving database.', ZOTERO_UNEXPECTED)
  assertServerIdMatches(serverId, expected)
  const record = asRecord(json),
    data = asRecord(record?.data)
  if (record?.key !== ref.key)
    throw new ZoteroError(
      'Zotero returned different or invalid fulltext attachment metadata.',
      ZOTERO_UNEXPECTED,
    )
  const itemType = asString(data?.itemType)
  assertAttachmentTarget(itemType ?? '', ref.key)
  const attachmentContentType = asString(data?.contentType)
  const attachmentCollections = activeOnly ? activeCollections(data) : undefined
  const identity = () => ({
    serverId,
    attachmentRef: refStringFor(library, 'attachment', ref.key, serverId),
    ...(attachmentContentType === undefined ? {} : { attachmentContentType }),
  })
  if (data?.parentItem === undefined || data.parentItem === false || data.parentItem === '')
    return { ...identity(), ...(activeOnly ? { collectionKeys: attachmentCollections } : {}) }
  const parent = asString(data.parentItem)
  if (parent === undefined || !isObjectKey(parent))
    throw new ZoteroError(
      'Zotero returned an invalid parent for the fulltext attachment.',
      ZOTERO_UNEXPECTED,
    )
  const { json: parentJson, headers: parentHeaders } = await client.getJson<unknown>(
    `${prefix}/items/${parent}`,
    undefined,
    { signal, serverId, sendServerId: false },
  )
  const parentServerId = serverIdFromHeaders(parentHeaders, activeOnly ? undefined : serverId)
  if (activeOnly && parentServerId === undefined)
    throw new ZoteroError('Zotero did not identify the serving database.', ZOTERO_UNEXPECTED)
  assertServerIdMatches(parentServerId, serverId)
  serverId = parentServerId
  const parentRecord = asRecord(parentJson),
    parentData = asRecord(parentRecord?.data)
  if (
    parentRecord?.key !== parent ||
    !asString(parentData?.itemType) ||
    ['attachment', 'note', 'annotation'].includes(String(parentData?.itemType))
  )
    throw new ZoteroError(
      `Zotero returned invalid parent metadata for ${formatRef(ref)}.`,
      ZOTERO_UNEXPECTED,
    )
  const normalized = normalizeSearchItem(parentJson, { library, serverId })
  return {
    ...identity(),
    ...(activeOnly ? { collectionKeys: activeCollections(parentData) } : {}),
    item: {
      ref: normalized.ref,
      title: normalized.title,
      creatorSummary: normalized.creatorSummary,
      ...(normalized.year === undefined ? {} : { year: normalized.year }),
      ...(normalized.venue === undefined ? {} : { venue: normalized.venue }),
    },
  }
}
