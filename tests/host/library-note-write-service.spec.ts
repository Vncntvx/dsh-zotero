import RemoteAccessService from '@deepseek-ai/dsh-api-remote-access'
import TypertGatewayService from '@deepseek-ai/dsh-api-gateway'
import { Peer } from '@deepseek-ai/dsh-client-connection'
import { afterEach, expect, it, vi } from 'vitest'
import { ZoteroLibraryService } from '../../src/library/service.js'
import { setupHostLane, type HostLane } from '../helpers/lanes/host-lane.js'

let lane: HostLane | undefined
afterEach(async () => {
  await lane?.teardown()
  lane = undefined
})

it('creates a linked panel note through owner authorization without a session id', async () => {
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
  const peer = new Peer(lane.ctx, { principal: { kind: 'owner' } })
  const createNote = vi.spyOn(lane.ctx.zotero, 'createNote').mockResolvedValueOnce({
    kind: 'applied',
    ref: 'zotero://user/0/item/NOTEKEY01',
    key: 'NOTEKEY01',
    version: 8,
    libraryVersion: 8,
    parentItem: 'zotero://user/0/item/ITEMKEY1',
    collections: [],
    tags: [],
    sourceRefs: [],
    serverId: 'server-1',
  })

  const result = await lane.ctx.typertGateway.invoke({
    namespace: 'zotero',
    method: 'writeNote',
    peer,
    args: { request: { ref: 'zotero://user/0/item/ITEMKEY1', markdown: 'A note' } },
  })

  expect(result).toMatchObject({
    kind: 'applied',
    operation: 'create',
    ref: 'zotero://user/0/item/NOTEKEY01',
  })
  expect(createNote).toHaveBeenCalledWith(
    {
      parentItem: {
        kind: 'item',
        key: 'ITEMKEY1',
        library: { type: 'user', id: 0 },
      },
      markdown: 'A note',
    },
    expect.objectContaining({ source: 'owner-submitted' }),
  )
  await peer.dispose()
})

it('preserves decline and commit-unknown outcomes for panel note creation', async () => {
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
  const peer = new Peer(lane.ctx, { principal: { kind: 'owner' } })
  vi.spyOn(lane.ctx.zotero, 'createNote')
    .mockResolvedValueOnce({ kind: 'declined' })
    .mockResolvedValueOnce({
      kind: 'committed-unverified',
      committed: true,
      retryable: false,
      reason: 'commit-unknown',
      serverId: 'server-1',
    })
  const invoke = () =>
    lane!.ctx.typertGateway.invoke({
      namespace: 'zotero',
      method: 'writeNote',
      peer,
      args: { request: { ref: 'zotero://user/0/item/ITEMKEY1', markdown: 'A note' } },
    })

  expect(await invoke()).toMatchObject({ kind: 'declined', operation: 'create' })
  expect(await invoke()).toMatchObject({ kind: 'committed-unverified', operation: 'create' })
  await peer.dispose()
})
