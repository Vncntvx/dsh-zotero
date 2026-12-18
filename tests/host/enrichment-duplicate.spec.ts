/**
 * Enrichment is a singleton Cordis service, and its slot withdrawal follows its
 * own fiber generation. A remounted core must receive the enhancer and ranker
 * again without the old core's disposal clearing the new core's slots.
 */

import { afterEach, describe, expect, it } from 'vitest'
import ZoteroService from '../../src/service.js'
import { EnrichmentService } from '../../src/enrichment/service.js'
import { setupHostLane, type HostLane } from '../helpers/lanes/host-lane.js'

let lane: HostLane | undefined

afterEach(async () => {
  await lane?.ctx.fiber.dispose()
  await lane?.teardown()
  lane = undefined
})

describe('enrichment service uniqueness and core remount', () => {
  it('rejects a second enrichment service on the same context', async () => {
    lane = await setupHostLane({})
    await lane.ctx.plugin(EnrichmentService, {})
    await expect(lane.ctx.plugin(EnrichmentService, {})).rejects.toThrow(
      /service "enrichment" has been registered/,
    )
  })

  it('installs the enhancer and ranker on a remounted core', async () => {
    lane = await setupHostLane({})
    await lane.ctx.plugin(EnrichmentService, {})
    expect(lane.ctx.zotero.fulltextEnhancer()).toBeDefined()
    await lane.zoteroFiber.dispose()
    await lane.ctx.plugin(ZoteroService, { baseUrl: lane.mock.baseUrl })
    expect(lane.ctx.zotero.fulltextEnhancer()).toBeDefined()
    expect(lane.ctx.zotero.evidenceRanker()).toBeDefined()
  })
})
