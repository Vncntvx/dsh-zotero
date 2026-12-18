/** The same normalized diff drives review, submission and content proof. */
import { createHash } from 'node:crypto'
import { stableJson } from '../stable-json.js'
import { citekeyOf } from '../citation-key.js'
import { ZOTERO_UPDATABLE_ITEM_FIELDS } from '../constants.js'
import {
  invalid as invalidArgs,
  writeFieldNotForItemTypeMessage,
  ZOTERO_UNEXPECTED,
  ZOTERO_WRITE_CONFLICT,
  ZoteroError,
} from '../errors.js'
import type {
  ZoteroBatchUpdateItemResult,
  ZoteroMetadataApproval,
  ZoteroScalarEdit,
  ZoteroUpdateItemRequest,
  ZoteroUpdateItemOutcome,
} from '../types.js'
import { assertWritePayload } from '../write-bounds.js'
import { scalarEdit, wireFieldOf } from '../write-item-rules.js'
import { planValue, WRITE_AUTHORIZATION_PLAN_LINE } from '../write-plan.js'
import { WRITE_PLAN_LIBRARY_LINE } from '../write-approval.js'
import { submittedFieldsMatch } from './write-content-proof.js'
import type { WriteDomainDeps } from './write-deps.js'
import {
  ensureServerId,
  readItemForWrite,
  requireWritableRefAtServer,
  tagsOf,
  withItemStateWrite,
} from './write-domain.js'
import { itemRef } from './write-refs.js'
import { fetchItemKeyBatches } from './item-batch.js'
import { proveItemRead } from './write-item-proof.js'
import { PERSONAL_LIBRARY, requireWritableRef } from '../refs.js'
import {
  committedUnverified,
  receiptOfCommitUnknown,
  rethrowAbortAfterDispatch,
} from './write-verdicts.js'

type Data = Record<string, unknown>
export async function metadataRows(
  deps: WriteDomainDeps,
  keys: string[],
  serverId: string,
  signal?: AbortSignal,
) {
  return fetchItemKeyBatches(
    { client: deps.client, limits: { searchConcurrency: 1 } },
    PERSONAL_LIBRARY,
    keys,
    {
      serverId,
      signal,
      requireRevision: true,
      onMissingKey: 'throw',
      what: 'metadata targets',
      mapRow: (row, key) =>
        proveItemRead(row, key, {
          identity: `Wrong metadata target ${key}.`,
          version: `Missing version for ${key}.`,
          itemType: `Missing item type for ${key}.`,
        }),
    },
  )
}
export interface MetadataChange {
  edit?: ZoteroScalarEdit
  ref: string
  before: Data
  fields: Data
  changed: string[]
  cleared: string[]
  membership?: ZoteroBatchUpdateItemResult
  resolved?: string[]
}

export function checkVersion(ref: string, expected: number, actual: unknown): void {
  if (expected !== actual)
    throw new ZoteroError(
      `${ref}: expected item version ${expected}, found ${actual}. No updates sent. Read again and replan.`,
      ZOTERO_WRITE_CONFLICT,
    )
}

function text(data: Data, key: string): string {
  const value = data[key]
  if (value === undefined) return ''
  if (typeof value !== 'string')
    throw new ZoteroError(`Invalid Zotero field: ${key}.`, ZOTERO_UNEXPECTED)
  return value
}

export function assertRegularItem(ref: string, before: Data): void {
  if (before.deleted || ['note', 'attachment', 'annotation'].includes(text(before, 'itemType')))
    invalidArgs(`${ref} must be a live regular item.`)
}

export function metadataChange(
  ref: string,
  before: Data,
  edit: ZoteroScalarEdit | undefined,
  valid: ReadonlySet<string>,
): MetadataChange {
  const fields: Data = {}
  const changed: string[] = [],
    cleared: string[] = []
  const itemType = text(before, 'itemType')
  for (const field of ZOTERO_UPDATABLE_ITEM_FIELDS) {
    const wire = wireFieldOf(field)
    const clear = edit?.clear?.some((name) => name === field)
    const next = clear ? '' : edit?.set?.[field]
    if (next === undefined) continue
    if (!valid.has(wire)) invalidArgs(writeFieldNotForItemTypeMessage(field, itemType))
    if (next === text(before, wire)) continue
    fields[wire] = next
    changed.push(field)
    if (clear) cleared.push(field)
  }
  if (fields.url === '' && !(edit?.set?.title ?? text(before, 'title')).trim())
    invalidArgs('Cannot clear the only URL of an untitled item. Set a title in the same edit.')
  return { ref, before, edit, fields, changed: changed.sort(), cleared: cleared.sort() }
}

// Zotero fromJSON can migrate an Extra line into an absent native field.
export function checkExtra(change: MetadataChange, valid: ReadonlySet<string>): void {
  if (!Object.keys(change.fields).length) return
  const merged = { ...change.before, ...change.fields }
  const normalize = (key: string) => key.replace(/[\s_-]/g, '').toLowerCase()
  const missing = new Set([...valid].filter((key) => !Object.hasOwn(merged, key)).map(normalize))
  for (const line of text(merged, 'extra').split(/\r?\n/)) {
    const match = /^\s*([^:]+):\s*\S/.exec(line)
    if (!match) continue
    const name = normalize(match[1]!)
    if (name === 'type' || missing.has(name))
      invalidArgs(
        `${change.ref}: Zotero may migrate Extra into ${planValue(match[1])}. Review the native field and Extra together.`,
      )
  }
}

function digest(text: string): string {
  return createHash('sha256').update(text).digest('hex')
}

export function approvalOf(serverId: string, changes: MetadataChange[]): ZoteroMetadataApproval {
  return { serverId, fingerprints: changes.map((change) => digest(stableJson(change))) }
}

export function verifyApproval(
  serverId: string,
  changes: MetadataChange[],
  approved?: ZoteroMetadataApproval,
): void {
  if (!approved) return
  const current = approvalOf(serverId, changes)
  const drift = changes.filter((_, i) => current.fingerprints[i] !== approved.fingerprints[i])
  if (
    drift.length ||
    current.serverId !== approved.serverId ||
    approved.fingerprints.length !== changes.length
  ) {
    throw new ZoteroError(
      `Metadata review is stale: ${drift.map((c) => c.ref).join(', ')}. No updates sent. Review again.`,
      ZOTERO_WRITE_CONFLICT,
    )
  }
}

function preview(value: string): string {
  if (!value) return '[empty]'
  const safe = value.replace(/https?:\/\/[^\s<>"']+/gi, (raw) => {
    try {
      const url = new URL(raw)
      if (url.username || url.password || url.search || url.hash)
        return `${url.origin}${url.pathname} [redacted; sha256:${digest(raw)}]`
      return raw
    } catch {
      return '[invalid URL redacted]'
    }
  })
  return planValue(safe)
}

export function metadataPlan(changes: MetadataChange[], batch: boolean): string {
  const lines: string[] = []
  const counts = new Map<string, number>()
  const count = (name: string, n = 1) => counts.set(name, (counts.get(name) ?? 0) + n)
  let modified = 0
  for (const { ref, before, fields, changed, cleared, membership } of changes) {
    lines.push(
      '',
      `- ${planValue(ref)} (${planValue(before.itemType)}, version ${before.version}): ${preview(text(before, 'title'))}`,
    )
    if (!Object.keys(fields).length) {
      lines.push('  - Unchanged')
      continue
    }
    modified++
    for (const field of changed) {
      const wire = field === 'doi' ? 'DOI' : field
      const action = cleared.includes(field) ? 'Clear' : 'Set'
      count(`${action} ${field}`)
      lines.push(
        `  - ${action} ${field}: ${preview(text(before, wire))} -> ${action === 'Clear' ? '[clear]' : preview(text(fields, wire))}`,
      )
      if (field === 'extra' && action === 'Clear') {
        const key = citekeyOf(text(before, 'extra'))
        lines.push(
          `  - Removes all Extra content (citation key, PMID, arXiv ID). Native citation key is not targeted.${key ? ` Extra citation key: ${preview(key)}` : ''}`,
        )
      }
    }
    if (membership)
      for (const key of [
        'addedTags',
        'removedTags',
        'addedCollections',
        'removedCollections',
      ] as const) {
        const values = membership[key]
        if (values.length) {
          count(key, values.length)
          lines.push(`  - ${key}: ${values.map(preview).join(', ')}`)
        }
      }
  }
  const plan = [
    '**Update Zotero metadata**',
    WRITE_PLAN_LIBRARY_LINE,
    `- ${changes.length} items; ${modified} modified; ${changes.length - modified} unchanged; ${modified ? 1 : 0} write requests.`,
    ...Array.from(counts, ([name, n]) => `- ${name}: ${n}`),
    ...lines,
    '',
    batch
      ? 'Batch updates are not atomic. Each object has a separate receipt.'
      : 'Only the listed fields will be submitted.',
    WRITE_AUTHORIZATION_PLAN_LINE,
  ].join('\n')
  if (Buffer.byteLength(plan) > 65536)
    invalidArgs('Review exceeds 64 KiB. Submit fewer edits per plan.')
  return plan
}

/** A sparse echo may lack evidence. A contradiction must never be repaired by a later read. */
export function metadataProof(
  change: MetadataChange,
  data: Data,
): 'complete' | 'missing' | 'contradiction' {
  const expected = { ...change.before, ...change.fields }
  let missing = false
  for (const key of new Set([...Object.keys(expected), ...Object.keys(data)])) {
    if (key === 'version' || key === 'dateModified') continue
    if (!Object.hasOwn(expected, key)) return 'contradiction'
    if (!Object.hasOwn(data, key)) {
      if (expected[key] !== '') missing = true
      continue
    }
    if (key === 'tags') {
      const tags = (row: Data) =>
        tagsOf(row)
          ?.map(({ tag, type }) => JSON.stringify([tag, type ?? 0]))
          .sort()
      const saved = tags(data)
      if (!saved || stableJson(saved) !== stableJson(tags(expected))) return 'contradiction'
    } else if (key === 'collections') {
      if (!submittedFieldsMatch(data, { collections: expected.collections })) return 'contradiction'
    } else if (stableJson(data[key]) !== stableJson(expected[key])) return 'contradiction'
  }
  return missing ? 'missing' : 'complete'
}

async function singleChange(
  deps: WriteDomainDeps,
  request: ZoteroUpdateItemRequest,
  serverId: string,
  before: Data,
  signal?: AbortSignal,
) {
  const ref = itemRef(request.item.key, serverId)
  assertRegularItem(ref, before)
  checkVersion(ref, request.expectedVersion, before.version)
  const valid = await deps.itemTypeFields(text(before, 'itemType'), signal)
  const change = metadataChange(ref, before, scalarEdit(request), valid)
  checkExtra(change, valid)
  assertWritePayload({ ...change.fields, version: request.expectedVersion })
  return change
}

export async function previewMetadata(
  deps: WriteDomainDeps,
  request: ZoteroUpdateItemRequest,
  signal?: AbortSignal,
) {
  scalarEdit(request)
  requireWritableRef(request.item, ['item'])
  if (request.tagChanges !== undefined) invalidArgs('Tag changes are annotation-only.')
  const serverId = await ensureServerId(deps, signal)
  const item = requireWritableRefAtServer(request.item, ['item'], serverId)
  const { before } = await readItemForWrite(deps, item, serverId, (before) => ({ before }), signal)
  const changes = [await singleChange(deps, request, serverId, before, signal)]
  return {
    kind: 'metadata' as const,
    approval: approvalOf(serverId, changes),
    plan: metadataPlan(changes, false),
  }
}

export async function updateMetadata(
  deps: WriteDomainDeps,
  request: ZoteroUpdateItemRequest,
  signal?: AbortSignal,
): Promise<Exclude<ZoteroUpdateItemOutcome, { kind: 'declined' }>> {
  scalarEdit(request)
  return withItemStateWrite(
    deps,
    request.item,
    signal,
    (before) => ({ before }),
    async ({ snapshot, serverId, resultRef, send }) => {
      const change = await singleChange(deps, request, serverId, snapshot.before, signal)
      verifyApproval(serverId, [change], request.approvedMetadata)
      const result = {
        kind: 'applied' as const,
        ref: resultRef,
        serverId,
        changed: change.changed,
        cleared: change.cleared,
      }
      if (!change.changed.length) return { ...result, version: snapshot.version, unchanged: true }
      const target = { kind: 'item' as const, key: request.item.key, serverId }
      let libraryVersion: number
      try {
        ;({ libraryVersion } = await send({ ...change.fields, version: snapshot.version }))
      } catch (error) {
        return receiptOfCommitUnknown(error, target)
      }
      const uncertain = { ...committedUnverified(target), libraryVersion }
      try {
        const saved = await readItemForWrite(
          deps,
          request.item,
          serverId,
          (data) => ({ data }),
          signal,
        )
        if (
          saved.version !== libraryVersion ||
          saved.version <= snapshot.version ||
          metadataProof(change, saved.data) !== 'complete'
        )
          return uncertain
        return { ...result, version: saved.version, libraryVersion, unchanged: false }
      } catch (error) {
        rethrowAbortAfterDispatch(error, signal)
        return uncertain
      }
    },
  )
}
