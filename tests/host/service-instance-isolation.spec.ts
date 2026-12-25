import { afterEach, expect, it } from 'vitest'
import { setupHostLane, type HostLane } from '../helpers/lanes/host-lane.js'

let lanes: HostLane[] = []
afterEach(async () => {
  for (const lane of lanes.splice(0)) {
    await lane.ctx.fiber.dispose()
    await lane.teardown()
  }
})

it('owns independent evidence rankers when two contexts mount the plugin', async () => {
  const first = await setupHostLane()
  const second = await setupHostLane()
  lanes.push(first, second)
  const firstService = first.ctx.get('zotero')!
  const secondService = second.ctx.get('zotero')!
  expect(firstService.evidenceRanker()).not.toBe(secondService.evidenceRanker())
  await first.zoteroFiber.dispose()
  expect(
    await secondService.evidenceRanker().rank({
      query: 'trust',
      chunks: [{ text: 'trust the evidence', index: 0 }],
    }),
  ).toMatchObject({ matches: [{ index: 0 }] })
  expect(first.ctx.get('zotero')).toBeUndefined()
})
