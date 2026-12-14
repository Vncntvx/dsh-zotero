import { Context } from '@deepseek-ai/cordis'
import { MemorySessionDataService } from '@deepseek-ai/dsh-agent-loop-testkit'
import { Storage } from '@deepseek-ai/dsh-storage'
import * as JsonStorage from '@deepseek-ai/dsh-storage-json'
import * as StorageDomain from '@deepseek-ai/dsh-storage-domain'
import { join } from 'node:path'
import type { ResearchCommit } from '../../src/sources/research-model.js'

/** Open the official JSON storage backend under one temporary root. */
export async function openResearchStorage(root: string): Promise<Context> {
  const ctx = new Context()
  await ctx.plugin(MemorySessionDataService)
  await ctx.plugin(Storage)
  await ctx.plugin(JsonStorage, { root: join(root, 'storage') })
  await ctx.plugin(StorageDomain, { backend: 'json' })
  return ctx
}

/** A distinct revision digest for fixtures. */
export const revision = (number: number) => number.toString(16).padStart(64, '0')

/** One complete research commit for fixtures. */
export function commit(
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
