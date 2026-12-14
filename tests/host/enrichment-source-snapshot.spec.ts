/** Source snapshots are revision-cached, immutable, bounded, and stable under concurrent publication. */
import { describe, expect, it, vi } from 'vitest'
import { ParsedArtifactStore } from '../../src/enrichment/artifact-store.ts'
import { sourceKeyOf } from '../../src/enrichment/source-stamp.ts'
import { deferred } from '../helpers/sync.ts'
import { memoryFiles, NEXT_GENERATION } from './support/enrichment-parse-domain.ts'
import { SOURCE_KEY, SOURCE_RECORD } from './support/enrichment-artifacts.ts'

const OTHER = sourceKeyOf('https://example.org/other.pdf')
const OTHER_RECORD = {
  ...SOURCE_RECORD,
  cacheKey: 'b'.repeat(64),
  generation: NEXT_GENERATION,
}

describe('parsed source snapshots', () => {
  it('reuses an immutable snapshot until the journal revision changes', async () => {
    const fs = memoryFiles()
    const store = new ParsedArtifactStore('/root', fs.deps)
    await store.putSource(SOURCE_KEY, SOURCE_RECORD)

    const first = await store.snapshot()
    const readsBeforeHit = vi.mocked(fs.deps.readFile).mock.calls.length
    const second = await store.snapshot()

    expect(second).toBe(first)
    expect(vi.mocked(fs.deps.readFile).mock.calls.length).toBe(readsBeforeHit + 2)
    expect(Object.isFrozen(first)).toBe(true)
    expect(Object.isFrozen(first.sources[SOURCE_KEY])).toBe(true)
    expect(Reflect.set(first.sources, OTHER, OTHER_RECORD)).toBe(false)

    await store.putSource(OTHER, OTHER_RECORD)
    const next = await store.snapshot()
    expect(next).not.toBe(first)
    expect(next.sources).toEqual({ [SOURCE_KEY]: SOURCE_RECORD, [OTHER]: OTHER_RECORD })
  })

  it('coalesces concurrent cold reads for the same revision', async () => {
    const fs = memoryFiles()
    const store = new ParsedArtifactStore('/root', fs.deps)
    await store.putSource(SOURCE_KEY, SOURCE_RECORD)
    vi.mocked(fs.deps.readdir!).mockClear()

    const [first, second] = await Promise.all([store.snapshot(), store.snapshot()])

    expect(first).toBe(second)
    expect(fs.deps.readdir).toHaveBeenCalledTimes(1)
  })

  it('caps source-record cold reads at eight concurrent operations', async () => {
    const fs = memoryFiles()
    const store = new ParsedArtifactStore('/root', fs.deps)
    const sourceKeys = Array.from({ length: 17 }, (_, index) =>
      sourceKeyOf(`https://example.org/paper-${index}.pdf`),
    )
    await store.putSources(sourceKeys, SOURCE_RECORD)
    const read = vi.mocked(fs.deps.readFile)
    const original = read.getMockImplementation()!
    const firstBatch = deferred<void>()
    let started = 0
    let active = 0
    let maximum = 0
    read.mockImplementation(async (path) => {
      if (path.startsWith('/root/sources/records/')) {
        started++
        active++
        maximum = Math.max(maximum, active)
        if (started === 8) firstBatch.resolve()
        await firstBatch.promise
        active--
      }
      return await original(path)
    })

    const snapshot = await store.snapshot()

    expect(Object.keys(snapshot.sources)).toHaveLength(17)
    expect(maximum).toBe(8)
  })

  it('stops taking queued source records after a cold-read failure', async () => {
    const fs = memoryFiles()
    const store = new ParsedArtifactStore('/root', fs.deps)
    const sourceKeys = Array.from({ length: 17 }, (_, index) =>
      sourceKeyOf(`https://example.org/failure-${index}.pdf`),
    )
    await store.putSources(sourceKeys, SOURCE_RECORD)
    const read = vi.mocked(fs.deps.readFile)
    const original = read.getMockImplementation()!
    const started = deferred<void>()
    const continueReads = deferred<void>()
    let recordReads = 0
    let failed = false
    read.mockImplementation(async (path) => {
      if (path.startsWith('/root/sources/records/')) {
        recordReads++
        if (recordReads === 8) started.resolve()
        await continueReads.promise
        if (!failed) {
          failed = true
          throw new Error('source read failed')
        }
      }
      return await original(path)
    })

    const snapshot = store.snapshot()
    await started.promise
    continueReads.resolve()
    await expect(snapshot).rejects.toThrow('source read failed')
    expect(recordReads).toBe(8)
  })

  it('retries the snapshot when a source publication changes the revision mid-read', async () => {
    const fs = memoryFiles()
    const store = new ParsedArtifactStore('/root', fs.deps)
    await store.putSource(SOURCE_KEY, SOURCE_RECORD)
    const read = vi.mocked(fs.deps.readFile)
    const original = read.getMockImplementation()!
    const firstRecordRead = deferred<void>()
    const continueRead = deferred<void>()
    let pause = true
    read.mockImplementation(async (path) => {
      if (pause && path.startsWith('/root/sources/records/')) {
        pause = false
        firstRecordRead.resolve()
        await continueRead.promise
      }
      return await original(path)
    })

    const reading = store.snapshot()
    await firstRecordRead.promise
    await store.putSource(OTHER, OTHER_RECORD)
    continueRead.resolve()
    const snapshot = await reading

    expect(snapshot.sources).toEqual({ [SOURCE_KEY]: SOURCE_RECORD, [OTHER]: OTHER_RECORD })
  })
})
