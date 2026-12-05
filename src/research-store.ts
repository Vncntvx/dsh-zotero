import { createHash } from 'node:crypto'
import type { Context } from '@deepseek-ai/cordis'
import { defineDomain, domainTable, type Domain } from '@deepseek-ai/dsh-storage-domain'
import { ToolContextUnavailableError } from '@deepseek-ai/dsh-tools'
import { z } from 'zod'
import type { Session } from '@deepseek-ai/dsh-session'
import { researchCommit, researchSearchAttempt, researchSource } from './sources/research-model.js'
import type {
  ResearchCommit,
  ResearchSearchAttempt,
  ResearchSource,
} from './sources/research-model.js'
import { ResearchIndex } from './sources/research-index.js'

export type DurableResearchScope = 'workspace' | 'profile'
export type ResearchScope = 'session' | DurableResearchScope
export type ResearchLocation = { readonly scope: ResearchScope; readonly id: string }

const scopeSchema = z.enum(['workspace', 'profile'])
const storedRecord = z.discriminatedUnion('kind', [
  z.strictObject({
    version: z.literal(1),
    scope: scopeSchema,
    scopeId: z.string().min(1).max(256),
    kind: z.literal('commit'),
    id: z.string().min(1).max(512),
    originSessionId: z.string().min(1).max(256),
    seq: z.number().int().nonnegative(),
    hash: z.hash('sha256'),
    value: researchCommit,
  }),
  z.strictObject({
    version: z.literal(1),
    scope: scopeSchema,
    scopeId: z.string().min(1).max(256),
    kind: z.literal('source'),
    id: z.string().min(1).max(512),
    hash: z.hash('sha256'),
    value: researchSource,
  }),
  z.strictObject({
    version: z.literal(1),
    scope: scopeSchema,
    scopeId: z.string().min(1).max(256),
    kind: z.literal('search'),
    id: z.string().min(1).max(512),
    hash: z.hash('sha256'),
    value: researchSearchAttempt,
  }),
])
const storedBatch = z.strictObject({
  version: z.literal(1),
  scope: scopeSchema,
  scopeId: z.string().min(1).max(256),
  kind: z.literal('copy-batch'),
  id: z.string().min(1).max(512),
  hash: z.hash('sha256'),
  records: z.array(storedRecord),
})
const headState = z.strictObject({
  version: z.literal(1),
  scope: scopeSchema,
  scopeId: z.string().min(1).max(256),
  artifactId: z.string().min(1).max(256),
  heads: z.array(z.hash('sha256')).max(16),
})
const researchDomain = defineDomain({
  name: 'zotero_research_artifacts',
  version: 2,
  layout: 'per-record',
  invalidRecords: 'backup-and-skip',
  tables: {
    records: domainTable(storedRecord),
    batches: domainTable(storedBatch),
    // Retained in the v1 domain shape for existing profiles. Heads are rebuilt from the record log.
    heads: domainTable(headState),
  },
})
type ResearchDomain = Domain<typeof researchDomain>
type StoredResearchRecord = z.infer<typeof storedRecord>

function key(...parts: string[]): string {
  return createHash('sha256').update(JSON.stringify(parts)).digest('hex')
}

function stableJson(value: unknown): string {
  return (
    JSON.stringify(value, (_key, item: unknown) =>
      item !== null && typeof item === 'object' && !Array.isArray(item)
        ? Object.fromEntries(Object.entries(item).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)))
        : item,
    ) ?? 'null'
  )
}

function contentHash(value: unknown): string {
  return createHash('sha256').update(stableJson(value)).digest('hex')
}

function recordKey(
  scope: DurableResearchScope,
  scopeId: string,
  kind: 'commit' | 'source' | 'search',
  id: string,
): string {
  return key(scope, scopeId, kind, id)
}

function storedRecordsForCommit(
  scope: DurableResearchScope,
  scopeId: string,
  sessionId: string,
  commit: ResearchCommit,
  index: ResearchIndex,
  seq: number,
): StoredResearchRecord[] {
  const records: StoredResearchRecord[] = []
  const rows = rowsFor(commit, index)
  const sourceIds = new Set(
    rows.flatMap((row) => row.sources?.map(({ sourceId }) => sourceId) ?? []),
  )
  const callIds = new Set<string>()
  for (const sourceId of sourceIds) {
    const source = index.source(sourceId, index.originSessionId(commit.artifactId) ?? sessionId)
    if (source) {
      callIds.add(source.callId)
      const value = { ...source, originSessionId: source.originSessionId ?? sessionId }
      records.push({
        version: 1,
        scope,
        scopeId,
        kind: 'source',
        id: source.id,
        hash: contentHash(value),
        value,
      })
    }
  }
  for (const row of rows)
    if (commit.kind === 'SearchManifest' && typeof row.fields['callId'] === 'string')
      callIds.add(row.fields['callId'])
  for (const callId of callIds) {
    const attempt = index.searches.get(callId)
    if (attempt) {
      const value = { ...attempt, sessionId: attempt.sessionId ?? sessionId }
      records.push({
        version: 1,
        scope,
        scopeId,
        kind: 'search',
        id: attempt.id,
        hash: contentHash(value),
        value,
      })
    }
  }
  const id = `${commit.artifactId}:${commit.revision}`
  records.push({
    version: 1,
    scope,
    scopeId,
    kind: 'commit',
    id,
    originSessionId: sessionId,
    seq,
    hash: contentHash(commit),
    value: commit,
  })
  return records
}

function recordIdentity(record: StoredResearchRecord): string {
  return `${record.kind}:${record.id}`
}

export class ResearchStore {
  private writes: Promise<void> = Promise.resolve()
  private facility?: unknown
  private opening?: Promise<ResearchDomain>
  private readonly domains = new Set<Promise<ResearchDomain>>()
  private closed = false

  constructor(private readonly ctx: Context) {}

  async close(): Promise<void> {
    this.closed = true
    await Promise.all([...this.domains].map(async (opening) => (await opening).close()))
    this.domains.clear()
    this.opening = undefined
    this.facility = undefined
  }

  private async domain(): Promise<ResearchDomain> {
    if (this.closed) throw new ToolContextUnavailableError('Research storage is shutting down.')
    const facility = this.ctx.get('storageDomain')
    if (facility === undefined)
      throw new ToolContextUnavailableError('Cross-session research requires storageDomain.')
    if (this.opening === undefined || this.facility !== facility) {
      this.facility = facility
      const opening = facility.open(researchDomain)
      this.opening = opening
      this.domains.add(opening)
      void opening.catch(() => {
        this.domains.delete(opening)
        if (this.opening === opening) {
          this.opening = undefined
          this.facility = undefined
        }
      })
    }
    return this.opening
  }

  async load(scope: DurableResearchScope, scopeId: string): Promise<ResearchIndex> {
    const domain = await this.domain()
    const records = domain.table('records')
    const batches = domain.table('batches')
    const ownedBatches = [...batches.entries()]
      .map(([, batch]) => batch)
      .filter((batch) => batch.scope === scope && batch.scopeId === scopeId)
    if (ownedBatches.some((batch) => batch.hash !== contentHash(batch.records)))
      throw new ToolContextUnavailableError(
        'Stored research copy batch hash does not match its records.',
      )
    const unique = new Map<string, StoredResearchRecord>()
    for (const record of [
      ...[...records.entries()].map(([, record]) => record),
      ...ownedBatches.flatMap((batch) => batch.records),
    ]) {
      if (record.scope !== scope || record.scopeId !== scopeId) continue
      const identity = recordIdentity(record)
      const previous = unique.get(identity)
      if (
        previous !== undefined &&
        (previous.hash !== record.hash || stableJson(previous.value) !== stableJson(record.value))
      )
        throw new ToolContextUnavailableError(
          'Stored research records conflict across copy batches.',
        )
      unique.set(identity, record)
    }
    const owned = [...unique.values()]
    if (owned.some((record) => record.hash !== contentHash(record.value)))
      throw new ToolContextUnavailableError('Stored research record hash does not match its value.')
    const sources = owned.flatMap((record) =>
      record.kind === 'source' ? [record.value as ResearchSource] : [],
    )
    const searches = owned.flatMap((record) =>
      record.kind === 'search' ? [record.value as ResearchSearchAttempt] : [],
    )
    const pending = owned
      .filter((record) => record.kind === 'commit')
      .sort((left, right) =>
        left.kind === 'commit' && right.kind === 'commit'
          ? left.seq - right.seq || left.value.revision.localeCompare(right.value.revision)
          : 0,
      )
    const index = new ResearchIndex()
    for (const source of sources) index.addSource(source)
    for (const attempt of searches) index.searches.set(attempt.callId, attempt)
    while (pending.length > 0) {
      const ready = pending.filter((record) => {
        const commit = record.value as ResearchCommit
        return (
          commit.parents.every(
            (revision) => index.get(commit.artifactId, revision) !== undefined,
          ) &&
          commit.inputs.every((input) => index.get(input.artifactId, input.revision) !== undefined)
        )
      })
      if (ready.length === 0)
        throw new ToolContextUnavailableError('Stored research ancestry is incomplete or invalid.')
      for (const record of ready) {
        const commit = record.value as ResearchCommit
        index.restore(commit, [], [], record.originSessionId, record.seq, scope)
        pending.splice(pending.indexOf(record), 1)
      }
    }
    return index
  }

  async save(
    scope: DurableResearchScope,
    scopeId: string,
    sessionId: string,
    commit: ResearchCommit,
    index: ResearchIndex,
  ): Promise<void> {
    const writing = this.writes.then(() =>
      this.saveUnlocked(scope, scopeId, sessionId, commit, index),
    )
    this.writes = writing.then(
      () => {},
      () => {},
    )
    await writing
  }

  private async saveUnlocked(
    scope: DurableResearchScope,
    scopeId: string,
    sessionId: string,
    commit: ResearchCommit,
    index: ResearchIndex,
  ): Promise<void> {
    const domain = await this.domain()
    const records = domain.table('records')
    const batches = domain.table('batches')
    const stored = [
      ...[...records.entries()].map(([, record]) => record),
      ...[...batches.entries()].flatMap(([, batch]) => batch.records),
    ].filter((record) => record.scope === scope && record.scopeId === scopeId)
    const existingById = new Map(stored.map((record) => [recordIdentity(record), record]))
    const putIfAbsent = async (record: StoredResearchRecord) => {
      const identity = recordIdentity(record)
      const existing = existingById.get(identity)
      if (existing !== undefined) {
        if (
          existing.hash !== record.hash ||
          stableJson(existing.value) !== stableJson(record.value)
        )
          throw new ToolContextUnavailableError('Research record ID conflicts with stored content.')
        return
      }
      await records.put(recordKey(scope, scopeId, record.kind, record.id), record)
      existingById.set(identity, record)
    }
    const existingCommits = stored.flatMap((record) => (record.kind === 'commit' ? [record] : []))
    const nextSeq = Math.max(-1, ...existingCommits.map((record) => record.seq)) + 1
    // Persist dependencies first and the revision last. The record log is authoritative, so no
    // post-commit head-marker write can fail after a revision has become visible.
    const saved = storedRecordsForCommit(scope, scopeId, sessionId, commit, index, nextSeq)
    for (const record of saved.filter(({ kind }) => kind !== 'commit')) await putIfAbsent(record)
    const committed = saved.find(({ kind }) => kind === 'commit')
    if (committed) await putIfAbsent(committed)
  }

  async copyArtifact(
    destinationScope: DurableResearchScope,
    destinationId: string,
    sessionId: string,
    artifactId: string,
    revision: string | undefined,
    sourceIndex: ResearchIndex,
  ): Promise<ResearchCommit> {
    const target = sourceIndex.get(artifactId, revision)
    if (target === undefined)
      throw new ToolContextUnavailableError('Research artifact was not found.')
    const writing = this.writes.then(() =>
      this.copyArtifactUnlocked(
        destinationScope,
        destinationId,
        sessionId,
        artifactId,
        target.commit,
        sourceIndex,
      ),
    )
    this.writes = writing.then(
      () => {},
      () => {},
    )
    return await writing
  }

  private async copyArtifactUnlocked(
    destinationScope: DurableResearchScope,
    destinationId: string,
    sessionId: string,
    artifactId: string,
    targetCommit: ResearchCommit,
    sourceIndex: ResearchIndex,
  ): Promise<ResearchCommit> {
    const commits: ResearchCommit[] = []
    const visited = new Set<string>()
    const visit = (id: string, rev: string): void => {
      const key = `${id}:${rev}`
      if (visited.has(key)) return
      const snapshot = sourceIndex.get(id, rev)
      if (snapshot === undefined)
        throw new ToolContextUnavailableError('Research ancestry is incomplete.')
      visited.add(key)
      for (const parent of snapshot.commit.parents) visit(id, parent)
      for (const input of snapshot.commit.inputs) visit(input.artifactId, input.revision)
      commits.push(snapshot.commit)
    }
    visit(artifactId, targetCommit.revision)
    const domain = await this.domain()
    const directRecords = domain.table('records')
    const batches = domain.table('batches')
    const existing = [
      ...[...directRecords.entries()].map(([, record]) => record),
      ...[...batches.entries()].flatMap(([, batch]) => batch.records),
    ].filter((record) => record.scope === destinationScope && record.scopeId === destinationId)
    const existingById = new Map(existing.map((record) => [recordIdentity(record), record]))
    const nextSeq =
      Math.max(
        -1,
        ...existing.flatMap((record) => (record.kind === 'commit' ? [record.seq] : [])),
      ) + 1
    let commitSeq = nextSeq
    const copyRecords = new Map<string, StoredResearchRecord>()
    for (const commit of commits) {
      const origin = sourceIndex.originSessionId(commit.artifactId) ?? sessionId
      for (const record of storedRecordsForCommit(
        destinationScope,
        destinationId,
        origin,
        commit,
        sourceIndex,
        commitSeq,
      )) {
        const identity = recordIdentity(record)
        const prior = existingById.get(identity) ?? copyRecords.get(identity)
        if (prior !== undefined) {
          if (prior.hash !== record.hash || stableJson(prior.value) !== stableJson(record.value))
            throw new ToolContextUnavailableError('Research copy conflicts with stored content.')
          continue
        }
        copyRecords.set(identity, record)
        if (record.kind === 'commit') commitSeq++
      }
    }
    const records = [...copyRecords.values()]
    if (records.length > 0) {
      const id = `${artifactId}:${targetCommit.revision}`
      const batch = {
        version: 1 as const,
        scope: destinationScope,
        scopeId: destinationId,
        kind: 'copy-batch' as const,
        id,
        hash: contentHash(records),
        records,
      }
      const batchKey = key(destinationScope, destinationId, 'batch', id)
      const stored = batches.get(batchKey)
      if (stored !== undefined && stored.hash !== batch.hash)
        throw new ToolContextUnavailableError(
          'Research copy batch ID conflicts with stored content.',
        )
      if (stored === undefined) await batches.put(batchKey, batch)
    }
    return targetCommit
  }
}

function rowsFor(commit: ResearchCommit, index: ResearchIndex) {
  const rows = new Map<string, import('./sources/research-model.js').ResearchRow>()
  for (const parent of commit.parents)
    for (const [id, row] of index.get(commit.artifactId, parent)?.rows ?? []) rows.set(id, row)
  for (const change of commit.changes) {
    if (change.op === 'upsert') rows.set(change.rowId, change.row)
    else rows.delete(change.rowId)
  }
  return [...rows.values()]
}

export async function resolveResearchLocation(
  ctx: Context,
  session: Session,
  scope: ResearchScope,
): Promise<ResearchLocation> {
  if (scope === 'session') return { scope, id: String(session.header.id) }
  if (scope === 'profile') return { scope, id: 'default' }
  const registry = (
    ctx as unknown as {
      get(name: string): unknown
    }
  ).get('workspaceRegistry') as
    { list(): readonly { id: string; sessionIds: readonly unknown[] }[] } | undefined
  const workspace = registry
    ?.list()
    .find(({ sessionIds }) => sessionIds.includes(session.header.id))
  if (workspace === undefined)
    throw new ToolContextUnavailableError('This session is not attached to a Workspace.')
  return { scope, id: workspace.id }
}
