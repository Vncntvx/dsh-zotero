import { Context } from '@deepseek-ai/cordis'
import { Storage } from '@deepseek-ai/dsh-storage'
import * as JsonStorage from '@deepseek-ai/dsh-storage-json'
import * as StorageDomain from '@deepseek-ai/dsh-storage-domain'
import { afterEach, expect, it } from 'vitest'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { ResearchStore } from '../../src/research-store.js'
import { ResearchIndex } from '../../src/sources/research-index.js'
import type { ResearchCommit } from '../../src/sources/research-model.js'

let root: string | undefined
let context: Context | undefined

afterEach(async () => {
  await context?.fiber.dispose()
  context = undefined
  if (root !== undefined) await rm(root, { recursive: true, force: true })
  root = undefined
})

const revision = (number: number) => number.toString(16).padStart(64, '0')

function commit(
  artifactId: string,
  rev: string,
  changes: ResearchCommit['changes'],
  parents: string[] = [],
): ResearchCommit {
  return {
    version: 2,
    artifactId,
    kind: 'EvidenceSet',
    revision: rev,
    parents,
    inputs: [],
    stage: 'research',
    status: 'complete',
    gaps: [],
    changes,
  }
}

it('publishes a copied ancestry as one durable batch', async () => {
  root = await mkdtemp(join(tmpdir(), 'dsh-zotero-research-'))
  context = new Context()
  await context.plugin(Storage)
  await context.plugin(JsonStorage, { root: join(root, 'storage') })
  await context.plugin(StorageDomain, { backend: 'json' })
  const store = new ResearchStore(context)
  const facility = context.get('storageDomain') as unknown as {
    open: (...args: unknown[]) => Promise<{
      table(name: string): { put(id: string, value: unknown): Promise<void> }
    }>
  }
  const open = facility.open.bind(facility)
  let injected = false
  facility.open = async (...args) => {
    const domain = await open(...args)
    const batches = domain.table('batches')
    const put = batches.put.bind(batches)
    batches.put = async (id, value) => {
      if (!injected) {
        injected = true
        throw new Error('Injected copy batch failure.')
      }
      await put(id, value)
    }
    return domain
  }

  const index = new ResearchIndex()
  const base = commit('evidence', revision(60), [
    { op: 'upsert', rowId: 'finding', row: { fields: { claim: 'Initial evidence' } } },
  ])
  const head = commit(
    'evidence',
    revision(61),
    [{ op: 'upsert', rowId: 'context', row: { fields: { note: 'Follow-up' } } }],
    [base.revision],
  )
  index.restore(base, [], [], 'source-session', 0, 'workspace')
  index.restore(head, [], [], 'source-session', 1, 'workspace')

  await expect(
    store.copyArtifact('profile', 'default', 'import-session', 'evidence', undefined, index),
  ).rejects.toThrow('Injected copy batch failure.')
  expect((await store.load('profile', 'default')).size).toBe(0)

  await store.copyArtifact('profile', 'default', 'import-session', 'evidence', undefined, index)
  expect((await store.load('profile', 'default')).history('evidence')).toHaveLength(2)
  await store.copyArtifact('profile', 'default', 'import-session', 'evidence', undefined, index)
  expect((await store.load('profile', 'default')).history('evidence')).toHaveLength(2)
  await store.close()
})

it('serializes concurrent revision commits and assigns unique sequence numbers', async () => {
  root = await mkdtemp(join(tmpdir(), 'dsh-zotero-research-'))
  context = new Context()
  await context.plugin(Storage)
  await context.plugin(JsonStorage, { root: join(root, 'storage') })
  await context.plugin(StorageDomain, { backend: 'json' })
  const store = new ResearchStore(context)
  const index = new ResearchIndex()
  const first = commit('shared', revision(70), [
    { op: 'upsert', rowId: 'finding', row: { fields: { claim: 'First' } } },
  ])
  const second = {
    ...commit('shared', revision(71), [
      { op: 'upsert', rowId: 'finding', row: { fields: { claim: 'Second' } } },
    ]),
    parents: [first.revision],
  }
  index.restore(first, [], [], 'session-1', 0, 'workspace')
  index.restore(second, [], [], 'session-1', 1, 'workspace')

  await Promise.all([
    store.save('profile', 'default', 'session-1', first, index),
    store.save('profile', 'default', 'session-1', second, index),
  ])

  expect((await store.load('profile', 'default')).history('shared').map(({ seq }) => seq)).toEqual([
    1, 0,
  ])
  await store.close()
})

it('rejects a reused revision identity when its stored content differs', async () => {
  root = await mkdtemp(join(tmpdir(), 'dsh-zotero-research-'))
  context = new Context()
  await context.plugin(Storage)
  await context.plugin(JsonStorage, { root: join(root, 'storage') })
  await context.plugin(StorageDomain, { backend: 'json' })
  const store = new ResearchStore(context)
  const firstIndex = new ResearchIndex()
  const first = commit('stable', revision(80), [
    { op: 'upsert', rowId: 'finding', row: { fields: { claim: 'Original' } } },
  ])
  firstIndex.restore(first, [], [], 'session-1', 0, 'profile')
  await store.save('profile', 'default', 'session-1', first, firstIndex)

  const conflictingIndex = new ResearchIndex()
  const conflicting = commit('stable', revision(80), [
    { op: 'upsert', rowId: 'finding', row: { fields: { claim: 'Replacement' } } },
  ])
  conflictingIndex.restore(conflicting, [], [], 'session-2', 0, 'profile')

  await expect(
    store.save('profile', 'default', 'session-2', conflicting, conflictingIndex),
  ).rejects.toThrow('Research record ID conflicts with stored content.')
  expect((await store.load('profile', 'default')).history('stable')).toMatchObject([
    { revision: first.revision, status: 'complete' },
  ])
  await store.close()
})
