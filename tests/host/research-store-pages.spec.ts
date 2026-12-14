import { createHash } from 'node:crypto'
import type { Context } from '@deepseek-ai/cordis'
import { expect, it } from 'vitest'
import { ResearchStore } from '../../src/research-store.js'
import { ResearchIndex } from '../../src/sources/research-index.js'
import type { ResearchCommit } from '../../src/sources/research-model.js'
import { stableJson } from '../../src/stable-json.js'

const scope = 'workspace'
const scopeId = 'page-fixture'
const artifactId = 'artifact'
const revision = 'a'.repeat(64)
const digest = (...parts: string[]) =>
  createHash('sha256').update(JSON.stringify(parts)).digest('hex')
const contentHash = (value: unknown) => createHash('sha256').update(stableJson(value)).digest('hex')

function commit(): ResearchCommit {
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
  }
}

function storage(tables: Readonly<Record<string, Readonly<Record<string, unknown>>>> = {}) {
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

function scopeRow(artifactCount = 1) {
  return {
    version: 1,
    scope,
    scopeId,
    nextSeq: 1,
    revision: 1,
    artifactCount,
  }
}

function rowsWithScope(artifactCount = 1): Record<string, Record<string, unknown>> {
  return {
    scopes: { [digest(scope, scopeId, 'scope')]: scopeRow(artifactCount) },
  }
}

function indexedRows(
  value: ResearchCommit,
  head = value.revision,
): Record<string, Record<string, unknown>> {
  const recordId = `${value.artifactId}:${value.revision}`
  return {
    scopes: { [digest(scope, scopeId, 'scope')]: scopeRow() },
    artifact_pages: {
      [digest(scope, scopeId, 'artifact-page', '0')]: {
        version: 1,
        scope,
        scopeId,
        page: 0,
        artifactIds: [value.artifactId],
      },
    },
    artifacts: {
      [digest(scope, scopeId, 'artifact', value.artifactId)]: {
        version: 1,
        scope,
        scopeId,
        artifactId: value.artifactId,
        revisionCount: 1,
        heads: [head],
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
            id: recordId,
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
      [digest(scope, scopeId, 'commit', recordId)]: {
        version: 1,
        scope,
        scopeId,
        kind: 'commit',
        id: recordId,
        originSessionId: 'session',
        seq: 0,
        hash: contentHash(value),
        value,
      },
    },
  }
}

it('rejects a durable scope index whose identity disagrees with its key', async () => {
  const rows = rowsWithScope()
  rows.scopes[digest(scope, scopeId, 'scope')] = { ...scopeRow(), scopeId: 'other' }
  const store = storage(rows)
  await expect(store.revision(scope, scopeId)).rejects.toThrow('scope index identity')
  await store.close()
})

it.each([
  ['missing', undefined],
  ['incomplete', []],
])('rejects an %s artifact directory page', async (_name, ids: string[] | undefined) => {
  const rows = rowsWithScope()
  if (ids !== undefined)
    rows.artifact_pages = {
      [digest(scope, scopeId, 'artifact-page', '0')]: {
        version: 1,
        scope,
        scopeId,
        page: 0,
        artifactIds: ids,
      },
    }
  const store = storage(rows)
  await expect(store.summaryPage(scope, scopeId, 0, 1)).rejects.toThrow(
    ids === undefined ? 'page is missing or invalid' : 'page is incomplete',
  )
  await store.close()
})

it.each([
  ['missing', undefined],
  ['incomplete', []],
])(
  'rejects a %s artifact history page during pagination',
  async (_name, entries: unknown[] | undefined) => {
    const rows = rowsWithScope(0)
    rows.artifacts = {
      [digest(scope, scopeId, 'artifact', artifactId)]: {
        version: 1,
        scope,
        scopeId,
        artifactId,
        revisionCount: 1,
        heads: [revision],
      },
    }
    if (entries !== undefined)
      rows.history_pages = {
        [digest(scope, scopeId, 'history-page', artifactId, '0')]: {
          version: 1,
          scope,
          scopeId,
          artifactId,
          page: 0,
          entries,
        },
      }
    const store = storage(rows)
    await expect(store.historyPage(scope, scopeId, artifactId, 0, 1)).rejects.toThrow(
      entries === undefined ? 'page is missing or invalid' : 'page is incomplete',
    )
    await store.close()
  },
)

it('rejects a missing artifact index while restoring the full scope', async () => {
  const rows = rowsWithScope()
  rows.artifact_pages = {
    [digest(scope, scopeId, 'artifact-page', '0')]: {
      version: 1,
      scope,
      scopeId,
      page: 0,
      artifactIds: [artifactId],
    },
  }
  const store = storage(rows)
  await expect(store.load(scope, scopeId)).rejects.toThrow('Stored artifact index is missing')
  await store.close()
})

it('rejects a history entry without its durable commit record', async () => {
  const value = commit()
  const rows = rowsWithScope()
  rows.artifact_pages = {
    [digest(scope, scopeId, 'artifact-page', '0')]: {
      version: 1,
      scope,
      scopeId,
      page: 0,
      artifactIds: [artifactId],
    },
  }
  rows.artifacts = {
    [digest(scope, scopeId, 'artifact', artifactId)]: {
      version: 1,
      scope,
      scopeId,
      artifactId,
      revisionCount: 1,
      heads: [revision],
    },
  }
  rows.history_pages = {
    [digest(scope, scopeId, 'history-page', artifactId, '0')]: {
      version: 1,
      scope,
      scopeId,
      artifactId,
      page: 0,
      entries: [
        {
          id: `${artifactId}:${value.revision}`,
          revision,
          seq: 0,
          status: 'complete',
          parents: [],
          gaps: [],
        },
      ],
    },
  }
  const store = storage(rows)
  await expect(store.load(scope, scopeId)).rejects.toThrow('references a missing commit')
  await store.close()
})

it('rejects an artifact index with an identity that disagrees with its key', async () => {
  const rows = indexedRows(commit())
  rows.artifacts[digest(scope, scopeId, 'artifact', artifactId)] = {
    version: 1,
    scope,
    scopeId,
    artifactId: 'other',
    revisionCount: 1,
    heads: [revision],
  }
  const store = storage(rows)
  await expect(store.loadArtifactPage(scope, scopeId, artifactId)).rejects.toThrow(
    'artifact index identity is invalid',
  )
  await store.close()
})

it('rejects full-scope indexes with mismatched heads or sequence state', async () => {
  const value = commit()
  const headMismatch = storage(indexedRows(value, 'b'.repeat(64)))
  await expect(headMismatch.load(scope, scopeId)).rejects.toThrow(
    'artifact heads do not match its history',
  )
  await headMismatch.close()

  const rows = indexedRows(value)
  rows.scopes[digest(scope, scopeId, 'scope')] = { ...scopeRow(), nextSeq: 0 }
  const sequenceMismatch = storage(rows)
  await expect(sequenceMismatch.load(scope, scopeId)).rejects.toThrow('sequence is inconsistent')
  await sequenceMismatch.close()
})

it('rejects an interrupted mutation with a missing journal page', async () => {
  const rows = rowsWithScope(0)
  rows.pending = {
    [digest(scope, scopeId, 'pending')]: {
      version: 1,
      mutationId: 'mutation',
      scope,
      scopeId,
      pageCount: 1,
      nextScope: { ...scopeRow(0), revision: 2, nextSeq: 2 },
    },
  }
  const store = storage(rows)
  await expect(store.revision(scope, scopeId)).rejects.toThrow('mutation journal is incomplete')
  await store.close()
})

it('rejects a pending mutation whose stored scope identity is inconsistent', async () => {
  const rows = rowsWithScope(0)
  rows.pending = {
    [digest(scope, scopeId, 'pending')]: {
      version: 1,
      mutationId: 'mutation',
      scope: 'profile',
      scopeId,
      pageCount: 0,
      nextScope: { ...scopeRow(0), revision: 2, nextSeq: 2 },
    },
  }
  const store = storage(rows)
  await expect(store.revision(scope, scopeId)).rejects.toThrow('mutation identity is invalid')
  await store.close()
})

it('rejects an artifact directory that cannot append at the indexed position', async () => {
  const rows = rowsWithScope()
  rows.artifact_pages = {
    [digest(scope, scopeId, 'artifact-page', '0')]: {
      version: 1,
      scope,
      scopeId,
      page: 0,
      artifactIds: [],
    },
  }
  const store = storage(rows)
  const value = commit()
  const index = new ResearchIndex()
  index.restore(value)
  await expect(store.save(scope, scopeId, 'session', value, index)).rejects.toThrow(
    'artifact directory is inconsistent',
  )
  await store.close()
})

it('rejects a history page that cannot append at the indexed revision position', async () => {
  const base = commit()
  const nextRevision = 'c'.repeat(64)
  const next = {
    ...commit(),
    revision: nextRevision,
    parents: [base.revision],
  }
  const rows = rowsWithScope(0)
  rows.artifacts = {
    [digest(scope, scopeId, 'artifact', artifactId)]: {
      version: 1,
      scope,
      scopeId,
      artifactId,
      revisionCount: 1,
      heads: [base.revision],
    },
  }
  rows.history_pages = {
    [digest(scope, scopeId, 'history-page', artifactId, '0')]: {
      version: 1,
      scope,
      scopeId,
      artifactId,
      page: 0,
      entries: [],
    },
  }
  const store = storage(rows)
  const index = new ResearchIndex()
  index.restore(base)
  index.restore(next)
  await expect(store.save(scope, scopeId, 'session', next, index)).rejects.toThrow(
    'research history is inconsistent',
  )
  await store.close()
})
