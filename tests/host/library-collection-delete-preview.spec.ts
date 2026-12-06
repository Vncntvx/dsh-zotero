import { afterEach, expect, it, vi } from 'vitest'
import { parseRef } from '../../src/refs.js'
import { ZOTERO_CAPABILITY_UNAVAILABLE, ZOTERO_UNEXPECTED } from '../../src/errors.js'
import type { ZoteroProvider } from '../../src/types.js'
import { setupHostLane, type HostLane } from '../helpers/lanes/host-lane.js'

let lane: HostLane | undefined
afterEach(async () => {
  await lane?.teardown()
  lane = undefined
})

it('requires the user-write switch before reading a collection deletion preview', async () => {
  lane = await setupHostLane({ userWriteEnabled: false })
  await expect(
    lane.ctx.zotero.previewCollectionDelete(parseRef('zotero://user/0/collection/COLL0001')),
  ).rejects.toMatchObject({ code: ZOTERO_CAPABILITY_UNAVAILABLE })
  expect(lane.mock.requests).toHaveLength(0)
})

it('captures the exact collection subtree before the owner confirms permanent deletion', async () => {
  lane = await setupHostLane({ userWriteEnabled: true })
  const target = {
    ref: 'zotero://user/0/collection/COLL0001?server=server-1',
    serverId: 'server-1',
    version: 4,
    libraryVersion: 9,
    descendants: [{ ref: 'zotero://user/0/collection/CHILD001?server=server-1', version: 3 }],
  }
  const provider = (
    lane.ctx.zotero as unknown as { resolveProvider(): ZoteroProvider }
  ).resolveProvider()
  const preflight = vi.spyOn(provider, 'preflightWrite').mockResolvedValueOnce({
    kind: 'collection-delete',
    target,
  })

  await expect(
    lane.ctx.zotero.previewCollectionDelete(parseRef('zotero://user/0/collection/COLL0001')),
  ).resolves.toEqual(target)
  expect(preflight).toHaveBeenCalledWith(
    {
      operation: 'deleteCollection',
      request: { collection: 'zotero://user/0/collection/COLL0001' },
    },
    undefined,
  )
})

it('rejects a provider that cannot produce a collection deletion plan', async () => {
  lane = await setupHostLane({ userWriteEnabled: true })
  const provider = (
    lane.ctx.zotero as unknown as { resolveProvider(): ZoteroProvider }
  ).resolveProvider()
  vi.spyOn(provider, 'preflightWrite').mockResolvedValueOnce({
    kind: 'item-delete',
    target: {
      ref: 'zotero://user/0/item/ITEM0001',
      serverId: 'server-1',
      version: 4,
      descendants: [],
    },
  })

  await expect(
    lane.ctx.zotero.previewCollectionDelete(parseRef('zotero://user/0/collection/COLL0001')),
  ).rejects.toMatchObject({ code: ZOTERO_UNEXPECTED })
})
