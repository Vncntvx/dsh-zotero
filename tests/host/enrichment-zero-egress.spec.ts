/**
 * Enrichment startup, settings, and ordinary reads are egress-free.
 *
 * MinerU work is user-initiated: a parse still needs a specific document and
 * its remote-action check. Mounting the component, saving its settings, or
 * answering an ordinary lookup must not submit, resume, or upload anything.
 * @module tests/host/enrichment-zero-egress
 */

import { afterEach, describe, expect, it, vi } from 'vitest'
import { EnrichmentService } from '../../src/enrichment/service.ts'
import { URL_INPUT, parseDomain } from './support/enrichment-parse-domain.ts'

const owned: ReturnType<typeof parseDomain>[] = []
afterEach(async () => {
  await Promise.all(owned.splice(0).map(async (world) => await world.dispose()))
})

describe('enrichment zero egress', () => {
  it('does not submit, resume, or upload on mount, settings, and ordinary reads', async () => {
    const world = parseDomain()
    owned.push(world)
    const configure = vi.fn()
    world.ctx.provide('settings', { configure } as never)
    const service = new EnrichmentService(world.ctx, world.deps.config, {
      client: world.deps.client,
      store: async () => world.store,
    })
    await Promise.resolve()

    const lookupArtifact = service.enhancer.lookupArtifact
    expect(lookupArtifact).toBeDefined()
    await expect(service.enhancer.lookup(URL_INPUT)).resolves.toMatchObject({ kind: 'miss' })
    await expect(lookupArtifact!('0'.repeat(64) as never)).resolves.toBeDefined()

    expect(configure).toHaveBeenCalled()
    expect(world.fetch).not.toHaveBeenCalled()
    expect(world.calls).toEqual([])
    expect(world.resolveToken).not.toHaveBeenCalled()
  })
})
