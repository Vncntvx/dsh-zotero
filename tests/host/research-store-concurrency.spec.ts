import { Context } from '@deepseek-ai/cordis'
import {
  MemorySessionDataService,
  createUnpublishedSession,
} from '@deepseek-ai/dsh-agent-loop-testkit'
import { SessionId } from '@deepseek-ai/dsh-session'
import { Storage } from '@deepseek-ai/dsh-storage'
import * as JsonStorage from '@deepseek-ai/dsh-storage-json'
import * as StorageDomain from '@deepseek-ai/dsh-storage-domain'
import { afterEach, describe, expect, it } from 'vitest'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { ResearchStore, resolveResearchLocation } from '../../src/research-store.js'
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
  await ctx.plugin(MemorySessionDataService)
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

describe('durable research concurrency', () => {
  it('serializes concurrent revision sequence allocation within a durable scope', async () => {
    root = await mkdtemp(join(tmpdir(), 'dsh-zotero-research-'))
    const ctx = await storageContext()
    const store = new ResearchStore(ctx)
    const index = new ResearchIndex()
    const first = commit('first', 'EvidenceSet', revision(40), [
      { op: 'upsert', rowId: 'row', row: { fields: { claim: 'first' } } },
    ])
    const second = commit('second', 'EvidenceSet', revision(41), [
      { op: 'upsert', rowId: 'row', row: { fields: { claim: 'second' } } },
    ])
    index.restore(first, [], [], 'session', 0, 'workspace')
    index.restore(second, [], [], 'session', 1, 'workspace')

    await Promise.all([
      store.save('workspace', 'workspace-id', 'session', first, index),
      store.save('workspace', 'workspace-id', 'session', second, index),
    ])

    const stored = await store.load('workspace', 'workspace-id')
    expect(stored.size).toBe(2)
    await store.close()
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

    const session = await createUnpublishedSession(ctx, { id: SessionId('without-workspace') })
    await expect(resolveResearchLocation(ctx, session, 'workspace')).rejects.toThrow(
      'not attached to a Workspace',
    )
    const unavailable = new ResearchStore(new Context())
    await expect(unavailable.load('profile', 'default')).rejects.toThrow('requires storageDomain')
  })
})
