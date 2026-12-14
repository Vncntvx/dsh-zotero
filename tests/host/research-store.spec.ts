import { Context } from '@deepseek-ai/cordis'
import { afterEach, describe, expect, it } from 'vitest'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { ResearchStore } from '../../src/research-store.js'
import { ResearchIndex, sourceIdFor } from '../../src/sources/research-index.js'
import type { ResearchSource } from '../../src/sources/research-model.js'
import { commit, openResearchStorage, revision } from '../helpers/research-store-disk.js'

let root: string | undefined
const contexts: Context[] = []

afterEach(async () => {
  for (const ctx of contexts) await ctx.fiber.dispose()
  contexts.length = 0
  if (root !== undefined) await rm(root, { recursive: true, force: true })
  root = undefined
})

async function storageContext() {
  const ctx = await openResearchStorage(root!)
  contexts.push(ctx)
  return ctx
}

describe('durable research artifacts', () => {
  it.each(['source', 'search', 'commit'] as const)(
    'recovers a failed %s record write before serving the artifact',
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
        id: sourceIdFor('source-session', 'search-call:0'),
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
      const recovered = await store.load('workspace', 'retry-workspace')
      expect(recovered.summaries()).toMatchObject([
        { id: 'manifest', status: 'complete', stage: 'research' },
      ])

      await store.save('workspace', 'retry-workspace', 'source-session', value, index)
      const restored = await store.load('workspace', 'retry-workspace')
      expect(restored.summaries()).toMatchObject([
        { id: 'manifest', status: 'complete', stage: 'research' },
      ])
      expect(restored.source(source.id)?.text).toBe('Observed search result')
      expect(restored.searches.get('search-call')?.query).toBe('example query')
      await store.close()
    },
  )

  it('reopens workspace records and imports their full ancestry and source evidence into profile', async () => {
    root = await mkdtemp(join(tmpdir(), 'dsh-zotero-research-'))
    const firstContext = await storageContext()
    const firstStore = new ResearchStore(firstContext)
    const source: ResearchSource = {
      id: sourceIdFor('source-session', 'read-call:0'),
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
    expect(await secondStore.revision('workspace', 'stable-workspace')).toBe(3)
    expect(await secondStore.summaryPage('workspace', 'stable-workspace', 0, 2)).toMatchObject({
      total: 3,
      items: [{ id: 'question' }, { id: 'manifest' }],
    })
    expect(
      await secondStore.historyPage('workspace', 'stable-workspace', 'evidence', 0, 1),
    ).toMatchObject({ total: 1, items: [{ revision: evidence.revision }] })
    expect(
      await secondStore.historyPage('workspace', 'stable-workspace', 'missing', 0, 20),
    ).toMatchObject({ total: 0, items: [] })
    expect(
      await secondStore.historyPage('workspace', 'stable-workspace', 'evidence', 5, 20),
    ).toMatchObject({ total: 1, items: [] })
    expect(
      (await secondStore.loadArtifactPage('workspace', 'stable-workspace', 'evidence')).revision,
    ).toBe(3)
    expect(
      (
        await secondStore.loadArtifactPage(
          'workspace',
          'stable-workspace',
          'evidence',
          evidence.revision,
        )
      ).index
        .get('evidence', evidence.revision)
        ?.rows.get('finding')?.fields.claim,
    ).toBe('A change occurred')
    expect(
      (await secondStore.loadArtifactPage('workspace', 'stable-workspace', 'missing')).index.size,
    ).toBe(0)
    expect(workspace.get('evidence')?.rows.get('finding')?.sources).toEqual([
      { sourceId: source.id, quote: 'Observed passage' },
    ])
    expect(workspace.source(source.id)).toMatchObject({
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
    expect(profile.source(source.id)?.originSessionId).toBe('source-session')
    expect(profile.searches.get('failed-search')?.failed).toBe(true)
    await secondStore.close()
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

  it('persists one canonical source ID per origin session and never remaps the call-local ID', async () => {
    root = await mkdtemp(join(tmpdir(), 'dsh-zotero-research-'))
    const ctx = await storageContext()
    const store = new ResearchStore(ctx)
    const index = new ResearchIndex()
    for (const [number, sessionId] of ['session-a', 'session-b'].entries()) {
      const id = sourceIdFor(sessionId, 'shared-call:0')
      const source: ResearchSource = {
        id,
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
          row: { fields: { claim: sessionId }, sources: [{ sourceId: id }] },
        },
      ])
      index.restore(artifact, [], [], sessionId, number, 'workspace')
      await store.save('workspace', 'shared-workspace', sessionId, artifact, index)
    }
    const restored = await store.load('workspace', 'shared-workspace')
    expect(restored.sources.size).toBe(2)
    expect(restored.source(sourceIdFor('session-a', 'shared-call:0'))?.text).toBe(
      'Evidence from session-a',
    )
    expect(restored.source(sourceIdFor('session-b', 'shared-call:0'))?.text).toBe(
      'Evidence from session-b',
    )
    expect(restored.source('shared-call:0')).toBeUndefined()
    await store.close()
  })
})
