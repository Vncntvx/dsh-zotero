/** Generation indexes bound receipt deletion to the requested generation. */
import { randomUUID } from 'node:crypto'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { ENRICHMENT_DEFAULTS } from '../../src/enrichment-preferences.ts'
import { DiskParseJobPersistence, type ParseJobRecord } from '../../src/enrichment/parse-jobs.ts'
import { parseDigest } from '../../src/enrichment/parse-target.ts'
import { ZOTERO_ENRICHMENT_TASK_FAILED } from '../../src/errors.ts'

const roots: string[] = []
afterEach(async () => {
  await Promise.all(
    roots.splice(0).map(async (root) => await rm(root, { recursive: true, force: true })),
  )
})

function recordOf(generation: string): ParseJobRecord {
  return {
    version: 2,
    owner: parseDigest('owner'),
    operationId: randomUUID(),
    binding: parseDigest('binding'),
    sourceId: parseDigest('source'),
    targetLabel: 'Zotero PDF ABCD1234',
    mode: 'free',
    action: 'parse',
    generation,
    jobId: 'job-1',
    state: { kind: 'failed', code: ZOTERO_ENRICHMENT_TASK_FAILED, message: 'failed' },
  }
}

async function persistenceOf() {
  const root = await mkdtemp(join(tmpdir(), 'zotero-generation-index-'))
  roots.push(root)
  return {
    config: { ...ENRICHMENT_DEFAULTS },
    persistence: new DiskParseJobPersistence(async () => root),
  }
}

describe('generation-indexed parsing receipts', () => {
  it('deletes only receipts and source generations in the keyed generation directory', async () => {
    const { config, persistence } = await persistenceOf()
    const wanted = randomUUID()
    const retained = randomUUID()
    const first = recordOf(wanted)
    const second = recordOf(wanted)
    const other = recordOf(retained)
    const sourceA = parseDigest('source-a')
    const sourceB = parseDigest('source-b')

    await Promise.all([
      persistence.put(config, first),
      persistence.put(config, second),
      persistence.put(config, other),
      persistence.putGeneration(config, sourceA, wanted),
      persistence.putGeneration(config, sourceB, retained),
    ])

    expect(await persistence.deleteByGeneration(config, wanted)).toBe(3)
    expect(await persistence.get(config, first.owner, first.operationId)).toBeUndefined()
    expect(await persistence.get(config, second.owner, second.operationId)).toBeUndefined()
    expect(await persistence.get(config, other.owner, other.operationId)).toEqual(other)
    expect(await persistence.generation(config, sourceA)).toBeUndefined()
    expect(await persistence.generation(config, sourceB)).toBe(retained)
  })

  it('moves an operation receipt between generation indexes when its record changes', async () => {
    const { config, persistence } = await persistenceOf()
    const previous = recordOf(randomUUID())
    const next = { ...previous, generation: randomUUID(), jobId: 'job-2' }
    await persistence.put(config, previous)
    await persistence.put(config, next)

    expect(await persistence.deleteByGeneration(config, previous.generation)).toBe(0)
    expect(await persistence.get(config, next.owner, next.operationId)).toEqual(next)
    expect(await persistence.deleteByGeneration(config, next.generation)).toBe(1)
  })
})
