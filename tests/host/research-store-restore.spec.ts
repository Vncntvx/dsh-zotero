import { createHash } from 'node:crypto'
import type { Context } from '@deepseek-ai/cordis'
import { expect, it } from 'vitest'
import { resolveResearchLocation, ResearchStore } from '../../src/research-store.js'
import type { ResearchCommit } from '../../src/sources/research-model.js'
import { stableJson } from '../../src/stable-json.js'

const scope = 'workspace'
const scopeId = 'restore-fixture'
const digest = (...parts: string[]) =>
  createHash('sha256').update(JSON.stringify(parts)).digest('hex')
const hash = (value: unknown) => createHash('sha256').update(stableJson(value)).digest('hex')
const revision = 'a'.repeat(64)
const artifactId = 'artifact'

function commit(overrides: Partial<ResearchCommit> = {}): ResearchCommit {
  return {
    version: 2,
    artifactId,
    kind: 'EvidenceSet',
    revision,
    parents: [],
    inputs: [],
    stage: 'research',
    status: 'complete',
    gaps: [],
    changes: [{ op: 'upsert', rowId: 'finding', row: { fields: { claim: 'evidence' } } }],
    ...overrides,
  }
}

function commitRecord(value: ResearchCommit, seq = 0) {
  const id = `${value.artifactId}:${value.revision}`
  return {
    version: 1,
    scope,
    scopeId,
    kind: 'commit',
    id,
    originSessionId: 'session',
    seq,
    hash: hash(value),
    value,
  }
}

function indexedTables(value: ResearchCommit, extraRecords: Record<string, unknown> = {}) {
  const id = `${value.artifactId}:${value.revision}`
  return {
    scopes: {
      [digest(scope, scopeId, 'scope')]: {
        version: 1,
        scope,
        scopeId,
        nextSeq: 1,
        revision: 1,
        artifactCount: 1,
      },
    },
    artifacts: {
      [digest(scope, scopeId, 'artifact', value.artifactId)]: {
        version: 1,
        scope,
        scopeId,
        artifactId: value.artifactId,
        revisionCount: 1,
        heads: [value.revision],
      },
    },
    artifact_pages: {
      [digest(scope, scopeId, 'artifact-page', '0')]: {
        version: 1,
        scope,
        scopeId,
        page: 0,
        artifactIds: [value.artifactId],
      },
    },
    history_pages: {
      [digest(scope, scopeId, 'history-page', value.artifactId, '0')]: {
        version: 1,
        scope,
        scopeId,
        artifactId: value.artifactId,
        page: 0,
        entries: [
          {
            id,
            revision: value.revision,
            seq: 0,
            status: value.status,
            parents: value.parents,
            gaps: value.gaps,
          },
        ],
      },
    },
    records: {
      [digest(scope, scopeId, 'commit', id)]: commitRecord(value),
      ...extraRecords,
    },
  }
}

function storeFor(tables: Readonly<Record<string, Readonly<Record<string, unknown>>>>) {
  const rows = new Map(
    Object.entries(tables).map(([name, records]) => [name, new Map(Object.entries(records))]),
  )
  const domain = {
    global: { get: () => ({ resetComplete: true }) },
    table(name: string) {
      const table = rows.get(name) ?? new Map<string, unknown>()
      rows.set(name, table)
      return {
        get: (id: string) => table.get(id),
        keys: () => table.keys(),
        entries: () => table.entries(),
        put: async (id: string, value: unknown) => void table.set(id, value),
        deleteMany: async (ids: readonly string[]) => {
          for (const id of ids) table.delete(id)
        },
      }
    },
    close: async () => {},
  }
  const context = {
    get: (name: string) => (name === 'storageDomain' ? { open: async () => domain } : undefined),
  } as unknown as Context
  return new ResearchStore(context)
}

it('rejects invalid source and search records in durable views', async () => {
  const sourceId = 'source-id'
  const sourceCommit = commit({
    changes: [
      {
        op: 'upsert',
        rowId: 'finding',
        row: { fields: { claim: 'evidence' }, sources: [{ sourceId }] },
      },
    ],
  })
  const sourceKey = digest(scope, scopeId, 'source', sourceId)
  const sourceValue = {
    id: sourceId,
    callId: 'source-call',
    ref: '10.1000/example',
    kind: 'metadata',
  }
  const invalidSource = storeFor(
    indexedTables(sourceCommit, {
      [sourceKey]: {
        version: 1,
        scope,
        scopeId,
        kind: 'source',
        id: sourceId,
        hash: 'b'.repeat(64),
        value: sourceValue,
      },
    }),
  )
  await expect(invalidSource.load(scope, scopeId)).rejects.toThrow('source record is invalid')
  await invalidSource.close()

  const manifest = commit({
    kind: 'SearchManifest',
    changes: [{ op: 'upsert', rowId: 'search', row: { fields: { callId: 'search-call' } } }],
  })
  const invalidSearch = storeFor(
    indexedTables(manifest, {
      [digest(scope, scopeId, 'search', 'search-call')]: {
        version: 1,
        scope,
        scopeId,
        kind: 'search',
        id: 'search-call',
        hash: 'b'.repeat(64),
        value: {
          id: 'search-call',
          callId: 'search-call',
          tool: 'zotero_search',
          failed: false,
          observedAt: 1,
        },
      },
    }),
  )
  await expect(invalidSearch.load(scope, scopeId)).rejects.toThrow('search record is invalid')
  await invalidSearch.close()

  const missingSearch = storeFor(indexedTables(manifest))
  await expect(missingSearch.loadArtifactPage(scope, scopeId, artifactId)).rejects.toThrow(
    'search record is missing or invalid',
  )
  await missingSearch.close()
})

it('rejects missing input indexes and restores removal-only revisions', async () => {
  const input = commit({ artifactId: 'upstream', revision: 'b'.repeat(64) })
  const output = commit({ inputs: [{ artifactId: input.artifactId, revision: input.revision }] })
  const tables = indexedTables(output, {
    [digest(scope, scopeId, 'commit', `${input.artifactId}:${input.revision}`)]: commitRecord(
      input,
      1,
    ),
  })
  const missingInputIndex = storeFor(tables)
  await expect(missingInputIndex.loadArtifactPage(scope, scopeId, artifactId)).rejects.toThrow(
    'input index is missing',
  )
  await missingInputIndex.close()

  const removal = commit({
    status: 'blocked',
    gaps: ['removed source row'],
    changes: [{ op: 'remove', rowId: 'previous' }],
  })
  const removalStore = storeFor(indexedTables(removal))
  const restored = await removalStore.load(scope, scopeId)
  expect(restored.get(artifactId)?.commit.changes).toEqual(removal.changes)
  await removalStore.close()
})

it('resolves session storage without consulting workspace capabilities', async () => {
  const location = await resolveResearchLocation(
    { get: () => undefined } as unknown as Context,
    { header: { id: 'session-one' } } as never,
    'session',
  )
  expect(location).toEqual({ scope: 'session', id: 'session-one' })
})
