import { createHash } from 'node:crypto'
import { Context } from '@deepseek-ai/cordis'
import { Storage } from '@deepseek-ai/dsh-storage'
import * as JsonStorage from '@deepseek-ai/dsh-storage-json'
import * as StorageDomain from '@deepseek-ai/dsh-storage-domain'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { ResearchStore } from '../../src/research-store.js'
import { ResearchIndex } from '../../src/sources/research-index.js'
import type { ResearchCommit } from '../../src/sources/research-model.js'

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

describe('research store integrity', () => {
  it('restores long ancestry with work proportional to the number of commits', async () => {
    const size = 1_000
    let previous: string | undefined
    const records = Array.from({ length: size }, (_, seq) => {
      const rev = revision(seq)
      const value = commit(
        'benchmark-chain',
        'EvidenceSet',
        rev,
        [{ op: 'upsert', rowId: 'finding', row: { fields: { claim: String(seq) } } }],
        [],
        previous === undefined ? [] : [previous],
      )
      previous = rev
      return {
        version: 1,
        scope: 'workspace',
        scopeId: 'benchmark',
        kind: 'commit',
        id: `${value.artifactId}:${value.revision}`,
        originSessionId: 'benchmark-session',
        seq: size - seq,
        hash: contentHash(value),
        value,
      }
    })
    const recordTable = {
      entries: () =>
        records.map((record, index) => [`${index}`, record] as const)[Symbol.iterator](),
    }
    const batchTable = { entries: () => [][Symbol.iterator]() }
    const domain = {
      table: (name: string) => (name === 'records' ? recordTable : batchTable),
      close: async () => undefined,
    }
    const storageDomain = { open: async () => domain }
    const context = {
      get: (name: string) => (name === 'storageDomain' ? storageDomain : undefined),
    } as unknown as Context
    const store = new ResearchStore(context)
    const get = vi.spyOn(ResearchIndex.prototype, 'get')

    const loaded = await store.load('workspace', 'benchmark')
    const getCalls = get.mock.calls.length
    get.mockRestore()

    expect(loaded.history('benchmark-chain')).toHaveLength(size)
    expect(getCalls).toBeLessThan(size * 10)
    await store.close()
  })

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
      opened = await open(...args)
      return opened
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
