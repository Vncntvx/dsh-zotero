import { createHash } from 'node:crypto'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { performance } from 'node:perf_hooks'
import { Context } from '@deepseek-ai/cordis'
import { MemorySessionDataService } from '@deepseek-ai/dsh-agent-loop-testkit'
import { Storage } from '@deepseek-ai/dsh-storage'
import * as JsonStorage from '@deepseek-ai/dsh-storage-json'
import * as StorageDomain from '@deepseek-ai/dsh-storage-domain'
import { expect, it } from 'vitest'
import { ResearchStore } from '../../src/research-store.js'
import type { ResearchCommit } from '../../src/sources/research-model.js'
import { ResearchIndex } from '../../src/sources/research-index.js'

const scope = 'workspace'
const scopeId = 'wallclock-benchmark'
const warmupCount = 5
const sampleCount = 30
const hash = (...parts: string[]) =>
  createHash('sha256').update(JSON.stringify(parts)).digest('hex')

function commit(
  artifactId: string,
  revision: string,
  parents: string[],
  inputs: ResearchCommit['inputs'],
  seq: number,
): ResearchCommit {
  return {
    version: 2,
    artifactId,
    kind: 'EvidenceSet',
    revision,
    parents,
    inputs,
    stage: 'research',
    status: 'complete',
    gaps: [],
    changes: [
      { op: 'upsert', rowId: 'finding', row: { fields: { claim: `${artifactId}-${seq}` } } },
    ],
  }
}

async function createContext(storageRoot: string) {
  const ctx = new Context()
  await ctx.plugin(MemorySessionDataService)
  await ctx.plugin(Storage)
  await ctx.plugin(JsonStorage, { root: storageRoot })
  await ctx.plugin(StorageDomain, { backend: 'json' })
  return ctx
}

async function createDataset(
  ctx: Context,
  artifactCount: number,
  revisionsPerArtifact: number,
): Promise<number> {
  const commits: ResearchCommit[] = []
  const artifactIds = Array.from({ length: artifactCount }, (_, index) => `artifact-${index}`)
  let seq = 0
  const groupCount = Math.ceil(Math.max(0, artifactCount - 1) / 50)
  const leafCount = artifactCount - groupCount - (artifactCount === 0 ? 0 : 1)
  const artifactInputs = new Map<string, ResearchCommit['inputs']>()
  const groupIds = Array.from({ length: groupCount }, (_, index) => `artifact-${leafCount + index}`)
  for (let group = 0; group < groupCount; group += 1) {
    const firstLeaf = group * 50
    const lastLeaf = Math.min(leafCount, firstLeaf + 50)
    artifactInputs.set(
      groupIds[group]!,
      artifactIds.slice(firstLeaf, lastLeaf).map((artifactId) => ({
        artifactId,
        revision: hash(artifactId, String(revisionsPerArtifact - 1)),
      })),
    )
  }
  if (artifactCount > 0)
    artifactInputs.set(
      artifactIds.at(-1)!,
      groupIds.map((artifactId) => ({
        artifactId,
        revision: hash(artifactId, String(revisionsPerArtifact - 1)),
      })),
    )

  for (const artifactId of artifactIds) {
    const revisions: ResearchCommit[] = []
    for (let revisionNumber = 0; revisionNumber < revisionsPerArtifact; revisionNumber += 1) {
      const revision = hash(artifactId, String(revisionNumber))
      const previous = revisions.at(-1)
      const inputs = previous === undefined ? (artifactInputs.get(artifactId) ?? []) : []
      const value = commit(artifactId, revision, previous ? [previous.revision] : [], inputs, seq)
      commits.push(value)
      revisions.push(value)
      seq += 1
    }
  }

  const index = new ResearchIndex()
  expect(
    index.restoreCommits(
      commits.map((value, index) => ({
        commit: value,
        seq: index,
        originSessionId: 'benchmark-session',
        scope,
      })),
    ),
  ).toBe(true)
  const writer = new ResearchStore(ctx)
  try {
    await writer.copyArtifact(
      scope,
      scopeId,
      'benchmark-session',
      artifactIds.at(-1)!,
      undefined,
      index,
    )
  } finally {
    await writer.close()
  }
  return commits.length
}

function percentile(values: readonly number[], fraction: number): number {
  const ordered = [...values].sort((left, right) => left - right)
  return Number(ordered[Math.ceil(fraction * ordered.length) - 1]!.toFixed(3))
}

it(
  'restores full-scope data and measures its persistent load path',
  async () => {
    const artifactCount = Number(process.env.RESEARCH_PERF_ARTIFACTS ?? 10)
    const revisionsPerArtifact = Number(process.env.RESEARCH_PERF_REVISIONS ?? 1)
    const phase = process.env.RESEARCH_PERF_PHASE ?? 'combined'
    const suppliedStorageRoot = process.env.RESEARCH_PERF_STORAGE
    const root =
      suppliedStorageRoot === undefined
        ? await mkdtemp(join(tmpdir(), 'dsh-zotero-research-wallclock-'))
        : undefined
    const storageRoot = suppliedStorageRoot ?? join(root!, 'storage')
    const ctx = await createContext(storageRoot)
    let store: ResearchStore | undefined

    try {
      if (phase === 'prepare') {
        await createDataset(ctx, artifactCount, revisionsPerArtifact)
        return
      }
      if (phase === 'combined') await createDataset(ctx, artifactCount, revisionsPerArtifact)
      if (phase !== 'measure' && phase !== 'combined')
        throw new Error(`Unknown ResearchStore performance phase: ${phase}`)
      const expectedCommits = artifactCount * revisionsPerArtifact
      store = new ResearchStore(ctx)
      const load = async () => await store!.load(scope, scopeId)
      const first = await load()
      expect(first.size).toBe(artifactCount)
      expect(first.revision).toBe(expectedCommits)

      const samples: number[] = []
      for (let index = 0; index < warmupCount + sampleCount; index += 1) {
        const started = performance.now()
        const restored = await load()
        const elapsed = performance.now() - started
        expect(restored.size).toBe(artifactCount)
        expect(restored.revision).toBe(expectedCommits)
        if (index >= warmupCount) samples.push(elapsed)
      }

      const output = process.env.RESEARCH_PERF_OUTPUT
      if (output !== undefined) {
        await writeFile(
          output,
          `${JSON.stringify(
            {
              artifactCount,
              revisionsPerArtifact,
              totalRevisions: expectedCommits,
              samples: sampleCount,
              warmups: warmupCount,
              p50Ms: percentile(samples, 0.5),
              p95Ms: percentile(samples, 0.95),
              rssMiB: Number((process.resourceUsage().maxRSS / 1024).toFixed(2)),
              measurement: 'fresh measurement process; peak RSS for persistent loads',
              storage: 'JsonStorage per-record storage-domain backend',
            },
            null,
            2,
          )}\n`,
        )
      }
    } finally {
      await store?.close()
      await ctx.fiber.dispose()
      if (root !== undefined) await rm(root, { recursive: true, force: true })
    }
  },
  10 * 60 * 1000,
)
