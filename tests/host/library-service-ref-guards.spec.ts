import { afterEach, describe, expect, it, vi } from 'vitest'
import { ZoteroLibraryService } from '../../src/library/service.js'
import { type HostLane, setupHostLane } from '../helpers/lanes/host-lane.js'

const LIVE_SIGNAL = new AbortController().signal

let lane: HostLane | undefined

afterEach(async () => {
  await lane?.ctx.fiber.dispose()
  await lane?.teardown()
  lane = undefined
  vi.restoreAllMocks()
})

describe('the zoteroLibrary host service ref guards', () => {
  it('childPage: rejects a ref that does not parse before any service call', async () => {
    lane = await setupHostLane()
    await lane.ctx.plugin(ZoteroLibraryService, {})
    let calls = 0
    const zotero = lane.ctx.get('zotero')!
    const origChildPage = zotero.childPage?.bind(zotero)
    try {
      zotero.childPage = async () => {
        calls += 1
        throw new Error('unreachable')
      }
      const service = lane.ctx.get('zoteroLibrary') as ZoteroLibraryService
      await expect(
        service.childPage(
          { ref: 'not-a-zotero-ref', kind: 'notes', offset: 0, limit: 50 },
          LIVE_SIGNAL,
        ),
      ).rejects.toThrow()
      expect(calls).toBe(0)
    } finally {
      if (origChildPage !== undefined) zotero.childPage = origChildPage
    }
  })

  it('item: rejects a ref that does not parse before any service call', async () => {
    lane = await setupHostLane()
    await lane.ctx.plugin(ZoteroLibraryService, {})
    let calls = 0
    const zotero = lane.ctx.get('zotero')!
    const origGet = zotero.get.bind(zotero)
    try {
      zotero.get = async () => {
        calls += 1
        throw new Error('unreachable')
      }
      const service = lane.ctx.get('zoteroLibrary') as ZoteroLibraryService
      await expect(
        service.item({ ref: 'not-a-zotero-ref', include: [] }, LIVE_SIGNAL),
      ).rejects.toThrow()
      expect(calls).toBe(0)
    } finally {
      zotero.get = origGet
    }
  })
})
