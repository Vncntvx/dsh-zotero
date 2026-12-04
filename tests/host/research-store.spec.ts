import { Context } from '@deepseek-ai/cordis'
import { Session, SessionId } from '@deepseek-ai/dsh-session'
import { Storage } from '@deepseek-ai/dsh-storage'
import * as JsonStorage from '@deepseek-ai/dsh-storage-json'
import * as StorageDomain from '@deepseek-ai/dsh-storage-domain'
import { afterEach, describe, expect, it } from 'vitest'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { ResearchStore, resolveResearchLocation } from '../../src/research-store.js'
import { ResearchIndex } from '../../src/sources/research-index.js'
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

describe('durable research artifacts', () => {
  it.each(['source', 'search', 'commit'] as const)(
    'retries a failed %s record write without exposing an incomplete artifact',
    async (failedKind) => {
      root = await mkdtemp(join(tmpdir(), 'dsh-zotero-research-'))
      const ctx = await storageContext()
      const store = new ResearchStore(ctx)
      const facility = ctx.get('storageDomain') as unknown as {
        open: (...args: unknown[]) => Promise<{
          table(name: string): {
            put(id: string, value: unknown): Promise<void>
          }
        }>
      }
      const open = facility.open.bind(facility)
      let injected = false
      facility.open = async (...args) => {
        const domain = await open(...args)
        const records = domain.table('records')
        const put = records.put.bind(records)
        records.put = async (id, value) => {
          if (!injected && (value as { kind?: string }).kind === failedKind) {
            injected = true
            throw new Error(`Injected ${failedKind} write failure.`)
          }
          await put(id, value)
        }
        return domain
      }

      const index = new ResearchIndex()
      const source: ResearchSource = {
        id: 'search-call:0',
        callId: 'search-call',
        originSessionId: 'source-session',
        originTool: 'zotero_search',
        ref: '10.1000/example',
        kind: 'metadata',
        text: 'Observed search result',
      }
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
      const value = commit('manifest', 'SearchManifest', revision(90), [
        {
          op: 'upsert',
          rowId: 'query',
          row: {
            origin: 'system-observation',
            fields: {
              callId: 'search-call',
              query: 'example query',
              database: 'Zotero',
              coverage: 'partial',
              returned: 1,
            },
            sources: [{ sourceId: source.id }],
          },
        },
      ])
      index.restore(value, [], [], 'source-session', 1, 'workspace')

      await expect(
        store.save('workspace', 'retry-workspace', 'source-session', value, index),
      ).rejects.toThrow(`Injected ${failedKind} write failure.`)
      const interrupted = await store.load('workspace', 'retry-workspace')
      expect(interrupted.summaries()).toEqual([])

      await store.save('workspace', 'retry-workspace', 'source-session', value, index)
      const restored = await store.load('workspace', 'retry-workspace')
      expect(restored.summaries()).toMatchObject([
        { id: 'manifest', status: 'complete', stage: 'research' },
      ])
      expect(restored.source(source.id, 'source-session')?.text).toBe('Observed search result')
      expect(restored.searches.get('search-call')?.query).toBe('example query')
      await store.close()
    },
  )

  it('reopens workspace records and imports their full ancestry and source evidence into profile', async () => {
    root = await mkdtemp(join(tmpdir(), 'dsh-zotero-research-'))
    const firstContext = await storageContext()
    const firstStore = new ResearchStore(firstContext)
    const source: ResearchSource = {
      id: 'read-call:0',
      callId: 'read-call',
      originSessionId: 'source-session',
      originTool: 'zotero_retrieve',
      serverId: 'server-one',
      ref: '10.1000/example',
      kind: 'fulltext',
      text: 'Observed passage',
      attachmentRef: 'zotero://user/0/item/QWER1234?server=server-one',
      fingerprint: revision(20),
    }
    const question = commit('question', 'ResearchQuestion', revision(1), [
      { op: 'upsert', rowId: 'protocol', row: { fields: { question: 'What changed?' } } },
    ])
    const manifest = commit(
      'manifest',
      'SearchManifest',
      revision(2),
      [
        {
          op: 'upsert',
          rowId: 'failed-search',
          row: { fields: { callId: 'failed-search', query: 'failed query' } },
        },
      ],
      [{ artifactId: 'question', revision: question.revision }],
    )
    const evidence = commit(
      'evidence',
      'EvidenceSet',
      revision(3),
      [
        {
          op: 'upsert',
          rowId: 'finding',
          row: {
            fields: { claim: 'A change occurred' },
            sources: [{ sourceId: source.id, quote: 'Observed passage' }],
          },
        },
      ],
      [
        { artifactId: 'question', revision: question.revision },
        { artifactId: 'manifest', revision: manifest.revision },
      ],
    )
    const index = new ResearchIndex()
    index.addSource(source)
    index.searches.set('failed-search', {
      id: 'failed-search',
      callId: 'failed-search',
      sessionId: 'source-session',
      tool: 'zotero_search',
      query: 'failed query',
      failed: true,
      observedAt: 10,
    })
    index.restore(question, [], [], 'source-session', 1, 'workspace')
    index.restore(manifest, [], [], 'source-session', 2, 'workspace')
    index.restore(evidence, [], [], 'source-session', 3, 'workspace')
    for (const saved of [question, manifest, evidence])
      await firstStore.save('workspace', 'stable-workspace', 'source-session', saved, index)
    await firstStore.save('workspace', 'stable-workspace', 'source-session', evidence, index)
    await firstStore.close()
    await firstContext.fiber.dispose()

    const secondContext = await storageContext()
    const secondStore = new ResearchStore(secondContext)
    const workspace = await secondStore.load('workspace', 'stable-workspace')
    expect(workspace.summaries()).toHaveLength(3)
    expect(workspace.get('evidence')?.rows.get('finding')?.sources).toEqual([
      { sourceId: source.id, quote: 'Observed passage' },
    ])
    expect(workspace.source(source.id, 'source-session')).toMatchObject({
      originSessionId: 'source-session',
      originTool: 'zotero_retrieve',
      serverId: 'server-one',
      fingerprint: revision(20),
    })
    expect(workspace.searches.get('failed-search')).toMatchObject({ failed: true })
    expect((await secondStore.load('workspace', 'other-workspace')).size).toBe(0)

    await secondStore.copyArtifact(
      'profile',
      'default',
      'import-session',
      'evidence',
      undefined,
      workspace,
    )
    const profile = await secondStore.load('profile', 'default')
    expect(
      profile
        .summaries()
        .map(({ id }) => id)
        .sort(),
    ).toEqual(['evidence', 'manifest', 'question'])
    expect(profile.originSessionId('question')).toBe('source-session')
    expect(profile.source(source.id, 'source-session')?.originSessionId).toBe('source-session')
    expect(profile.searches.get('failed-search')?.failed).toBe(true)
    await secondStore.close()
  })

  it('retains concurrent heads for explicit merge and reports unavailable durable scope', async () => {
    root = await mkdtemp(join(tmpdir(), 'dsh-zotero-research-'))
    const ctx = await storageContext()
    const store = new ResearchStore(ctx)
    const index = new ResearchIndex()
    const rootCommit = commit('question', 'ResearchQuestion', revision(1), [
      { op: 'upsert', rowId: 'protocol', row: { fields: { question: 'Initial' } } },
    ])
    const left = commit(
      'question',
      'ResearchQuestion',
      revision(2),
      [{ op: 'upsert', rowId: 'protocol', row: { fields: { question: 'Left' } } }],
      [],
      [rootCommit.revision],
    )
    const right = commit(
      'question',
      'ResearchQuestion',
      revision(3),
      [{ op: 'upsert', rowId: 'protocol', row: { fields: { question: 'Right' } } }],
      [],
      [rootCommit.revision],
    )
    for (const [seq, value] of [rootCommit, left, right].entries()) {
      index.restore(value, [], [], 'source-session', seq, 'workspace')
      await store.save('workspace', 'stable-workspace', 'source-session', value, index)
    }
    expect((await store.load('workspace', 'stable-workspace')).summaries()[0]?.status).toBe(
      'conflict',
    )
    await expect(store.load('workspace', 'missing')).resolves.toMatchObject({ size: 0 })
    await store.close()

    const session = Session.create(SessionId('without-workspace'))
    await expect(resolveResearchLocation(ctx, session, 'workspace')).rejects.toThrow(
      'not attached to a Workspace',
    )
    const unavailable = new ResearchStore(new Context())
    await expect(unavailable.load('profile', 'default')).rejects.toThrow('requires storageDomain')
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

  it('stores artifact history without unresolved source snapshots', async () => {
    root = await mkdtemp(join(tmpdir(), 'dsh-zotero-research-'))
    const ctx = await storageContext()
    const store = new ResearchStore(ctx)
    const index = new ResearchIndex()
    const initial = commit('history', 'EvidenceSet', revision(50), [
      { op: 'upsert', rowId: 'finding', row: { fields: { claim: 'Observed' } } },
      { op: 'upsert', rowId: 'context', row: { fields: { note: 'Context' } } },
    ])
    const next = commit(
      'history',
      'EvidenceSet',
      revision(51),
      [{ op: 'remove', rowId: 'finding' }],
      [],
      [initial.revision],
    )
    index.restore(initial, [], [], undefined, 1, 'workspace')
    index.restore(next, [], [], undefined, 2, 'workspace')
    await store.save('workspace', 'stable-workspace', 'source-session', initial, index)
    await store.save('workspace', 'stable-workspace', 'source-session', next, index)

    const restored = await store.load('workspace', 'stable-workspace')
    expect(restored.history('history').map(({ revision: value }) => value)).toEqual([
      next.revision,
      initial.revision,
    ])
    expect([...restored.get('history')!.rows.keys()]).toEqual(['context'])
    expect(restored.sources.size).toBe(0)
    await store.copyArtifact('profile', 'default', 'import-session', 'history', undefined, index)
    expect((await store.load('profile', 'default')).history('history')).toHaveLength(2)
    await store.close()
  })

  it('persists same call-local source IDs from different sessions without replacing evidence', async () => {
    root = await mkdtemp(join(tmpdir(), 'dsh-zotero-research-'))
    const ctx = await storageContext()
    const store = new ResearchStore(ctx)
    const index = new ResearchIndex()
    for (const [number, sessionId] of ['session-a', 'session-b'].entries()) {
      const source: ResearchSource = {
        id: 'shared-call:0',
        callId: 'shared-call',
        originSessionId: sessionId,
        ref: '10.1000/shared',
        kind: 'fulltext',
        text: `Evidence from ${sessionId}`,
      }
      index.addSource(source)
      const artifact = commit(`artifact-${sessionId}`, 'EvidenceSet', revision(number + 30), [
        {
          op: 'upsert',
          rowId: 'finding',
          row: { fields: { claim: sessionId }, sources: [{ sourceId: source.id }] },
        },
      ])
      index.restore(artifact, [], [], sessionId, number, 'workspace')
      await store.save('workspace', 'shared-workspace', sessionId, artifact, index)
    }
    const restored = await store.load('workspace', 'shared-workspace')
    expect(restored.sources.size).toBe(2)
    expect(restored.source('shared-call:0', 'session-a')?.text).toBe('Evidence from session-a')
    expect(restored.source('shared-call:0', 'session-b')?.text).toBe('Evidence from session-b')
    await store.close()
  })
})
