import { afterEach, describe, expect, it, vi } from 'vitest'
import { measureReport } from '../../scripts/measure-search-performance.mjs'

function workloads() {
  const calls: string[] = []
  return {
    calls,
    parsed: vi.fn(async () => {
      calls.push('parsed')
      return { step: 'parsed' }
    }),
    artifactOperations: vi.fn(async () => {
      calls.push('artifacts')
      return { step: 'artifacts' }
    }),
    local: vi.fn(async (size: number) => {
      calls.push(`local:${size}`)
      return { step: 'local', size }
    }),
    localWalk: vi.fn(async (size: number) => {
      calls.push(`walk:${size}`)
      return { step: 'walk', size }
    }),
    semantic: vi.fn(async () => {
      calls.push('semantic')
      return { step: 'semantic' }
    }),
    journals: vi.fn(async () => {
      calls.push('journals')
      return { step: 'journals' }
    }),
    dynamicListing: vi.fn(async () => {
      calls.push('dynamicListing')
      return { step: 'dynamicListing' }
    }),
  }
}

afterEach(() => vi.unstubAllGlobals())

describe('search benchmark workload selection', () => {
  it('runs only filtered-walk samples and parent peak RSS in walk mode', async () => {
    const gc = vi.fn()
    vi.stubGlobal('gc', gc)
    const selected = workloads()

    const report = await measureReport(true, selected)

    expect(selected.localWalk.mock.calls.map(([size]) => size)).toEqual([1000, 5000, 10000, 20000])
    expect(selected.local).not.toHaveBeenCalled()
    for (const unused of [
      selected.parsed,
      selected.artifactOperations,
      selected.semantic,
      selected.journals,
      selected.dynamicListing,
    ])
      expect(unused).not.toHaveBeenCalled()
    expect(gc).not.toHaveBeenCalled()
    expect(selected.calls).toEqual(['walk:1000', 'walk:5000', 'walk:10000', 'walk:20000'])
    expect(report).toEqual({
      node: process.version,
      local: [
        { step: 'walk', size: 1000 },
        { step: 'walk', size: 5000 },
        { step: 'walk', size: 10000 },
        { step: 'walk', size: 20000 },
      ],
      rssMiB: expect.any(Number),
    })
    expect((report as { rssMiB: number }).rssMiB).toBeGreaterThan(0)
  })

  it('keeps full workloads and samples steady heap after Local searches', async () => {
    const gc = vi.fn(() => {
      selected.calls.push('gc')
    })
    vi.stubGlobal('gc', gc)
    const selected = workloads()

    const report = await measureReport(false, selected)

    expect(selected.local.mock.calls.map(([size]) => size)).toEqual([10_000, 100_000])
    expect(selected.localWalk).not.toHaveBeenCalled()
    expect(selected.calls).toEqual([
      'local:10000',
      'local:100000',
      'gc',
      'gc',
      'parsed',
      'artifacts',
      'semantic',
      'journals',
      'dynamicListing',
    ])
    expect(gc).toHaveBeenCalledTimes(2)
    expect(report).toEqual({
      node: process.version,
      parsed: { step: 'parsed' },
      artifacts: { step: 'artifacts' },
      local: [
        { step: 'local', size: 10_000 },
        { step: 'local', size: 100_000 },
      ],
      steadyHeapMiB: expect.any(Number),
      semantic: { step: 'semantic' },
      journals: { step: 'journals' },
      dynamicListing: { step: 'dynamicListing' },
    })
  })
})
