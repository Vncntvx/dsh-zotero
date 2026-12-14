import { createHash } from 'node:crypto'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Context } from '@deepseek-ai/cordis'
import { MemorySessionDataService } from '@deepseek-ai/dsh-agent-loop-testkit'
import { Storage } from '@deepseek-ai/dsh-storage'
import * as JsonStorage from '@deepseek-ai/dsh-storage-json'
import { defineDomain, domainTable } from '@deepseek-ai/dsh-storage-domain'
import * as StorageDomain from '@deepseek-ai/dsh-storage-domain'
import { afterEach, expect, it } from 'vitest'
import { z } from 'zod'
import { ResearchStore } from '../../src/research-store.js'
import { ResearchIndex } from '../../src/sources/research-index.js'
import {
  researchCommit,
  researchSearchAttempt,
  researchSource,
} from '../../src/sources/research-model.js'
import type { ResearchCommit } from '../../src/sources/research-model.js'
import { stableJson } from '../../src/stable-json.js'

let root: string | undefined
let context: Context | undefined

afterEach(async () => {
  await context?.fiber.dispose()
  context = undefined
  if (root !== undefined) await rm(root, { recursive: true, force: true })
  root = undefined
})

const revision = (number: number) => number.toString(16).padStart(64, '0')
const legacyHash = (value: unknown) => createHash('sha256').update(stableJson(value)).digest('hex')

const legacyRecord = z.discriminatedUnion('kind', [
  z.strictObject({
    version: z.literal(1),
    scope: z.enum(['workspace', 'profile']),
    scopeId: z.string(),
    kind: z.literal('commit'),
    id: z.string(),
    originSessionId: z.string(),
    seq: z.number().int(),
    hash: z.hash('sha256'),
    value: researchCommit,
  }),
  z.strictObject({
    version: z.literal(1),
    scope: z.enum(['workspace', 'profile']),
    scopeId: z.string(),
    kind: z.literal('source'),
    id: z.string(),
    hash: z.hash('sha256'),
    value: researchSource,
  }),
  z.strictObject({
    version: z.literal(1),
    scope: z.enum(['workspace', 'profile']),
    scopeId: z.string(),
    kind: z.literal('search'),
    id: z.string(),
    hash: z.hash('sha256'),
    value: researchSearchAttempt,
  }),
])
const legacyDomain = defineDomain({
  name: 'zotero_research_artifacts',
  version: 2,
  layout: 'per-record',
  invalidRecords: 'backup-and-skip',
  tables: {
    records: domainTable(legacyRecord),
    batches: domainTable(
      z.strictObject({
        version: z.literal(1),
        scope: z.enum(['workspace', 'profile']),
        scopeId: z.string(),
        kind: z.literal('copy-batch'),
        id: z.string(),
        hash: z.hash('sha256'),
        records: z.array(legacyRecord),
      }),
    ),
    heads: domainTable(
      z.strictObject({
        version: z.literal(1),
        scope: z.enum(['workspace', 'profile']),
        scopeId: z.string(),
        artifactId: z.string(),
        heads: z.array(z.hash('sha256')).max(16),
      }),
    ),
  },
})

function commit(artifactId: string, rev: string): ResearchCommit {
  return {
    version: 2,
    artifactId,
    kind: 'EvidenceSet',
    revision: rev,
    parents: [],
    inputs: [],
    stage: 'research',
    status: 'complete',
    gaps: [],
    changes: [{ op: 'upsert', rowId: 'finding', row: { fields: { claim: artifactId } } }],
  }
}

it('clears v2 durable data once before serving the indexed store', async () => {
  root = await mkdtemp(join(tmpdir(), 'dsh-zotero-research-'))
  context = new Context()
  await context.plugin(MemorySessionDataService)
  await context.plugin(Storage)
  await context.plugin(JsonStorage, { root: join(root, 'storage') })
  await context.plugin(StorageDomain, { backend: 'json' })
  const facility = context.get('storageDomain')!
  const old = await facility.open(legacyDomain)
  const value = commit('legacy', revision(39))
  const record = {
    version: 1 as const,
    scope: 'profile' as const,
    scopeId: 'default',
    kind: 'commit' as const,
    id: `legacy:${value.revision}`,
    originSessionId: 'old-session',
    seq: 0,
    hash: legacyHash(value),
    value,
  }
  await old.table('records').put('old-record', record)
  await old.table('batches').put('old-batch', {
    version: 1,
    scope: 'profile',
    scopeId: 'default',
    kind: 'copy-batch',
    id: 'old-batch',
    hash: legacyHash([record]),
    records: [record],
  })
  await old.table('heads').put('old-head', {
    version: 1,
    scope: 'profile',
    scopeId: 'default',
    artifactId: 'legacy',
    heads: [value.revision],
  })
  await old.close()

  const store = new ResearchStore(context)
  await expect(store.load('profile', 'default')).resolves.toMatchObject({ size: 0 })
  const current = commit('current', revision(40))
  const index = new ResearchIndex()
  index.restore(current)
  await store.save('profile', 'default', 'current-session', current, index)
  await store.close()

  const reopened = new ResearchStore(context)
  expect((await reopened.load('profile', 'default')).history('current')).toHaveLength(1)
  await reopened.close()
  const cleared = await facility.open(legacyDomain)
  expect(cleared.table('records').size).toBe(0)
  expect(cleared.table('batches').size).toBe(0)
  expect(cleared.table('heads').size).toBe(0)
  await cleared.close()
})
