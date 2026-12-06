import { afterEach, expect, it } from 'vitest'
import { type HostLane, setupHostLane } from '../helpers/lanes/host-lane.js'

let lane: HostLane | undefined

afterEach(async () => {
  await lane?.teardown()
  lane = undefined
})

it('exposes shared provider strategy and live evidence budgets', async () => {
  lane = await setupHostLane({
    fulltextChunkWords: 120,
    maxEvidenceChars: 2400,
    maxInlineResultTokens: 1800,
  })
  const service = lane.ctx.zotero
  const provider = service.parsedSearchProvider()
  expect(typeof provider.parsedSearchAuthority).toBe('function')
  const parser = service.parsePdfProvider()
  expect(typeof parser.parsePdfCatalog).toBe('function')
  expect(service.fulltextEnhancer()).toBeUndefined()
  expect(service.evidenceChunkLimits()).toEqual({ chunkWords: 120, chunkChars: 2400 })
  expect(service.inlineResultTokenBudget()).toBe(1800)

  const enhancer = { lookup: () => undefined } as never
  service.setFulltextEnhancer(enhancer)
  expect(service.fulltextEnhancer()).toBe(enhancer)
  expect(typeof service.evidenceRanker().rank).toBe('function')
  const ranker = { rank: () => [] } as never
  service.setEvidenceRanker(ranker)
  expect(service.evidenceRanker()).toBe(ranker)
})
