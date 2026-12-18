export interface SearchBenchmarkWorkloads {
  readonly parsed: () => Promise<unknown>
  readonly artifactOperations: () => Promise<unknown>
  readonly local: (size: number) => Promise<unknown>
  readonly localWalk: (size: number) => Promise<unknown>
  readonly semantic: () => Promise<unknown>
  readonly journals: () => Promise<unknown>
  readonly dynamicListing: () => Promise<unknown>
}

export interface FilteredWalkSearchReport {
  readonly node: string
  readonly local: readonly unknown[]
  readonly rssMiB: number
}

export interface FullSearchReport {
  readonly node: string
  readonly parsed: unknown
  readonly artifacts: unknown
  readonly local: readonly unknown[]
  readonly steadyHeapMiB?: number
  readonly semantic: unknown
  readonly journals: unknown
  readonly dynamicListing: unknown
}

export declare function measureReport(
  walkOnly: true,
  workloads: SearchBenchmarkWorkloads,
): Promise<FilteredWalkSearchReport>
export declare function measureReport(
  walkOnly: false,
  workloads: SearchBenchmarkWorkloads,
): Promise<FullSearchReport>
export declare function measureReport(
  walkOnly: boolean,
  workloads: SearchBenchmarkWorkloads,
): Promise<FilteredWalkSearchReport | FullSearchReport>
