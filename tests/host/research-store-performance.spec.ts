import { createHash } from 'node:crypto'
import type { Context } from '@deepseek-ai/cordis'
import { describe, expect, it } from 'vitest'
import { ResearchStore } from '../../src/research-store.js'
import type { ResearchCommit } from '../../src/sources/research-model.js'

const revision = (number: number) => number.toString(16).padStart(64, '0')
const storageKey = (...parts: string[]) =>
  createHash('sha256').update(JSON.stringify(parts)).digest('hex')

function commit(
  artifactId: string,
  kind: ResearchCommit['kind'],
  rev: string,
  changes: ResearchCommit['changes'],
): ResearchCommit {
  return {
    version: 2,
    artifactId,
    kind,
    revision: rev,
    parents: [],
    inputs: [],
    stage: 'research',
    status: 'complete',
    gaps: [],
    changes,
  }
}

function contentHash(value: unknown): string {
  const stableJson = JSON.stringify(value, (_key, item: unknown) =>
    item !== null && typeof item === 'object' && !Array.isArray(item)
      ? Object.fromEntries(
          Object.entries(item).sort(([left], [right]) =>
            left < right ? -1 : left > right ? 1 : 0,
          ),
        )
      : item,
  )
  return createHash('sha256')
    .update(stableJson ?? 'null')
    .digest('hex')
}

describe('research store paging performance', () => {
  it('reads only the requested summary page and never enumerates durable tables', async () => {
    const tableValues = new Map<string, Map<string, unknown>>()
    let recordReads = 0
    const valueFor = (name: string) => {
      const values = tableValues.get(name) ?? new Map<string, unknown>()
      tableValues.set(name, values)
      return values
    }
    const pageSize = 64
    const artifactIds = Array.from({ length: 120 }, (_, number) => `artifact-${number}`)
    const artifacts = valueFor('artifacts')
    const historyPages = valueFor('history_pages')
    const records = valueFor('records')
    for (let number = 0; number < artifactIds.length; number += 1) {
      const artifactId = artifactIds[number]!
      const rev = revision(number + 1)
      const value = commit(artifactId, 'EvidenceSet', rev, [
        { op: 'upsert', rowId: 'finding', row: { fields: { claim: String(number) } } },
      ])
      const recordId = `${artifactId}:${rev}`
      const recordKey = storageKey('workspace', 'benchmark', 'commit', recordId)
      records.set(recordKey, {
        version: 1,
        scope: 'workspace',
        scopeId: 'benchmark',
        kind: 'commit',
        id: recordId,
        originSessionId: 'benchmark-session',
        seq: number,
        hash: contentHash(value),
        value,
      })
      artifacts.set(storageKey('workspace', 'benchmark', 'artifact', artifactId), {
        version: 1,
        scope: 'workspace',
        scopeId: 'benchmark',
        artifactId,
        revisionCount: 1,
        heads: [rev],
      })
      historyPages.set(storageKey('workspace', 'benchmark', 'history-page', artifactId, '0'), {
        version: 1,
        scope: 'workspace',
        scopeId: 'benchmark',
        artifactId,
        page: 0,
        entries: [
          { id: recordId, revision: rev, seq: number, status: 'complete', parents: [], gaps: [] },
        ],
      })
    }
    const artifactPages = valueFor('artifact_pages')
    for (let page = 0; page < Math.ceil(artifactIds.length / pageSize); page += 1) {
      artifactPages.set(storageKey('workspace', 'benchmark', 'artifact-page', String(page)), {
        version: 1,
        scope: 'workspace',
        scopeId: 'benchmark',
        page,
        artifactIds: artifactIds.slice(page * pageSize, (page + 1) * pageSize),
      })
    }
    valueFor('scopes').set(storageKey('workspace', 'benchmark', 'scope'), {
      version: 1,
      scope: 'workspace',
      scopeId: 'benchmark',
      nextSeq: artifactIds.length,
      revision: artifactIds.length,
      artifactCount: artifactIds.length,
    })
    const domain = {
      global: { get: () => ({ resetComplete: true }) },
      table: (name: string) => ({
        get(id: string) {
          if (name === 'records') recordReads += 1
          return valueFor(name).get(id)
        },
        entries() {
          throw new Error('Research store operations must not enumerate tables.')
        },
        put: async (id: string, value: unknown) => void valueFor(name).set(id, value),
        deleteMany: async (ids: readonly string[]) => {
          for (const id of ids) valueFor(name).delete(id)
        },
      }),
      close: async () => {},
    }
    const ctx = {
      get: (name: string) => (name === 'storageDomain' ? { open: async () => domain } : undefined),
    } as unknown as Context
    const store = new ResearchStore(ctx)

    const page = await store.summaryPage('workspace', 'benchmark', 0, 20)
    expect(page.total).toBe(120)
    expect(page.items).toHaveLength(20)
    expect(recordReads).toBeLessThan(120)
    await store.close()
  }, 15_000)

  it('reads only the history pages intersecting the requested window', async () => {
    const scope = 'workspace'
    const scopeId = 'benchmark'
    const artifactId = 'long-history'
    const pageSize = 64
    const entryCount = 130
    const historyPages = new Map<string, unknown>()
    const records = new Map<string, unknown>()
    let historyPageReads = 0
    for (let page = 0; page < Math.ceil(entryCount / pageSize); page += 1) {
      const entries = Array.from(
        { length: Math.min(pageSize, entryCount - page * pageSize) },
        (_, offset) => {
          const seq = page * pageSize + offset
          return {
            id: `${artifactId}:${revision(seq + 1)}`,
            revision: revision(seq + 1),
            seq,
            status: 'complete',
            parents: seq === 0 ? [] : [revision(seq)],
            gaps: [],
          }
        },
      )
      historyPages.set(storageKey(scope, scopeId, 'history-page', artifactId, String(page)), {
        version: 1,
        scope,
        scopeId,
        artifactId,
        page,
        entries,
      })
      for (const entry of entries) {
        const value = commit(artifactId, 'EvidenceSet', entry.revision, [
          { op: 'upsert', rowId: 'finding', row: { fields: { claim: String(entry.seq) } } },
        ])
        records.set(storageKey(scope, scopeId, 'commit', entry.id), {
          version: 1,
          scope,
          scopeId,
          kind: 'commit',
          id: entry.id,
          originSessionId: 'benchmark-session',
          seq: entry.seq,
          hash: contentHash(value),
          value,
        })
      }
    }
    const artifactIndex = {
      version: 1,
      scope,
      scopeId,
      artifactId,
      revisionCount: entryCount,
      heads: [revision(entryCount)],
    }
    const values = new Map<string, Map<string, unknown>>([
      [
        'scopes',
        new Map([
          [
            storageKey(scope, scopeId, 'scope'),
            {
              version: 1,
              scope,
              scopeId,
              nextSeq: entryCount,
              revision: entryCount,
              artifactCount: 1,
            },
          ],
        ]),
      ],
      ['artifacts', new Map([[storageKey(scope, scopeId, 'artifact', artifactId), artifactIndex]])],
      ['history_pages', historyPages],
      ['records', records],
    ])
    const domain = {
      global: { get: () => ({ resetComplete: true }) },
      table: (name: string) => ({
        get(id: string) {
          if (name === 'history_pages') historyPageReads += 1
          return values.get(name)?.get(id)
        },
        entries() {
          throw new Error('Research history reads must not enumerate tables.')
        },
        close: async () => {},
        put: async (id: string, value: unknown) => {
          const table = values.get(name) ?? new Map<string, unknown>()
          table.set(id, value)
          values.set(name, table)
        },
        deleteMany: async () => 0,
      }),
      close: async () => {},
    }
    const context = {
      get: (name: string) => (name === 'storageDomain' ? { open: async () => domain } : undefined),
    } as unknown as Context
    const store = new ResearchStore(context)

    const result = await store.historyPage(scope, scopeId, artifactId, 0, 20)
    expect(result.total).toBe(entryCount)
    expect(result.items).toHaveLength(20)
    expect(result.items[0]?.revision).toBe(revision(entryCount))
    expect(historyPageReads).toBe(2)
    await store.close()
  })
})
