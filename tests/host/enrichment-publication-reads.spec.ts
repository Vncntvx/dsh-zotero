/** Real filesystem reads across independent owners of the same artifact directory. */
import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { ParsedArtifactStore } from '../../src/enrichment/artifact-store.ts'
import { EnrichmentService } from '../../src/enrichment/service.ts'
import { parseDocument } from '../../src/enrichment/parse-document.ts'
import { sourceKeyOf } from '../../src/enrichment/source-stamp.ts'
import type { FulltextPublicationCheck } from '../../src/local/fulltext-enhancer.ts'
import { withTempDir } from '../helpers/temp-dir.ts'
import { ARTIFACT, CACHE_KEY } from './support/enrichment-artifacts.ts'
import { MARKDOWN, URL_INPUT, parseDomain } from './support/enrichment-parse-domain.ts'

let world: ReturnType<typeof parseDomain> | undefined
function domain() {
  return (world = parseDomain())
}
afterEach(async () => {
  await world?.dispose()
  world = undefined
})

describe('artifact publication reads', () => {
  it('rechecks a real Markdown cache entry after publication by another store', async () => {
    const world = domain()
    await withTempDir(async (root) => {
      const readerStore = new ParsedArtifactStore(root)
      const writerStore = new ParsedArtifactStore(root)
      const service = new EnrichmentService(world.ctx, world.deps.config, {
        client: world.deps.client,
        store: async () => readerStore,
      })
      let valid: FulltextPublicationCheck | undefined
      const lookup = () =>
        service.enhancer.lookupArtifact!(CACHE_KEY, undefined, (check) => (valid = check))
      const markdown = vi.spyOn(readerStore, 'readMarkdown')
      await writerStore.put(CACHE_KEY, ARTIFACT)
      await expect(lookup()).resolves.toMatchObject({ text: ARTIFACT.markdown })
      await expect(lookup()).resolves.toMatchObject({ text: ARTIFACT.markdown })
      expect(markdown).toHaveBeenCalledTimes(1)
      const before = valid!
      expect(await before()).toBe(true)

      // An interrupted publisher may leave replacement bytes before committing meta.json.
      await writeFile(join(root, CACHE_KEY, 'full.md'), 'x'.repeat(ARTIFACT.markdown.length))
      expect(await before()).toBe(false)
      await expect(lookup()).resolves.toMatchObject({ kind: 'fault' })

      await writerStore.put(CACHE_KEY, { ...ARTIFACT, markdown: 'New parsed body' })
      await expect(lookup()).resolves.toMatchObject({ text: 'New parsed body' })
      const after = valid!
      expect(await after()).toBe(true)
      await writerStore.discardArtifact(CACHE_KEY)
      expect(await after()).toBe(false)
      await expect(lookup()).resolves.toMatchObject({ kind: 'fault' })
      expect(readerStore.writes).toBe(0)
    })
  })

  it('invalidates the snapshot when a different store remaps its source during validation', async () => {
    const world = domain()
    await withTempDir(async (root) => {
      const readerStore = new ParsedArtifactStore(root)
      const writerStore = new ParsedArtifactStore(root)
      const parsed = await parseDocument(URL_INPUT, {
        ...world.deps,
        store: async () => writerStore,
      })
      const sourceKey = sourceKeyOf(URL_INPUT.key)
      const current = (await writerStore.sourceRecord(sourceKey))!
      const service = new EnrichmentService(world.ctx, world.deps.config, {
        client: world.deps.client,
        store: async () => readerStore,
      })
      let valid: FulltextPublicationCheck | undefined
      await expect(
        service.enhancer.lookup(URL_INPUT, undefined, (check) => (valid = check)),
      ).resolves.toMatchObject({ text: MARKDOWN })
      expect(await valid!()).toBe(true)
      const previousArtifact = (await writerStore.get(parsed.provenance.artifactId))!
      await writerStore.put(CACHE_KEY, { ...previousArtifact, markdown: 'New parsed body' })
      const native = readerStore.metadataMatches.bind(readerStore)
      vi.spyOn(readerStore, 'metadataMatches').mockImplementationOnce(async (...args) => {
        await writerStore.putSource(sourceKey, { ...current, cacheKey: CACHE_KEY })
        return await native(...args)
      })
      expect(await valid!()).toBe(false)
      expect(await valid!()).toBe(false)
      expect(await readerStore.get(parsed.provenance.artifactId)).toMatchObject({
        markdown: MARKDOWN,
      })
    })
  })
})
