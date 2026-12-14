import { Context } from '@deepseek-ai/cordis'
import { Storage } from '@deepseek-ai/dsh-storage'
import * as JsonStorage from '@deepseek-ai/dsh-storage-json'
import * as StorageDomain from '@deepseek-ai/dsh-storage-domain'
import { afterEach, describe, expect, it } from 'vitest'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { ResearchStore } from '../../src/research-store.js'
import { ResearchIndex, sourceIdFor } from '../../src/sources/research-index.js'
import type { ResearchCommit, ResearchSource } from '../../src/sources/research-model.js'

let root: string | undefined
const contexts: Context[] = []

afterEach(async () => {
  for (const ctx of contexts) await ctx.fiber.dispose()
  contexts.length = 0
  if (root !== undefined) await rm(root, { recursive: true, force: true })
  root = undefined
})

async function storageContext() {
  const ctx = new Context()
  contexts.push(ctx)
  await ctx.plugin(Storage)
  await ctx.plugin(JsonStorage, { root: join(root!, 'storage') })
  await ctx.plugin(StorageDomain, { backend: 'json' })
  return ctx
}

const revision = (number: number) => number.toString(16).padStart(64, '0')

function commit(
  artifactId: string,
  kind: ResearchCommit['kind'],
  rev: string,
  changes: ResearchCommit['changes'],
  inputs: ResearchCommit['inputs'] = [],
  parents: string[] = [],
): ResearchCommit {
  return {
    version: 2,
    artifactId,
    kind,
    revision: rev,
    parents,
    inputs,
    stage: 'research',
    status: 'complete',
    gaps: [],
    changes,
  }
}

describe('research store integrity', () => {
  it('rejects incomplete persisted ancestry and closed storage operations', async () => {
    root = await mkdtemp(join(tmpdir(), 'dsh-zotero-research-'))
    const ctx = await storageContext()
    const store = new ResearchStore(ctx)
    const index = new ResearchIndex()
    const dangling = commit(
      'dangling',
      'EvidenceSet',
      revision(40),
      [{ op: 'upsert', rowId: 'finding', row: { fields: { claim: 'Evidence' } } }],
      [{ artifactId: 'missing-parent', revision: revision(41) }],
    )
    await store.save('workspace', 'stable-workspace', 'source-session', dangling, index)
    await expect(store.load('workspace', 'stable-workspace')).rejects.toThrow(
      'ancestry is incomplete or invalid',
    )
    await expect(
      store.loadArtifactPage('workspace', 'stable-workspace', 'dangling'),
    ).rejects.toThrow('Stored research ancestry is incomplete')
    await expect(
      store.copyArtifact('profile', 'default', 'import-session', 'missing', undefined, index),
    ).rejects.toThrow('was not found')
    await store.close()
    await expect(store.load('workspace', 'stable-workspace')).rejects.toThrow('shutting down')
  })

  it('clears a rejected domain opening so a later read can retry', async () => {
    root = await mkdtemp(join(tmpdir(), 'dsh-zotero-research-'))
    const ctx = await storageContext()
    const store = new ResearchStore(ctx)
    const facility = ctx.get('storageDomain') as unknown as {
      open: () => Promise<unknown>
    }
    const open = facility.open.bind(facility)
    facility.open = (() =>
      Promise.reject(new Error('domain temporarily unavailable'))) as typeof facility.open

    await expect(store.load('workspace', 'stable-workspace')).rejects.toThrow(
      'domain temporarily unavailable',
    )
    facility.open = open as typeof facility.open
    await expect(store.load('workspace', 'stable-workspace')).resolves.toMatchObject({ size: 0 })
    await store.close()
  })

  it('rejects modified durable records whose content hash no longer matches', async () => {
    root = await mkdtemp(join(tmpdir(), 'dsh-zotero-research-'))
    const ctx = await storageContext()
    const store = new ResearchStore(ctx)
    const facility = ctx.get('storageDomain') as unknown as {
      open: (...args: unknown[]) => Promise<unknown>
    }
    let opened: unknown
    const open = facility.open.bind(facility)
    facility.open = (async (...args: Parameters<typeof facility.open>) => {
      const domain = await open(...args)
      if ((args[0] as { name?: string } | undefined)?.name === 'zotero_research_paged_store')
        opened = domain
      return domain
    }) as typeof facility.open
    const value = commit('hash-check', 'EvidenceSet', revision(60), [
      { op: 'upsert', rowId: 'finding', row: { fields: { claim: 'Observed' } } },
    ])
    const index = new ResearchIndex()
    index.restore(value)
    await store.save('workspace', 'stable-workspace', 'source-session', value, index)

    const records = (
      opened as {
        table(name: string): {
          entries(): IterableIterator<[string, unknown]>
          put(id: string, value: unknown): Promise<void>
        }
      }
    ).table('records')
    const [id, raw] = records.entries().next().value!
    const stored = raw as { hash: string; value: ResearchCommit }
    await records.put(id, { ...stored, value: { ...stored.value, stage: 'tampered' } })

    await expect(store.load('workspace', 'stable-workspace')).rejects.toThrow(
      'Stored research record hash does not match its value',
    )
    await expect(
      store.loadArtifactPage('workspace', 'stable-workspace', 'hash-check'),
    ).rejects.toThrow('Stored research record hash does not match its value')
    await store.close()
  })

  it('rejects corrupted source and search records while loading one artifact', async () => {
    root = await mkdtemp(join(tmpdir(), 'dsh-zotero-research-'))
    const ctx = await storageContext()
    const store = new ResearchStore(ctx)
    const facility = ctx.get('storageDomain') as unknown as {
      open: (...args: unknown[]) => Promise<unknown>
    }
    let opened: unknown
    const open = facility.open.bind(facility)
    facility.open = (async (...args: Parameters<typeof facility.open>) => {
      const domain = await open(...args)
      if ((args[0] as { name?: string } | undefined)?.name === 'zotero_research_paged_store')
        opened = domain
      return domain
    }) as typeof facility.open

    const source: ResearchSource = {
      id: sourceIdFor('source-session', 'search-call:0'),
      callId: 'search-call',
      originSessionId: 'source-session',
      originTool: 'zotero_search',
      ref: '10.1000/example',
      kind: 'metadata',
      text: 'Observed search result',
    }
    const index = new ResearchIndex()
    index.addSource(source)
    index.searches.set('search-call', {
      id: 'search-call',
      callId: 'search-call',
      sessionId: 'source-session',
      tool: 'zotero_search',
      query: 'example query',
      returned: 1,
      failed: false,
      observedAt: 1,
    })
    const value = commit('manifest', 'SearchManifest', revision(61), [
      {
        op: 'upsert',
        rowId: 'query',
        row: {
          fields: { callId: 'search-call', query: 'example query' },
          sources: [{ sourceId: source.id }],
        },
      },
    ])
    await store.save('workspace', 'integrity-workspace', 'source-session', value, index)

    const records = (
      opened as {
        table(name: string): {
          entries(): IterableIterator<[string, unknown]>
          put(id: string, value: unknown): Promise<void>
          deleteMany(ids: readonly string[]): Promise<unknown>
        }
      }
    ).table('records')
    const sourceRecord = [...records.entries()].find(
      ([, raw]) => (raw as { kind?: string }).kind === 'source',
    )!
    const storedSource = sourceRecord[1] as { value: ResearchSource }
    await records.put(sourceRecord[0], {
      ...storedSource,
      value: { ...storedSource.value, text: 'Tampered source' },
    })
    await expect(
      store.loadArtifactPage('workspace', 'integrity-workspace', 'manifest'),
    ).rejects.toThrow('Stored research source record is missing or invalid')
    await records.put(sourceRecord[0], storedSource)

    const searchRecord = [...records.entries()].find(
      ([, raw]) => (raw as { kind?: string }).kind === 'search',
    )!
    const storedSearch = searchRecord[1] as {
      value: { query?: string }
    }
    await records.put(searchRecord[0], {
      ...storedSearch,
      value: { ...storedSearch.value, query: 'Tampered query' },
    })
    await expect(
      store.loadArtifactPage('workspace', 'integrity-workspace', 'manifest'),
    ).rejects.toThrow('Stored research search record is missing or invalid')
    await records.put(searchRecord[0], storedSearch)

    await records.put(sourceRecord[0], {
      ...storedSource,
      value: { ...storedSource.value, text: 'Tampered source' },
    })
    await expect(store.load('workspace', 'integrity-workspace')).rejects.toThrow(
      'Stored research source record is invalid',
    )
    await records.put(sourceRecord[0], storedSource)

    await records.put(searchRecord[0], {
      ...storedSearch,
      value: { ...storedSearch.value, query: 'Tampered query' },
    })
    await expect(store.load('workspace', 'integrity-workspace')).rejects.toThrow(
      'Stored research search record is invalid',
    )
    await records.put(searchRecord[0], storedSearch)
    await records.deleteMany([searchRecord[0]])
    await expect(store.load('workspace', 'integrity-workspace')).resolves.toMatchObject({
      summaries: expect.any(Function),
    })
    await store.close()
  })

  it('restores an artifact head through parent history and row removals', async () => {
    root = await mkdtemp(join(tmpdir(), 'dsh-zotero-research-'))
    const ctx = await storageContext()
    const parent = commit('lineage', 'EvidenceSet', revision(80), [
      { op: 'upsert', rowId: 'finding', row: { fields: { claim: 'Evidence' } } },
      { op: 'upsert', rowId: 'method', row: { fields: { method: 'Review' } } },
    ])
    const child = commit(
      'lineage',
      'EvidenceSet',
      revision(81),
      [{ op: 'remove', rowId: 'finding' }],
      [],
      [parent.revision],
    )
    const index = new ResearchIndex()
    index.restore(parent)
    index.restore(child)
    expect(index.get('lineage', child.revision)).toBeDefined()
    const store = new ResearchStore(ctx)

    await store.save('workspace', 'lineage-workspace', 'session', parent, index)
    await store.save('workspace', 'lineage-workspace', 'session', child, index)
    const restored = await store.loadArtifactPage('workspace', 'lineage-workspace', 'lineage')

    expect(restored.index.get('lineage', child.revision)?.rows.size).toBe(1)
    await store.close()
  })

  it('closes a partially initialized domain and allows initialization to retry', async () => {
    let resetComplete = false
    let closeCount = 0
    const primary = {
      global: {
        get: () => ({ resetComplete }),
        set: async (value: { resetComplete: boolean }) => {
          resetComplete = value.resetComplete
        },
      },
      table: () => ({
        get: () => undefined,
        keys: () => [],
        entries: () => [],
        put: async () => {},
        deleteMany: async () => 0,
      }),
      close: async () => {
        closeCount += 1
      },
    }
    let failMigrationOpen = true
    const facility = {
      open: async (definition: { name?: string }) => {
        if (definition.name === 'zotero_research_paged_store') return primary
        if (failMigrationOpen) throw new Error('migration storage unavailable')
        return { close: async () => {} }
      },
    }
    const ctx = {
      get: (name: string) => (name === 'storageDomain' ? facility : undefined),
    } as unknown as Context
    const store = new ResearchStore(ctx)

    await expect(store.load('workspace', 'retry-initialization')).rejects.toThrow(
      'migration storage unavailable',
    )
    expect(closeCount).toBe(1)

    failMigrationOpen = false
    resetComplete = true
    await expect(store.load('workspace', 'retry-initialization')).resolves.toMatchObject({
      size: 0,
    })
    await store.close()
  })

  it('reports missing ancestry while copying a partially available index', async () => {
    const upstream = commit('upstream', 'ResearchQuestion', revision(70), [
      { op: 'upsert', rowId: 'protocol', row: { fields: { question: 'Question' } } },
    ])
    const output = commit(
      'output',
      'EvidenceSet',
      revision(71),
      [{ op: 'upsert', rowId: 'finding', row: { fields: { claim: 'Evidence' } } }],
      [{ artifactId: 'upstream', revision: upstream.revision }],
    )
    const index = new ResearchIndex()
    index.restore(upstream)
    index.restore(output)
    const get = index.get.bind(index)
    index.get = (id, selectedRevision) =>
      id === 'upstream' ? undefined : get(id, selectedRevision)

    await expect(
      new ResearchStore(new Context()).copyArtifact(
        'profile',
        'default',
        'import-session',
        'output',
        undefined,
        index,
      ),
    ).rejects.toThrow('Research ancestry is incomplete')
  })
})
