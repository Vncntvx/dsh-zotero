import { createHash } from 'node:crypto'
import { stableJson } from './stable-json.js'
import type { Context } from '@deepseek-ai/cordis'
import { defineDomain, domainTable, type Domain } from '@deepseek-ai/dsh-storage-domain'
import { ToolContextUnavailableError } from '@deepseek-ai/dsh-tools'
import { z } from 'zod'
import type { Session } from '@deepseek-ai/dsh-session'
import type {} from '@deepseek-ai/dsh-workspace'
import {
  researchCommit,
  researchSearchAttempt,
  researchSource,
  researchRevisionOrigin,
  researchStatus,
} from './sources/research-model.js'
import type {
  ResearchCommit,
  ResearchEvent,
  ResearchHistory,
  ResearchRevisionOrigin,
} from './sources/research-model.js'
import { ResearchIndex } from './sources/research-index.js'

export type DurableResearchScope = 'workspace' | 'profile'
export type ResearchScope = 'session' | DurableResearchScope
export type ResearchLocation = { readonly scope: ResearchScope; readonly id: string }

const scopeSchema = z.enum(['workspace', 'profile'])
const INDEX_PAGE_SIZE = 64
const storedRecord = z.discriminatedUnion('kind', [
  z.strictObject({
    version: z.literal(1),
    scope: scopeSchema,
    scopeId: z.string().min(1).max(256),
    kind: z.literal('commit'),
    id: z.string().min(1).max(512),
    originSessionId: z.string().min(1).max(256).optional(),
    origin: researchRevisionOrigin.optional(),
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
const scopeIndex = z.strictObject({
  version: z.literal(1),
  scope: scopeSchema,
  scopeId: z.string().min(1).max(256),
  nextSeq: z.number().int().nonnegative(),
  revision: z.number().int().nonnegative(),
  artifactCount: z.number().int().nonnegative(),
})
const artifactIndex = z.strictObject({
  version: z.literal(1),
  scope: scopeSchema,
  scopeId: z.string().min(1).max(256),
  artifactId: z.string().min(1).max(256),
  revisionCount: z.number().int().nonnegative(),
  heads: z.array(z.hash('sha256')).max(16),
})
const artifactPage = z.strictObject({
  version: z.literal(1),
  scope: scopeSchema,
  scopeId: z.string().min(1).max(256),
  page: z.number().int().nonnegative(),
  artifactIds: z.array(z.string().min(1).max(256)).max(INDEX_PAGE_SIZE),
})
const historyEntry = z.strictObject({
  id: z.string().min(1).max(512),
  revision: z.hash('sha256'),
  seq: z.number().int().nonnegative(),
  status: researchStatus,
  parents: z.array(z.hash('sha256')).max(16),
  gaps: z.array(z.string()).max(20),
})
const historyPage = z.strictObject({
  version: z.literal(1),
  scope: scopeSchema,
  scopeId: z.string().min(1).max(256),
  artifactId: z.string().min(1).max(256),
  page: z.number().int().nonnegative(),
  entries: z.array(historyEntry).max(INDEX_PAGE_SIZE),
})
const legacyBatch = z.strictObject({
  version: z.literal(1),
  scope: scopeSchema,
  scopeId: z.string().min(1).max(256),
  kind: z.literal('copy-batch'),
  id: z.string().min(1).max(512),
  hash: z.hash('sha256'),
  records: z.array(storedRecord),
})
const indexWrite = z.discriminatedUnion('table', [
  z.strictObject({ table: z.literal('records'), key: z.string(), value: storedRecord }),
  z.strictObject({ table: z.literal('artifacts'), key: z.string(), value: artifactIndex }),
  z.strictObject({ table: z.literal('artifact_pages'), key: z.string(), value: artifactPage }),
  z.strictObject({ table: z.literal('history_pages'), key: z.string(), value: historyPage }),
])
const journalPage = z.strictObject({
  version: z.literal(1),
  mutationId: z.string().min(1),
  page: z.number().int().nonnegative(),
  writes: z.array(indexWrite).max(INDEX_PAGE_SIZE),
})
const pendingMutation = z.strictObject({
  version: z.literal(1),
  mutationId: z.string().min(1),
  scope: scopeSchema,
  scopeId: z.string().min(1).max(256),
  pageCount: z.number().int().positive(),
  nextScope: scopeIndex,
})
const journalIndex = z.strictObject({
  version: z.literal(1),
  scope: scopeSchema,
  scopeId: z.string().min(1).max(256),
  mutationId: z.string().min(1),
  pageCount: z.number().int().positive(),
})
const headState = z.strictObject({
  version: z.literal(1),
  scope: scopeSchema,
  scopeId: z.string().min(1).max(256),
  artifactId: z.string().min(1).max(256),
  heads: z.array(z.hash('sha256')).max(16),
})
const legacyResearchDomain = defineDomain({
  name: 'zotero_research_artifacts',
  version: 2,
  layout: 'per-record',
  invalidRecords: 'backup-and-skip',
  tables: {
    records: domainTable(storedRecord),
    batches: domainTable(legacyBatch),
    // Retained in the v1 domain shape for existing profiles. Heads are rebuilt from the record log.
    heads: domainTable(headState),
  },
})
const researchDomain = defineDomain({
  name: 'zotero_research_paged_store',
  version: 1,
  layout: 'per-record',
  tables: {
    records: domainTable(storedRecord),
    scopes: domainTable(scopeIndex),
    artifacts: domainTable(artifactIndex),
    artifact_pages: domainTable(artifactPage),
    history_pages: domainTable(historyPage),
    journal_pages: domainTable(journalPage),
    journal_index: domainTable(journalIndex),
    pending: domainTable(pendingMutation),
  },
  global: {
    schema: z.strictObject({ resetComplete: z.boolean() }),
    initial: { resetComplete: false },
  },
})
type ResearchDomain = Domain<typeof researchDomain>
type LegacyResearchDomain = Domain<typeof legacyResearchDomain>
type StoredResearchRecord = z.infer<typeof storedRecord>
type StoredCommit = {
  readonly id: string
  readonly origin?: ResearchRevisionOrigin | undefined
  readonly hash: string
  readonly value: ResearchCommit
}
type ScopeIndex = z.infer<typeof scopeIndex>
type ArtifactIndex = z.infer<typeof artifactIndex>
type ArtifactPage = z.infer<typeof artifactPage>
type HistoryEntry = z.infer<typeof historyEntry>
type HistoryPage = z.infer<typeof historyPage>
type IndexWrite = z.infer<typeof indexWrite>
type ResearchStorageFacility = {
  open(spec: typeof researchDomain): Promise<ResearchDomain>
  open(spec: typeof legacyResearchDomain): Promise<LegacyResearchDomain>
}

function key(...parts: string[]): string {
  return createHash('sha256').update(JSON.stringify(parts)).digest('hex')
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

function scopeKey(scope: DurableResearchScope, scopeId: string): string {
  return key(scope, scopeId, 'scope')
}

function emptyScopeIndex(scope: DurableResearchScope, scopeId: string): ScopeIndex {
  return { version: 1, scope, scopeId, nextSeq: 0, revision: 0, artifactCount: 0 }
}

function artifactKey(scope: DurableResearchScope, scopeId: string, artifactId: string): string {
  return key(scope, scopeId, 'artifact', artifactId)
}

function artifactPageKey(scope: DurableResearchScope, scopeId: string, page: number): string {
  return key(scope, scopeId, 'artifact-page', String(page))
}

function historyPageKey(
  scope: DurableResearchScope,
  scopeId: string,
  artifactId: string,
  page: number,
): string {
  return key(scope, scopeId, 'history-page', artifactId, String(page))
}

function pendingKey(scope: DurableResearchScope, scopeId: string): string {
  return key(scope, scopeId, 'pending')
}

function journalPageKey(
  scope: DurableResearchScope,
  scopeId: string,
  mutationId: string,
  page: number,
): string {
  return key(scope, scopeId, 'journal', mutationId, String(page))
}

function journalIndexKey(scope: DurableResearchScope, scopeId: string): string {
  return key(scope, scopeId, 'journal-index')
}

function storedRecordsForCommit(
  scope: DurableResearchScope,
  scopeId: string,
  sessionId: string,
  commit: ResearchCommit,
  index: ResearchIndex,
  origin?: ResearchRevisionOrigin,
): { readonly dependencies: StoredResearchRecord[]; readonly commit: StoredCommit } {
  const dependencies: StoredResearchRecord[] = []
  const rows = rowsFor(commit, index)
  const sourceIds = new Set(
    rows.flatMap((row) => row.sources?.map(({ sourceId }) => sourceId) ?? []),
  )
  const callIds = new Set<string>()
  for (const sourceId of sourceIds) {
    const source = index.source(sourceId)
    if (source) {
      callIds.add(source.callId)
      const value = sourceId === source.id ? source : { ...source, id: sourceId }
      dependencies.push({
        version: 1,
        scope,
        scopeId,
        kind: 'source',
        id: sourceId,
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
      dependencies.push({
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
  return {
    dependencies,
    commit: {
      id: `${commit.artifactId}:${commit.revision}`,
      origin,
      hash: contentHash(commit),
      value: commit,
    },
  }
}

function storedCommitRecord(
  scope: DurableResearchScope,
  scopeId: string,
  commit: StoredCommit,
  seq: number,
): Extract<StoredResearchRecord, { kind: 'commit' }> {
  return {
    version: 1,
    scope,
    scopeId,
    kind: 'commit',
    id: commit.id,
    ...(commit.origin && { origin: commit.origin, originSessionId: commit.origin.sessionId }),
    seq,
    hash: commit.hash,
    value: commit.value,
  }
}

function revisionOriginOf(record: Extract<StoredResearchRecord, { kind: 'commit' }>) {
  return (
    record.origin ??
    (record.originSessionId === undefined
      ? undefined
      : { sessionId: record.originSessionId, legacy: true as const })
  )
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
    await this.writes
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
      const opening = this.openAndInitialize(facility)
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

  private async openAndInitialize(facility: ResearchStorageFacility): Promise<ResearchDomain> {
    const domain = await facility.open(researchDomain)
    try {
      if (domain.global.get().resetComplete) return domain
      this.ctx.logger?.warn?.(
        'Clearing legacy Zotero research artifacts once; workspace and profile artifacts must be recorded again.',
      )
      const legacy = await facility.open(legacyResearchDomain)
      try {
        for (const tableName of ['records', 'batches', 'heads'] as const) {
          const table = legacy.table(tableName)
          await table.deleteMany([...table.keys()])
        }
      } finally {
        await legacy.close()
      }
      await domain.global.set({ resetComplete: true })
      return domain
    } catch (error) {
      await domain.close()
      throw error
    }
  }

  async load(scope: DurableResearchScope, scopeId: string): Promise<ResearchIndex> {
    return await this.serial(async () => {
      const domain = await this.domain()
      await this.recover(domain, scope, scopeId)
      return this.loadUnlocked(domain, scope, scopeId)
    })
  }

  async revision(scope: DurableResearchScope, scopeId: string): Promise<number> {
    return await this.serial(async () => {
      const domain = await this.domain()
      await this.recover(domain, scope, scopeId)
      return this.scopeState(domain, scope, scopeId).revision
    })
  }

  async summaryPage(scope: DurableResearchScope, scopeId: string, offset: number, limit: number) {
    return await this.serial(async () => {
      const domain = await this.domain()
      await this.recover(domain, scope, scopeId)
      const state = this.scopeState(domain, scope, scopeId)
      const ids = await this.artifactIds(domain, state, offset, limit)
      const index = await this.loadSubset(
        domain,
        scope,
        scopeId,
        ids.map((artifactId) => ({ artifactId })),
      )
      return {
        items: ids.flatMap((id) => {
          const summary = index.summary(id)
          return summary === undefined ? [] : [summary]
        }),
        total: state.artifactCount,
        revision: state.revision,
      }
    })
  }

  async historyPage(
    scope: DurableResearchScope,
    scopeId: string,
    artifactId: string,
    offset: number,
    limit: number,
  ): Promise<{
    readonly items: ResearchHistory[]
    readonly total: number
    readonly revision: number
  }> {
    return await this.serial(async () => {
      const domain = await this.domain()
      await this.recover(domain, scope, scopeId)
      const state = this.scopeState(domain, scope, scopeId)
      const artifact = domain.table('artifacts').get(artifactKey(scope, scopeId, artifactId))
      if (artifact === undefined) return { items: [], total: 0, revision: state.revision }
      this.assertArtifactIndex(artifact, scope, scopeId, artifactId)
      const total = artifact.revisionCount
      const start = Math.max(0, total - offset - limit)
      const end = Math.max(0, total - offset)
      const entries = await this.historyEntries(domain, scope, scopeId, artifactId, start, end)
      return {
        items: entries.reverse().map(({ id, revision, parents, status, gaps, seq }) => {
          const record = domain.table('records').get(recordKey(scope, scopeId, 'commit', id))
          if (
            record?.kind !== 'commit' ||
            record.value.artifactId !== artifactId ||
            record.value.revision !== revision ||
            record.seq !== seq ||
            record.hash !== contentHash(record.value)
          )
            throw new ToolContextUnavailableError('Stored research revision provenance is invalid.')
          const origin = revisionOriginOf(record)
          return {
            revision,
            parents,
            status,
            gaps,
            seq,
            ...(origin === undefined ? {} : { origin }),
          }
        }),
        total,
        revision: state.revision,
      }
    })
  }

  async loadArtifactPage(
    scope: DurableResearchScope,
    scopeId: string,
    artifactId: string,
    revision?: string,
  ): Promise<{ readonly index: ResearchIndex; readonly revision: number }> {
    return await this.serial(async () => {
      const domain = await this.domain()
      await this.recover(domain, scope, scopeId)
      const state = this.scopeState(domain, scope, scopeId)
      const index = await this.loadSubset(domain, scope, scopeId, [{ artifactId, revision }])
      return { index, revision: state.revision }
    })
  }

  async save(
    scope: DurableResearchScope,
    scopeId: string,
    sessionId: string,
    commit: ResearchCommit,
    index: ResearchIndex,
    callId?: string,
  ): Promise<void> {
    await this.serial(async () => {
      const domain = await this.domain()
      await this.recover(domain, scope, scopeId)
      const state = this.scopeState(domain, scope, scopeId)
      const generated = storedRecordsForCommit(scope, scopeId, sessionId, commit, index, {
        sessionId,
        ...(callId === undefined ? {} : { callId }),
      })
      await this.publishRecords(domain, scope, scopeId, state, {
        dependencies: generated.dependencies,
        commits: [generated.commit],
      })
    })
  }

  async confirmOrigin(
    scope: DurableResearchScope,
    scopeId: string,
    commit: ResearchCommit,
    event: ResearchEvent,
    legacy = false,
    authorized?: () => boolean,
  ): Promise<void> {
    await this.serial(async () => {
      const domain = await this.domain()
      await this.recover(domain, scope, scopeId)
      const records = domain.table('records')
      const key = recordKey(scope, scopeId, 'commit', `${commit.artifactId}:${commit.revision}`)
      const record = records.get(key)
      if (authorized?.() === false) return
      const previous = record?.kind === 'commit' ? revisionOriginOf(record) : undefined
      if (
        record?.kind !== 'commit' ||
        previous?.event ||
        (legacy
          ? previous !== undefined && !previous.legacy
          : previous?.callId !== event.callId || previous.sessionId !== event.sessionId) ||
        record.hash !== contentHash(commit) ||
        record.hash !== contentHash(record.value)
      )
        return
      await records.put(key, {
        ...record,
        originSessionId: event.sessionId,
        origin: { sessionId: event.sessionId, callId: event.callId, event },
      })
    })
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
    const result = await this.serial(() =>
      this.copyArtifactUnlocked(
        destinationScope,
        destinationId,
        sessionId,
        artifactId,
        target.commit,
        sourceIndex,
      ),
    )
    return result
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
    await this.recover(domain, destinationScope, destinationId)
    const previousIndex = this.scopeState(domain, destinationScope, destinationId)
    const dependencies: StoredResearchRecord[] = []
    const storedCommits: StoredCommit[] = []
    for (const commit of commits) {
      const origin = sourceIndex.get(commit.artifactId, commit.revision)?.origin
      const generated = storedRecordsForCommit(
        destinationScope,
        destinationId,
        origin?.sessionId ?? sessionId,
        commit,
        sourceIndex,
        origin,
      )
      const existingCommit = domain
        .table('records')
        .get(recordKey(destinationScope, destinationId, 'commit', generated.commit.id))
      if (existingCommit !== undefined)
        this.assertSameRecord(
          existingCommit,
          storedCommitRecord(destinationScope, destinationId, generated.commit, 0),
        )
      dependencies.push(...generated.dependencies)
      storedCommits.push(generated.commit)
    }
    await this.publishRecords(domain, destinationScope, destinationId, previousIndex, {
      dependencies,
      commits: storedCommits,
    })
    return targetCommit
  }

  private serial<T>(operation: () => Promise<T>): Promise<T> {
    const result = this.writes.then(operation)
    this.writes = result.then(
      () => {},
      () => {},
    )
    return result
  }

  private scopeState(
    domain: ResearchDomain,
    scope: DurableResearchScope,
    scopeId: string,
  ): ScopeIndex {
    const state =
      domain.table('scopes').get(scopeKey(scope, scopeId)) ?? emptyScopeIndex(scope, scopeId)
    if (state.scope !== scope || state.scopeId !== scopeId)
      throw new ToolContextUnavailableError(
        'Stored research scope index identity does not match its key.',
      )
    return state
  }

  private assertArtifactIndex(
    index: ArtifactIndex,
    scope: DurableResearchScope,
    scopeId: string,
    artifactId: string,
  ): void {
    if (
      index.version !== 1 ||
      index.scope !== scope ||
      index.scopeId !== scopeId ||
      index.artifactId !== artifactId
    )
      throw new ToolContextUnavailableError('Stored research artifact index identity is invalid.')
  }

  private async artifactIds(
    domain: ResearchDomain,
    state: ScopeIndex,
    offset: number,
    limit: number,
  ): Promise<string[]> {
    const start = Math.min(state.artifactCount, offset)
    const end = Math.min(state.artifactCount, start + limit)
    const ids: string[] = []
    for (let position = start; position < end;) {
      const pageNumber = Math.floor(position / INDEX_PAGE_SIZE)
      const page = domain
        .table('artifact_pages')
        .get(artifactPageKey(state.scope, state.scopeId, pageNumber))
      if (
        page === undefined ||
        page.scope !== state.scope ||
        page.scopeId !== state.scopeId ||
        page.page !== pageNumber
      )
        throw new ToolContextUnavailableError(
          'Stored research artifact page is missing or invalid.',
        )
      const withinPage = position % INDEX_PAGE_SIZE
      const take = Math.min(end - position, page.artifactIds.length - withinPage)
      if (take <= 0)
        throw new ToolContextUnavailableError('Stored research artifact page is incomplete.')
      ids.push(...page.artifactIds.slice(withinPage, withinPage + take))
      position += take
    }
    return ids
  }

  private async historyEntries(
    domain: ResearchDomain,
    scope: DurableResearchScope,
    scopeId: string,
    artifactId: string,
    start: number,
    end: number,
  ): Promise<HistoryEntry[]> {
    const entries: HistoryEntry[] = []
    for (let position = start; position < end;) {
      const pageNumber = Math.floor(position / INDEX_PAGE_SIZE)
      const page = domain
        .table('history_pages')
        .get(historyPageKey(scope, scopeId, artifactId, pageNumber))
      if (
        page === undefined ||
        page.scope !== scope ||
        page.scopeId !== scopeId ||
        page.artifactId !== artifactId ||
        page.page !== pageNumber
      )
        throw new ToolContextUnavailableError('Stored research history page is missing or invalid.')
      const withinPage = position % INDEX_PAGE_SIZE
      const take = Math.min(end - position, page.entries.length - withinPage)
      if (take <= 0)
        throw new ToolContextUnavailableError('Stored research history page is incomplete.')
      entries.push(...page.entries.slice(withinPage, withinPage + take))
      position += take
    }
    return entries
  }

  private async publishRecords(
    domain: ResearchDomain,
    scope: DurableResearchScope,
    scopeId: string,
    previous: ScopeIndex,
    generated: {
      readonly dependencies: readonly StoredResearchRecord[]
      readonly commits: readonly StoredCommit[]
    },
  ): Promise<void> {
    const records = domain.table('records')
    const nextScope = { ...previous }
    const writes: IndexWrite[] = []
    const newlyAdded = new Map<string, StoredResearchRecord>()
    const commits: Extract<StoredResearchRecord, { kind: 'commit' }>[] = []
    for (const candidate of generated.dependencies) {
      const id = recordKey(scope, scopeId, candidate.kind, candidate.id)
      const existing = records.get(id) ?? newlyAdded.get(id)
      if (existing !== undefined) {
        this.assertSameRecord(existing, candidate)
        continue
      }
      newlyAdded.set(id, candidate)
      writes.push({ table: 'records', key: id, value: candidate })
    }
    for (const candidate of generated.commits) {
      const id = recordKey(scope, scopeId, 'commit', candidate.id)
      const existing = records.get(id) ?? newlyAdded.get(id)
      if (existing !== undefined) {
        this.assertSameRecord(existing, storedCommitRecord(scope, scopeId, candidate, 0))
        continue
      }
      const record = storedCommitRecord(scope, scopeId, candidate, nextScope.nextSeq)
      nextScope.nextSeq += 1
      newlyAdded.set(id, record)
      writes.push({ table: 'records', key: id, value: record })
      commits.push(record)
    }
    if (commits.length === 0) return

    const artifactUpdates = new Map<string, ArtifactIndex>()
    const historyUpdates = new Map<string, HistoryPage>()
    const directoryPages = new Map<number, ArtifactPage>()
    for (const commit of commits) {
      const artifactId = commit.value.artifactId
      const indexKey = artifactKey(scope, scopeId, artifactId)
      const storedArtifact =
        artifactUpdates.get(indexKey) ?? domain.table('artifacts').get(indexKey)
      const current = storedArtifact ?? {
        version: 1 as const,
        scope,
        scopeId,
        artifactId,
        revisionCount: 0,
        heads: [],
      }
      if (storedArtifact === undefined && !artifactUpdates.has(indexKey)) {
        const position = nextScope.artifactCount
        const pageNumber = Math.floor(position / INDEX_PAGE_SIZE)
        const pageKey = artifactPageKey(scope, scopeId, pageNumber)
        let page = directoryPages.get(pageNumber) ??
          domain.table('artifact_pages').get(pageKey) ?? {
            version: 1 as const,
            scope,
            scopeId,
            page: pageNumber,
            artifactIds: [],
          }
        if (page.artifactIds[position % INDEX_PAGE_SIZE] !== artifactId) {
          if (page.artifactIds.length !== position % INDEX_PAGE_SIZE)
            throw new ToolContextUnavailableError(
              'Stored research artifact directory is inconsistent.',
            )
          // Copy instead of pushing into the stored record. The domain hands out
          // live table objects, so mutating one here would leave a phantom entry
          // behind when the mutation fails before its journal lands.
          page = { ...page, artifactIds: [...page.artifactIds, artifactId] }
        }
        directoryPages.set(pageNumber, page)
        nextScope.artifactCount += 1
      }
      const heads = new Set(current.heads)
      for (const parent of commit.value.parents) heads.delete(parent)
      heads.add(commit.value.revision)
      const updated: ArtifactIndex = {
        ...current,
        revisionCount: current.revisionCount + 1,
        heads: [...heads].sort(),
      }
      artifactUpdates.set(indexKey, updated)

      const historyPosition = current.revisionCount
      const pageNumber = Math.floor(historyPosition / INDEX_PAGE_SIZE)
      const pageKey = historyPageKey(scope, scopeId, artifactId, pageNumber)
      let page = historyUpdates.get(pageKey) ??
        domain.table('history_pages').get(pageKey) ?? {
          version: 1 as const,
          scope,
          scopeId,
          artifactId,
          page: pageNumber,
          entries: [],
        }
      const history: HistoryEntry = {
        id: commit.id,
        revision: commit.value.revision,
        seq: commit.seq,
        status: commit.value.status,
        parents: commit.value.parents,
        gaps: commit.value.gaps,
      }
      if (page.entries[historyPosition % INDEX_PAGE_SIZE]?.revision !== history.revision) {
        if (page.entries.length !== historyPosition % INDEX_PAGE_SIZE)
          throw new ToolContextUnavailableError('Stored research history is inconsistent.')
        page = { ...page, entries: [...page.entries, history] }
      }
      historyUpdates.set(pageKey, page)
    }

    for (const page of directoryPages.values())
      writes.push({
        table: 'artifact_pages',
        key: artifactPageKey(scope, scopeId, page.page),
        value: page,
      })
    for (const [key, value] of historyUpdates) writes.push({ table: 'history_pages', key, value })
    for (const [key, value] of artifactUpdates) writes.push({ table: 'artifacts', key, value })
    nextScope.revision += commits.length
    await this.publishMutation(domain, scope, scopeId, nextScope, writes)
  }

  private assertSameRecord(existing: StoredResearchRecord, candidate: StoredResearchRecord): void {
    if (existing.kind === 'source' && candidate.kind === 'source') {
      const {
        event: _existingEvent,
        producerEvent: _existingProducer,
        title: _existingTitle,
        ...previous
      } = existing.value
      const {
        event: _candidateEvent,
        producerEvent: _candidateProducer,
        title: _candidateTitle,
        ...next
      } = candidate.value
      if (
        existing.hash === contentHash(existing.value) &&
        stableJson(previous) === stableJson(next)
      )
        return
    }
    if (
      existing.kind !== candidate.kind ||
      existing.hash !== candidate.hash ||
      stableJson(existing.value) !== stableJson(candidate.value)
    )
      throw new ToolContextUnavailableError('Research record ID conflicts with stored content.')
  }

  private async publishMutation(
    domain: ResearchDomain,
    scope: DurableResearchScope,
    scopeId: string,
    nextScope: ScopeIndex,
    writes: readonly IndexWrite[],
  ): Promise<void> {
    const mutationId = contentHash([scope, scopeId, nextScope.revision, writes])
    const pageCount = Math.ceil(writes.length / INDEX_PAGE_SIZE)
    // The index lands before any page: a crash between pages and the pending
    // marker would otherwise leave pages no recovery path can find, because
    // cleanup selects pages by mutation id and never enumerates the table.
    await domain.table('journal_index').put(journalIndexKey(scope, scopeId), {
      version: 1,
      scope,
      scopeId,
      mutationId,
      pageCount,
    })
    for (let page = 0; page < pageCount; page += 1) {
      await domain.table('journal_pages').put(journalPageKey(scope, scopeId, mutationId, page), {
        version: 1,
        mutationId,
        page,
        writes: writes.slice(page * INDEX_PAGE_SIZE, (page + 1) * INDEX_PAGE_SIZE),
      })
    }
    await domain.table('pending').put(pendingKey(scope, scopeId), {
      version: 1,
      mutationId,
      scope,
      scopeId,
      pageCount,
      nextScope,
    })
    await this.recover(domain, scope, scopeId)
  }

  private async recover(
    domain: ResearchDomain,
    scope: DurableResearchScope,
    scopeId: string,
  ): Promise<void> {
    const key = pendingKey(scope, scopeId)
    const pending = domain.table('pending').get(key)
    const indexKey = journalIndexKey(scope, scopeId)
    const index = domain.table('journal_index').get(indexKey)
    if (index !== undefined && (index.scope !== scope || index.scopeId !== scopeId))
      throw new ToolContextUnavailableError('Stored research mutation journal identity is invalid.')
    if (pending === undefined) {
      // The mutation failed before its pending marker landed, so nothing was
      // applied; drop whatever pages it wrote and the index that names them.
      if (index !== undefined) await this.discardJournal(domain, scope, scopeId, index)
      return
    }
    if (pending.scope !== scope || pending.scopeId !== scopeId)
      throw new ToolContextUnavailableError('Stored research mutation identity is invalid.')
    const current = this.scopeState(domain, scope, scopeId)
    if (current.revision < pending.nextScope.revision) {
      for (let page = 0; page < pending.pageCount; page += 1) {
        const journal = domain
          .table('journal_pages')
          .get(journalPageKey(scope, scopeId, pending.mutationId, page))
        if (
          journal === undefined ||
          journal.mutationId !== pending.mutationId ||
          journal.page !== page
        )
          throw new ToolContextUnavailableError('Stored research mutation journal is incomplete.')
        for (const write of journal.writes) await this.applyWrite(domain, write)
      }
      await domain.table('scopes').put(scopeKey(scope, scopeId), pending.nextScope)
    }
    await domain.table('pending').deleteMany([key])
    for (let page = 0; page < pending.pageCount; page += 1)
      await domain
        .table('journal_pages')
        .deleteMany([journalPageKey(scope, scopeId, pending.mutationId, page)])
    if (index !== undefined) {
      if (index.mutationId !== pending.mutationId)
        for (let page = 0; page < index.pageCount; page += 1)
          await domain
            .table('journal_pages')
            .deleteMany([journalPageKey(scope, scopeId, index.mutationId, page)])
      await domain.table('journal_index').deleteMany([indexKey])
    }
  }

  private async discardJournal(
    domain: ResearchDomain,
    scope: DurableResearchScope,
    scopeId: string,
    index: z.infer<typeof journalIndex>,
  ): Promise<void> {
    for (let page = 0; page < index.pageCount; page += 1)
      await domain
        .table('journal_pages')
        .deleteMany([journalPageKey(scope, scopeId, index.mutationId, page)])
    await domain.table('journal_index').deleteMany([journalIndexKey(scope, scopeId)])
  }

  private async applyWrite(domain: ResearchDomain, write: IndexWrite): Promise<void> {
    switch (write.table) {
      case 'records':
        await domain.table('records').put(write.key, write.value)
        return
      case 'artifacts':
        await domain.table('artifacts').put(write.key, write.value)
        return
      case 'artifact_pages':
        await domain.table('artifact_pages').put(write.key, write.value)
        return
      case 'history_pages':
        await domain.table('history_pages').put(write.key, write.value)
        return
    }
  }

  private async loadUnlocked(
    domain: ResearchDomain,
    scope: DurableResearchScope,
    scopeId: string,
  ): Promise<ResearchIndex> {
    const state = this.scopeState(domain, scope, scopeId)
    const ids = await this.artifactIds(domain, state, 0, state.artifactCount)
    const commits: Extract<StoredResearchRecord, { kind: 'commit' }>[] = []
    const sourceIds = new Set<string>()
    const searchIds = new Set<string>()
    for (const artifactId of ids) {
      const artifact = domain.table('artifacts').get(artifactKey(scope, scopeId, artifactId))
      if (artifact === undefined)
        throw new ToolContextUnavailableError('Stored artifact index is missing.')
      this.assertArtifactIndex(artifact, scope, scopeId, artifactId)
      const entries = await this.historyEntries(
        domain,
        scope,
        scopeId,
        artifactId,
        0,
        artifact.revisionCount,
      )
      const artifactCommits: Extract<StoredResearchRecord, { kind: 'commit' }>[] = []
      for (const entry of entries) {
        const record = domain.table('records').get(recordKey(scope, scopeId, 'commit', entry.id))
        if (
          record?.kind !== 'commit' ||
          record.value.revision !== entry.revision ||
          record.seq !== entry.seq
        )
          throw new ToolContextUnavailableError(
            'Stored research history references a missing commit.',
          )
        if (record.hash !== contentHash(record.value))
          throw new ToolContextUnavailableError(
            'Stored research record hash does not match its value.',
          )
        artifactCommits.push(record)
        for (const change of record.value.changes) {
          if (change.op !== 'upsert') continue
          for (const source of change.row.sources ?? []) {
            sourceIds.add(source.sourceId)
          }
          if (
            record.value.kind === 'SearchManifest' &&
            typeof change.row.fields.callId === 'string'
          )
            searchIds.add(change.row.fields.callId)
        }
      }
      commits.push(...artifactCommits)
      const heads = new Set(artifactCommits.map((record) => record.value.revision))
      for (const record of artifactCommits)
        for (const parent of record.value.parents) heads.delete(parent)
      if ([...heads].sort().join('|') !== artifact.heads.join('|'))
        throw new ToolContextUnavailableError(
          'Stored research artifact heads do not match its history.',
        )
    }
    const sources = [...sourceIds].flatMap((id) => {
      const record = domain.table('records').get(recordKey(scope, scopeId, 'source', id))
      if (record === undefined) return []
      if (record.kind !== 'source' || record.hash !== contentHash(record.value))
        throw new ToolContextUnavailableError('Stored research source record is invalid.')
      return [record.value]
    })
    const searches = [...searchIds].flatMap((id) => {
      const record = domain.table('records').get(recordKey(scope, scopeId, 'search', id))
      if (record === undefined) return []
      if (record.kind !== 'search' || record.hash !== contentHash(record.value))
        throw new ToolContextUnavailableError('Stored research search record is invalid.')
      return [record.value]
    })
    const maxSeq = commits.reduce((maximum, record) => Math.max(maximum, record.seq), -1)
    if (state.nextSeq <= maxSeq || state.revision !== commits.length)
      throw new ToolContextUnavailableError('Stored research scope sequence is inconsistent.')
    const index = new ResearchIndex()
    for (const source of sources) index.restoreSource(source)
    for (const attempt of searches) index.searches.set(attempt.callId, attempt)
    const restored = index.restoreCommits(
      commits
        .sort((left, right) => left.seq - right.seq)
        .map((record) => ({
          commit: record.value,
          seq: record.seq,
          origin: revisionOriginOf(record),
          scope,
        })),
    )
    if (!restored)
      throw new ToolContextUnavailableError('Stored research ancestry is incomplete or invalid.')
    return index
  }

  private async loadSubset(
    domain: ResearchDomain,
    scope: DurableResearchScope,
    scopeId: string,
    targets: readonly { readonly artifactId: string; readonly revision?: string }[],
  ): Promise<ResearchIndex> {
    const records = new Map<string, Extract<StoredResearchRecord, { kind: 'commit' }>>()
    const visit = (artifactId: string, revision: string): void => {
      const identity = `${artifactId}:${revision}`
      if (records.has(identity)) return
      const record = domain.table('records').get(recordKey(scope, scopeId, 'commit', identity))
      if (record?.kind !== 'commit' || record.value.revision !== revision)
        throw new ToolContextUnavailableError('Stored research ancestry is incomplete.')
      if (record.hash !== contentHash(record.value))
        throw new ToolContextUnavailableError(
          'Stored research record hash does not match its value.',
        )
      records.set(identity, record)
      for (const parent of record.value.parents) visit(artifactId, parent)
      for (const input of record.value.inputs) {
        visit(input.artifactId, input.revision)
        const inputIndex = domain
          .table('artifacts')
          .get(artifactKey(scope, scopeId, input.artifactId))
        if (inputIndex === undefined)
          throw new ToolContextUnavailableError('Stored research input index is missing.')
        this.assertArtifactIndex(inputIndex, scope, scopeId, input.artifactId)
        for (const head of inputIndex.heads) visit(input.artifactId, head)
      }
    }
    for (const target of targets) {
      const artifact = domain.table('artifacts').get(artifactKey(scope, scopeId, target.artifactId))
      if (artifact === undefined) continue
      this.assertArtifactIndex(artifact, scope, scopeId, target.artifactId)
      const revision = target.revision ?? artifact.heads[0]
      if (revision !== undefined) visit(target.artifactId, revision)
      if (target.revision === undefined)
        for (const head of artifact.heads) visit(target.artifactId, head)
    }
    const sourceIds = new Set<string>()
    const searchIds = new Set<string>()
    for (const record of records.values())
      for (const change of record.value.changes) {
        if (change.op !== 'upsert') continue
        for (const source of change.row.sources ?? []) {
          sourceIds.add(source.sourceId)
        }
        if (record.value.kind === 'SearchManifest' && typeof change.row.fields.callId === 'string')
          searchIds.add(change.row.fields.callId)
      }
    const index = new ResearchIndex()
    for (const id of sourceIds) {
      const record = domain.table('records').get(recordKey(scope, scopeId, 'source', id))
      if (record === undefined) continue
      if (record.kind !== 'source' || record.hash !== contentHash(record.value))
        throw new ToolContextUnavailableError(
          'Stored research source record is missing or invalid.',
        )
      index.restoreSource(record.value)
    }
    for (const id of searchIds) {
      const record = domain.table('records').get(recordKey(scope, scopeId, 'search', id))
      if (record?.kind !== 'search' || record.hash !== contentHash(record.value))
        throw new ToolContextUnavailableError(
          'Stored research search record is missing or invalid.',
        )
      index.searches.set(record.value.callId, record.value)
    }
    const restored = index.restoreCommits(
      [...records.values()]
        .sort((left, right) => left.seq - right.seq)
        .map((record) => ({
          commit: record.value,
          seq: record.seq,
          origin: revisionOriginOf(record),
          scope,
        })),
    )
    if (!restored)
      throw new ToolContextUnavailableError('Stored research ancestry is incomplete or invalid.')
    return index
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
  const registry = ctx.get('workspaceRegistry')
  const workspace = registry
    ?.list()
    .find(({ sessionIds }) => sessionIds.includes(session.header.id))
  if (workspace === undefined)
    throw new ToolContextUnavailableError('This session is not attached to a Workspace.')
  return { scope, id: workspace.id }
}
