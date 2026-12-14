import type { Context } from '@deepseek-ai/cordis'
import { afterEach, describe, expect, it } from 'vitest'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { ResearchStore } from '../../src/research-store.js'
import { ResearchIndex } from '../../src/sources/research-index.js'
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

/**
 * Fail the second journal page write of the store's lifetime: the first save
 * lands, the second save has already written its journal index when the write
 * throws, so recovery meets an index with no pending marker.
 */
function failSecondJournalWrite(ctx: Context) {
  const facility = ctx.get('storageDomain') as unknown as {
    open: (...args: unknown[]) => Promise<{
      table(name: string): { put(id: string, value: unknown): Promise<void> }
    }>
  }
  const open = facility.open.bind(facility)
  let journalPuts = 0
  facility.open = async (...args) => {
    const domain = await open(...args)
    if ((args[0] as { name?: string }).name !== 'zotero_research_paged_store') return domain
    const pages = domain.table('journal_pages')
    const put = pages.put.bind(pages)
    pages.put = async (id, value) => {
      journalPuts += 1
      if (journalPuts === 2) throw new Error('Injected journal write failure.')
      await put(id, value)
    }
    return domain
  }
}

describe('research store appends after a failed journal write', () => {
  it('keeps appending new artifacts', async () => {
    root = await mkdtemp(join(tmpdir(), 'dsh-zotero-research-'))
    const firstContext = await storageContext()
    const store = new ResearchStore(firstContext)
    failSecondJournalWrite(firstContext)
    const save = async (artifactId: string, number: number) => {
      const index = new ResearchIndex()
      const value = commit(artifactId, 'EvidenceSet', revision(number), [
        { op: 'upsert', rowId: 'finding', row: { fields: { claim: artifactId } } },
      ])
      index.restore(value, [], [], 'source-session', number, 'workspace')
      await store.save('workspace', 'append-workspace', 'source-session', value, index)
    }

    await save('alpha', 1)
    await expect(save('beta', 2)).rejects.toThrow('Injected journal write failure.')
    expect(
      (await store.load('workspace', 'append-workspace')).summaries().map(({ id }) => id),
    ).toEqual(['alpha'])
    await save('gamma', 3)
    expect(
      (await store.load('workspace', 'append-workspace')).summaries().map(({ id }) => id),
    ).toEqual(['alpha', 'gamma'])
    await store.close()
    await firstContext.fiber.dispose()

    const secondContext = await storageContext()
    const reopened = new ResearchStore(secondContext)
    expect(
      (await reopened.load('workspace', 'append-workspace')).summaries().map(({ id }) => id),
    ).toEqual(['alpha', 'gamma'])
    await reopened.close()
  })

  it('keeps appending revisions', async () => {
    root = await mkdtemp(join(tmpdir(), 'dsh-zotero-research-'))
    const ctx = await storageContext()
    const store = new ResearchStore(ctx)
    failSecondJournalWrite(ctx)
    const index = new ResearchIndex()
    const first = commit('chain', 'EvidenceSet', revision(1), [
      { op: 'upsert', rowId: 'finding', row: { fields: { claim: 'one' } } },
    ])
    index.restore(first, [], [], 'source-session', 1, 'workspace')
    await store.save('workspace', 'revision-workspace', 'source-session', first, index)
    const second = commit(
      'chain',
      'EvidenceSet',
      revision(2),
      [{ op: 'upsert', rowId: 'finding', row: { fields: { claim: 'two' } } }],
      [],
      [revision(1)],
    )
    index.restore(second, [], [], 'source-session', 2, 'workspace')
    await expect(
      store.save('workspace', 'revision-workspace', 'source-session', second, index),
    ).rejects.toThrow('Injected journal write failure.')
    const third = commit(
      'chain',
      'EvidenceSet',
      revision(3),
      [{ op: 'upsert', rowId: 'finding', row: { fields: { claim: 'three' } } }],
      [],
      [revision(1)],
    )
    index.restore(third, [], [], 'source-session', 3, 'workspace')
    await store.save('workspace', 'revision-workspace', 'source-session', third, index)

    const restored = await store.load('workspace', 'revision-workspace')
    expect(restored.history('chain').map(({ revision: value }) => value)).toEqual([
      revision(3),
      revision(1),
    ])
    expect(restored.get('chain')?.rows.get('finding')?.fields.claim).toBe('three')
    await store.close()
  })
})
