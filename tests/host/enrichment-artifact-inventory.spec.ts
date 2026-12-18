/** Inventory scans keep bounded concurrency, stable order, and abort promptly. */
import { describe, expect, it, vi } from 'vitest'
import { deferred } from '../helpers/sync.ts'
import { ParsedArtifactStore } from '../../src/enrichment/artifact-store.ts'
import { memoryFiles } from './support/enrichment-parse-domain.ts'
import { ARTIFACT } from './support/enrichment-artifacts.ts'

function storeOf(): ParsedArtifactStore {
  return new ParsedArtifactStore('/root', memoryFiles().deps)
}

describe('parsed artifact inventory scanning', () => {
  it('reads inventory metadata with bounded concurrency and preserves order', async () => {
    const store = storeOf()
    const ids = Array.from({ length: 24 }, (_, index) => (index + 1).toString(16).padStart(64, '0'))
    for (const id of ids) await store.put(id, ARTIFACT)
    const original = store.metaFor.bind(store)
    let active = 0
    let max = 0
    const gates: Array<ReturnType<typeof deferred<void>>> = []
    store.metaFor = vi.fn(async (id: string) => {
      active++
      max = Math.max(max, active)
      const gate = deferred<void>()
      gates.push(gate)
      await gate.promise
      active--
      return await original(id)
    })
    let finished = false
    const pending = store.inventory(undefined, undefined, true).finally(() => (finished = true))
    let turns = 0
    while (!finished && turns++ < 10_000) {
      for (const gate of gates.splice(0)) gate.resolve()
      await Promise.resolve()
    }
    const entries = await pending
    expect(max).toBeGreaterThan(1)
    expect(max).toBeLessThanOrEqual(8)
    expect(entries.map((entry) => entry.cacheKey)).toEqual(ids)
    expect(entries.every((entry) => entry.stored !== undefined)).toBe(true)
  })

  it('stops an inventory scan when the caller aborts', async () => {
    const store = storeOf()
    const ids = Array.from({ length: 12 }, (_, index) => (index + 1).toString(16).padStart(64, '0'))
    for (const id of ids) await store.put(id, ARTIFACT)
    const original = store.metaFor.bind(store)
    const controller = new AbortController()
    let reads = 0
    store.metaFor = vi.fn(async (id: string) => {
      reads++
      if (reads === 1) controller.abort()
      await Promise.resolve()
      return await original(id)
    })
    await expect(store.inventory(controller.signal, undefined, true)).rejects.toThrow()
    expect(reads).toBeLessThan(ids.length)
  })
})
