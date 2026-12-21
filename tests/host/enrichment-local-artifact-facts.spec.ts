/** Local artifact facts resolve only for a stored source matching the inspected PDF fingerprint. */
import { expect, it } from 'vitest'
import { EnrichmentService } from '../../src/enrichment/service.ts'
import { parseDocument } from '../../src/enrichment/parse-document.ts'
import { LOCAL, parseDomain } from './support/enrichment-parse-domain.ts'

it('returns no artifact facts without a stored source and resolves matching ones', async () => {
  const world = parseDomain()
  const service = new EnrichmentService(world.ctx, world.deps.config, {
    client: world.deps.client,
    store: async () => world.store,
    parse: async () => {
      throw new Error('lookup must not parse')
    },
  })
  const signal = new AbortController().signal
  await expect(
    service.enhancer.lookupLocalArtifactFacts?.(LOCAL.key, 'missing', signal),
  ).resolves.toBeUndefined()
  const parsed = await parseDocument(LOCAL, world.deps)
  await expect(
    service.enhancer.lookupLocalArtifactFacts?.(LOCAL.key, parsed.provenance.fingerprint, signal),
  ).resolves.toEqual({ artifactId: parsed.provenance.artifactId })
  await expect(
    service.enhancer.lookupLocalArtifactFacts?.(LOCAL.key, 'different', signal),
  ).resolves.toBeUndefined()
  await world.dispose()
})
