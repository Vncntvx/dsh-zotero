import { expect, it } from 'vitest'
import { PERFORMANCE_REPORT_KIND, performanceRegressions } from '../../scripts/perf-regressions.mjs'

it('accepts measurements at the 25 percent wall-clock and RSS threshold', () => {
  const baseline = { p95Ms: 100, rssMiB: 80 }
  expect(performanceRegressions({ p95Ms: 125, rssMiB: 100 }, baseline)).toEqual([])
})

it('reports wall-clock and RSS regressions beyond 25 percent', () => {
  const baseline = { researchStore: { p95Ms: 100, rssMiB: 80 } }
  expect(performanceRegressions({ researchStore: { p95Ms: 126, rssMiB: 101 } }, baseline)).toEqual([
    'researchStore.p95Ms: 100 -> 126 (126.0%)',
    'researchStore.rssMiB: 80 -> 101 (126.3%)',
  ])
})

it('rejects a baseline with different memory-measurement semantics', () => {
  expect(
    performanceRegressions(
      { kind: PERFORMANCE_REPORT_KIND },
      { kind: 'release-machine wall-clock report; same-machine baseline comparison' },
    ),
  ).toEqual([
    'report kind mismatch: release-machine wall-clock report; same-machine baseline comparison -> release-machine wall-clock report v2; isolated ResearchStore peak-memory measurements',
  ])
})

it('compares aggregate timing metrics and ignores raw sample outliers', () => {
  const baseline = {
    archive: {
      samples: [{ maxDelayMs: 10 }],
      medianMaxDelayMs: { worker: 100 },
    },
  }
  const current = {
    archive: {
      samples: [{ maxDelayMs: 200 }],
      medianMaxDelayMs: { worker: 126 },
    },
  }
  expect(performanceRegressions(current, baseline)).toEqual([
    'archive.medianMaxDelayMs.worker: 100 -> 126 (126.0%)',
  ])
})

it('compares steady heap memory and reports a 25 percent regression', () => {
  expect(
    performanceRegressions({ search: { steadyHeapMiB: 126 } }, { search: { steadyHeapMiB: 100 } }),
  ).toEqual(['search.steadyHeapMiB: 100 -> 126 (126.0%)'])
})
