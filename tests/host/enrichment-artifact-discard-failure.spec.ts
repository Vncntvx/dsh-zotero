/** A discard fails when metadata is unreadable or no record names its generation. */
import { afterEach, expect, it, vi } from 'vitest'
import { ParsedArtifactStore } from '../../src/enrichment/artifact-store.ts'
import {
  discardParsedDocument,
  type ArtifactManagementDeps,
} from '../../src/enrichment/artifact-management.ts'
import { memoryFiles } from './support/enrichment-parse-domain.ts'
import { ARTIFACT, CACHE_KEY } from './support/enrichment-artifacts.ts'

afterEach(() => {
  vi.restoreAllMocks()
})

function management(fs: ReturnType<typeof memoryFiles>) {
  const store = new ParsedArtifactStore('/root', fs.deps)
  const persistence = {
    get: vi.fn(async () => undefined),
    put: vi.fn(async () => {}),
    generation: vi.fn(async () => undefined),
    putGeneration: vi.fn(async () => {}),
    deleteByGeneration: vi.fn(async () => 2),
  }
  const jobs = {
    retireArtifact: vi.fn(),
    discardGeneration: vi.fn(
      async (_generation: string, remove: () => Promise<unknown>) => await remove(),
    ),
  }
  const deps: ArtifactManagementDeps = {
    store: async () => store,
    config: () => ({}) as never,
    persistence: persistence as never,
    jobs: jobs as never,
  }
  return { store, persistence, jobs, deps, fs }
}

it('propagates an unreadable meta.json instead of discarding without receipts', async () => {
  const world = management(memoryFiles())
  await world.store.put(CACHE_KEY, ARTIFACT)
  vi.spyOn(world.store, 'metaFor').mockRejectedValueOnce(
    Object.assign(new Error(`EACCES: permission denied, open '/root/${CACHE_KEY}/meta.json'`), {
      code: 'EACCES',
    }),
  )
  const error = await discardParsedDocument(world.deps, CACHE_KEY).then(
    () => undefined,
    (cause) => cause as Error,
  )
  expect(error).toMatchObject({ code: 'ZOTERO_ENRICHMENT_ARTIFACT_DELETE_FAILED' })
  expect(error!.message).not.toContain('/root/')
  expect(world.persistence.deleteByGeneration).not.toHaveBeenCalled()
  expect(world.jobs.retireArtifact).not.toHaveBeenCalled()
  expect(await world.store.hasArtifactDirectory(CACHE_KEY)).toBe(true)
})

it('refuses a discard whose parse generation nothing names', async () => {
  const world = management(memoryFiles())
  const broken = 'e'.repeat(64)
  world.fs.files.set(`/root/${broken}/meta.json`, new TextEncoder().encode('{bad json'))
  const error = await discardParsedDocument(world.deps, broken).then(
    () => undefined,
    (cause) => cause as Error,
  )
  expect(error).toMatchObject({ code: 'ZOTERO_ENRICHMENT_ARTIFACT_DELETE_FAILED' })
  expect(world.persistence.deleteByGeneration).not.toHaveBeenCalled()
  expect(world.jobs.discardGeneration).not.toHaveBeenCalled()
  expect(world.jobs.retireArtifact).not.toHaveBeenCalled()
  expect(await world.store.hasArtifactDirectory(broken)).toBe(true)
})
