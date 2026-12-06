import RemoteAccessService from '@deepseek-ai/dsh-api-remote-access'
import TypertGatewayService from '@deepseek-ai/dsh-api-gateway'
import { Peer } from '@deepseek-ai/dsh-client-connection'
import { afterEach, expect, it, vi } from 'vitest'
import { ZoteroLibraryService } from '../../src/library/service.js'
import { parseRef } from '../../src/refs.js'
import type { ZoteroProvider } from '../../src/types.js'
import { ZOTERO_CAPABILITY_UNAVAILABLE, ZOTERO_UNEXPECTED } from '../../src/errors.js'
import { setupHostLane, type HostLane } from '../helpers/lanes/host-lane.js'

let lane: HostLane | undefined
afterEach(async () => {
  await lane?.teardown()
  lane = undefined
})

async function bootOwnerLane(): Promise<{ peer: Peer; lane: HostLane }> {
  lane = await setupHostLane(
    { userWriteEnabled: true },
    {
      typert: true,
      compose: async (ctx) => {
        await ctx.plugin(RemoteAccessService)
        await ctx.plugin(TypertGatewayService)
      },
    },
  )
  await lane.ctx.plugin(ZoteroLibraryService, {})
  return { lane, peer: new Peer(lane.ctx, { principal: { kind: 'owner' } }) }
}

it('requires the user-write switch before reading an item Trash preview', async () => {
  lane = await setupHostLane({ userWriteEnabled: false })
  await expect(
    lane.ctx.zotero.previewItemTrash(parseRef('zotero://user/0/item/ITEMKEY1')),
  ).rejects.toMatchObject({ code: ZOTERO_CAPABILITY_UNAVAILABLE })
  expect(lane.mock.requests).toHaveLength(0)
})

it('captures the exact item graph in the core preview path', async () => {
  lane = await setupHostLane({ userWriteEnabled: true })
  const target = {
    ref: 'zotero://user/0/item/ITEMKEY1?server=srv-write-domain-1',
    serverId: 'srv-write-domain-1',
    version: 8,
    descendants: [
      { ref: 'zotero://user/0/attachment/ATTACH01?server=srv-write-domain-1', version: 6 },
    ],
  }
  const provider = (
    lane.ctx.zotero as unknown as { resolveProvider(): ZoteroProvider }
  ).resolveProvider()
  const preflight = vi
    .spyOn(provider, 'preflightWrite')
    .mockResolvedValueOnce({ kind: 'item-delete', target })
  await expect(
    lane.ctx.zotero.previewItemTrash(parseRef('zotero://user/0/item/ITEMKEY1')),
  ).resolves.toEqual(target)
  expect(preflight).toHaveBeenCalledWith(
    { operation: 'deleteItem', request: { item: parseRef('zotero://user/0/item/ITEMKEY1') } },
    undefined,
  )
})

it('rejects a provider that cannot produce an item Trash preview', async () => {
  lane = await setupHostLane({ userWriteEnabled: true })
  const provider = (
    lane.ctx.zotero as unknown as { resolveProvider(): ZoteroProvider }
  ).resolveProvider()
  vi.spyOn(provider, 'preflightWrite').mockResolvedValueOnce({
    kind: 'collection-delete',
    target: {
      ref: 'zotero://user/0/collection/COLL0001',
      serverId: 'server-1',
      version: 4,
      libraryVersion: 9,
      descendants: [],
    },
  })

  await expect(
    lane.ctx.zotero.previewItemTrash(parseRef('zotero://user/0/item/ITEMKEY1')),
  ).rejects.toMatchObject({ code: ZOTERO_UNEXPECTED })
})

it('previews and trashes only the owner-confirmed item graph', async () => {
  const { lane: activeLane, peer } = await bootOwnerLane()
  const target = {
    ref: 'zotero://user/0/item/ITEMKEY1',
    serverId: 'server-1',
    version: 4,
    descendants: [{ ref: 'zotero://user/0/attachment/CHILD001', version: 3 }],
  }
  const provider = (
    activeLane.ctx.zotero as unknown as { resolveProvider(): ZoteroProvider }
  ).resolveProvider()
  const preflight = vi.spyOn(provider, 'preflightWrite').mockResolvedValue({
    kind: 'item-delete',
    target,
  })
  const trash = vi.spyOn(provider, 'batchItems').mockResolvedValueOnce({
    kind: 'applied',
    total: 1,
    created: [],
    updated: [],
    deleted: [
      {
        ref: target.ref,
        key: 'ITEMKEY1',
        deleted: true,
        version: 5,
        children: ['zotero://user/0/attachment/CHILD001'],
      },
    ],
    unverified: [],
    failed: [],
    serverId: target.serverId,
  })

  expect(
    await activeLane.ctx.typertGateway.invoke({
      namespace: 'zotero',
      method: 'previewItemTrash',
      peer,
      args: { request: { ref: target.ref } },
    }),
  ).toEqual({ target })
  expect(preflight).toHaveBeenCalledWith(
    {
      operation: 'deleteItem',
      request: { item: { kind: 'item', key: 'ITEMKEY1', library: { type: 'user', id: 0 } } },
    },
    expect.any(AbortSignal),
  )

  expect(
    await activeLane.ctx.typertGateway.invoke({
      namespace: 'zotero',
      method: 'trashItem',
      peer,
      args: { request: { target } },
    }),
  ).toMatchObject({ kind: 'applied', operation: 'delete', ref: target.ref })
  expect(trash).toHaveBeenCalledWith(
    {
      delete: [{ kind: 'item', key: 'ITEMKEY1', library: { type: 'user', id: 0 } }],
      approvedDeleteTarget: target,
    },
    expect.any(AbortSignal),
  )
  expect(preflight).toHaveBeenCalledTimes(2)
  await peer.dispose()
})
