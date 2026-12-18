/** Deterministic, read-only refusals precede approval; execution rechecks current state. */
import type { ZoteroUpdateItemRequest, ZoteroWritePreflight } from '../types.js'
import { invalidArgs, ZOTERO_INVALID_ARGUMENT, ZoteroError } from '../errors.js'
import { asString } from '../json.js'
import { planValue } from '../write-plan.js'
import { WRITE_PLAN_LIBRARY_LINE } from '../write-approval.js'
import { validateItemUpdateFields } from '../write-item-rules.js'
import type { WriteDomainDeps } from './write-deps.js'
import { formatRef, PERSONAL_LIBRARY, refStringFor } from '../refs.js'
import { previewMetadata } from './write-metadata.js'
import { previewMetadataBatch } from './write-batch.js'
import { preflightTrashGraphs, trashTargetOf } from './trash-item.js'
import { prepareCreateCollection, prepareDeleteCollection } from './write-collections.js'
import {
  annotationWriteState,
  assertCurrentTextAnnotation,
  collectionState,
  ensureServerId,
  normalizeAnnotationTagChanges,
  readItemForWrite,
  requireWritableRefAtServer,
} from './write-domain.js'

export async function preflightWrite(
  deps: WriteDomainDeps,
  input: ZoteroWritePreflight,
  signal?: AbortSignal,
): Promise<import('../types.js').ZoteroWritePreflightResult> {
  if (input.operation === 'metadata')
    return 'item' in input.request
      ? previewMetadata(deps, input.request, signal)
      : previewMetadataBatch(deps, input.request, signal)
  if (input.operation === 'annotation-update')
    return await previewAnnotationUpdate(deps, input.request, signal)
  if (input.operation === 'createCollection') {
    const target = await prepareCreateCollection(deps, input.request, signal)
    return {
      kind: 'create-collection',
      target: {
        serverId: target.serverId,
        ...(target.parentKey === undefined ? {} : { parentKey: target.parentKey }),
      },
    }
  }
  if (input.operation === 'deleteCollection')
    return {
      kind: 'collection-delete',
      target: await prepareDeleteCollection(deps, input.request, signal),
    }
  if (input.operation === 'deleteItem') {
    const serverId = await ensureServerId(deps, signal)
    const item = requireWritableRefAtServer(input.request.item, ['item'], serverId)
    const graphs = await preflightTrashGraphs(deps.client, [item.key], serverId, signal)
    const graph = await graphs.take(item.key)
    return {
      kind: 'item-delete',
      target: trashTargetOf(formatRef(item), graph, serverId),
    }
  }
  const serverId = await ensureServerId(deps, signal)
  const item = requireWritableRefAtServer(input.request.item, ['item'], serverId)
  if (input.operation === 'updateItemCollections') {
    await readItemForWrite(deps, item, serverId, collectionState, signal)
    return
  }
  const snapshot = await readItemForWrite(deps, item, serverId, () => ({}), signal)
  if (snapshot.itemType !== 'note')
    throw new ZoteroError('The target item is not a Zotero note.', ZOTERO_INVALID_ARGUMENT)
  if (input.operation === 'updateNote')
    return {
      kind: 'note-update',
      target: { ref: formatRef(item), serverId: snapshot.serverId, version: snapshot.version },
    }
}

const ANNOTATION_PLAN_FIELDS = [
  'annotationComment',
  'annotationColor',
  'annotationPageLabel',
  'annotationType',
] as const

async function previewAnnotationUpdate(
  deps: WriteDomainDeps,
  request: ZoteroUpdateItemRequest,
  signal?: AbortSignal,
): Promise<import('../types.js').ZoteroWritePreflightResult> {
  const { expectedVersion } = request
  if (request.clear !== undefined || request.set === undefined)
    throw new ZoteroError(
      'Annotations require set and do not accept clear.',
      ZOTERO_INVALID_ARGUMENT,
    )
  const tagChanges = normalizeAnnotationTagChanges(request.tagChanges, true)
  const updates = validateItemUpdateFields(
    request.set,
    true,
    expectedVersion,
    tagChanges !== undefined,
  )
  const serverId = await ensureServerId(deps, signal)
  const item = requireWritableRefAtServer(request.item, ['annotation'], serverId)
  const snapshot = await readItemForWrite(
    deps,
    item,
    serverId,
    (data) => ({
      ...annotationWriteState(data),
      annotationComment: asString(data.annotationComment),
      annotationColor: asString(data.annotationColor),
      annotationPageLabel: asString(data.annotationPageLabel),
    }),
    signal,
  )
  assertCurrentTextAnnotation(snapshot, expectedVersion)
  const current: Partial<Record<(typeof ANNOTATION_PLAN_FIELDS)[number], string>> = {
    annotationComment: snapshot.annotationComment,
    annotationColor: snapshot.annotationColor,
    annotationPageLabel: snapshot.annotationPageLabel,
    annotationType: asString(snapshot.annotationType),
  }
  // The canonical ref of the approved target: the same key on the instance
  // that served the read, so the plan card names the object the user approved.
  const approvedRef = refStringFor(PERSONAL_LIBRARY, 'annotation', item.key, snapshot.serverId)
  const lines = [
    '**Update a Zotero item**',
    WRITE_PLAN_LIBRARY_LINE,
    `- Item: ${planValue(approvedRef)}`,
    `- Zotero instance: ${planValue(snapshot.serverId)}`,
    `- Expected version: ${expectedVersion}`,
  ]
  for (const [field, value] of updates) {
    const fieldName = field as (typeof ANNOTATION_PLAN_FIELDS)[number]
    const raw = current[fieldName] ?? ''
    const before = field === 'annotationColor' ? raw.toLowerCase() : raw
    lines.push(
      before === value
        ? `- ${field}: ${planValue(before || '[empty]')} (unchanged)`
        : `- ${field}: ${planValue(before || '[empty]')} -> ${planValue(value)}`,
    )
  }
  for (const tag of tagChanges?.add ?? []) lines.push(`- Add tag: ${planValue(tag)}`)
  for (const tag of tagChanges?.remove ?? []) lines.push(`- Remove tag: ${planValue(tag)}`)
  lines.push(
    'Each field must be valid for the item type; an invalid field refuses the write before any PATCH.',
  )
  const plan = lines.join('\n')
  if (Buffer.byteLength(plan) > 65536)
    invalidArgs('Review exceeds 64 KiB. Submit fewer edits per plan.')
  return {
    kind: 'annotation-update',
    target: {
      ref: approvedRef,
      serverId: snapshot.serverId,
      version: snapshot.version,
      current: {
        ...(current.annotationComment === undefined
          ? {}
          : { annotationComment: current.annotationComment }),
        ...(current.annotationColor === undefined
          ? {}
          : { annotationColor: current.annotationColor }),
        ...(current.annotationPageLabel === undefined
          ? {}
          : { annotationPageLabel: current.annotationPageLabel }),
        ...(current.annotationType === undefined ? {} : { annotationType: current.annotationType }),
      },
    },
    plan,
  }
}
