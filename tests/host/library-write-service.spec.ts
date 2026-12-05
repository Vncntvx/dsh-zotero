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

it('rejects direct item edits without an owner Remote principal', async () => {
  lane = await setupHostLane({ userWriteEnabled: true })
  await lane.ctx.plugin(ZoteroLibraryService, {})
  const service = lane.ctx.get('zoteroLibrary') as ZoteroLibraryService
  const update = vi.spyOn(lane.ctx.zotero, 'updateItem')
  const updateTags = vi.spyOn(lane.ctx.zotero, 'updateItemTags')
  const updateCollections = vi.spyOn(lane.ctx.zotero, 'updateItemCollections')
  const createNote = vi.spyOn(lane.ctx.zotero, 'createNote')

  await expect(
    service.writeItem(
      {
        ref: 'zotero://user/0/item/ITEMKEY1',
        expectedVersion: 4,
        set: { title: 'Changed' },
      },
      new AbortController().signal,
    ),
  ).rejects.toMatchObject({ code: 'remote-access/denied' })
  await expect(
    service.writeItemTags(
      { ref: 'zotero://user/0/item/ITEMKEY1', expectedVersion: 4, add: ['reviewed'] },
      new AbortController().signal,
    ),
  ).rejects.toMatchObject({ code: 'remote-access/denied' })
  await expect(
    service.writeItemCollections(
      {
        ref: 'zotero://user/0/item/ITEMKEY1',
        expectedVersion: 4,
        add: ['zotero://user/0/collection/COLECT01'],
      },
      new AbortController().signal,
    ),
  ).rejects.toMatchObject({ code: 'remote-access/denied' })
  await expect(
    service.writeNote(
      { ref: 'zotero://user/0/item/ITEMKEY1', markdown: 'A note' },
      new AbortController().signal,
    ),
  ).rejects.toMatchObject({ code: 'remote-access/denied' })
  expect(update).not.toHaveBeenCalled()
  expect(updateTags).not.toHaveBeenCalled()
  expect(updateCollections).not.toHaveBeenCalled()
  expect(createNote).not.toHaveBeenCalled()
  expect(lane.mock.requests).toHaveLength(0)
})

it('routes an owner panel item edit through the shared user-write domain', async () => {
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
  const update = vi.spyOn(lane.ctx.zotero, 'updateItem').mockResolvedValueOnce({
    kind: 'applied',
    ref: 'zotero://user/0/item/ITEMKEY1',
    version: 8,
    changed: ['title'],
    serverId: 'server-1',
  })

  const result = await lane.ctx.typertGateway.invoke({
    namespace: 'zotero',
    method: 'writeItem',
    peer,
    args: {
      request: {
        ref: 'zotero://user/0/item/ITEMKEY1',
        expectedVersion: 4,
        set: { title: 'Changed' },
      },
    },
  })

  expect(result).toMatchObject({
    kind: 'applied',
    operation: 'update',
    ref: 'zotero://user/0/item/ITEMKEY1',
  })
  expect(update).toHaveBeenCalledWith(
    {
      item: {
        kind: 'item',
        key: 'ITEMKEY1',
        library: { type: 'user', id: 0 },
      },
      expectedVersion: 4,
      set: { title: 'Changed' },
    },
    expect.objectContaining({ source: 'owner-submitted' }),
  )
  await peer.dispose()
})

it('routes owner panel tag edits through the shared tag write domain', async () => {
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
  const updateTags = vi.spyOn(lane.ctx.zotero, 'updateItemTags').mockResolvedValueOnce({
    kind: 'applied',
    ref: 'zotero://user/0/item/ITEMKEY1',
    version: 8,
    tags: ['reviewed'],
    added: ['reviewed'],
    removed: [],
    unchanged: false,
    serverId: 'server-1',
  })

  const result = await lane.ctx.typertGateway.invoke({
    namespace: 'zotero',
    method: 'writeItemTags',
    peer,
    args: {
      request: {
        ref: 'zotero://user/0/item/ITEMKEY1',
        expectedVersion: 4,
        add: ['reviewed'],
      },
    },
  })

  expect(result).toMatchObject({
    kind: 'applied',
    operation: 'update',
    ref: 'zotero://user/0/item/ITEMKEY1',
  })
  expect(updateTags).toHaveBeenCalledWith(
    {
      item: {
        kind: 'item',
        key: 'ITEMKEY1',
        library: { type: 'user', id: 0 },
      },
      expectedVersion: 4,
      add: ['reviewed'],
    },
    expect.objectContaining({ source: 'owner-submitted' }),
  )
  await peer.dispose()
})

it('preserves tag-edit decline and commit-unknown receipts', async () => {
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
  vi.spyOn(lane.ctx.zotero, 'updateItemTags')
    .mockResolvedValueOnce({ kind: 'declined' })
    .mockResolvedValueOnce({
      kind: 'committed-unverified',
      committed: true,
      retryable: false,
      reason: 'commit-unknown',
      serverId: 'server-1',
    })
    .mockResolvedValueOnce({
      kind: 'applied',
      ref: 'zotero://user/0/item/ITEMKEY1',
      version: 8,
      tags: ['reviewed'],
      added: [],
      removed: [],
      unchanged: true,
    })

  const invoke = () =>
    lane!.ctx.typertGateway.invoke({
      namespace: 'zotero',
      method: 'writeItemTags',
      peer,
      args: {
        request: {
          ref: 'zotero://user/0/item/ITEMKEY1',
          expectedVersion: 4,
          add: ['reviewed'],
        },
      },
    })

  expect(await invoke()).toMatchObject({ kind: 'declined', operation: 'update' })
  expect(await invoke()).toMatchObject({
    kind: 'committed-unverified',
    operation: 'update',
    ref: 'zotero://user/0/item/ITEMKEY1',
  })
  expect(
    await lane.ctx.typertGateway.invoke({
      namespace: 'zotero',
      method: 'writeItemTags',
      peer,
      args: {
        request: {
          ref: 'zotero://user/0/item/ITEMKEY1',
          expectedVersion: 4,
          remove: ['reviewed'],
        },
      },
    }),
  ).toMatchObject({ kind: 'applied', message: 'Tags were already up to date.' })
  await peer.dispose()
})

it('maps item-edit decline and unknown receipts', async () => {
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
  vi.spyOn(lane.ctx.zotero, 'updateItem')
    .mockResolvedValueOnce({ kind: 'declined' })
    .mockResolvedValueOnce({
      kind: 'committed-unverified',
      committed: true,
      retryable: false,
      reason: 'commit-unknown',
      key: 'ITEMKEY1',
      serverId: 'server-1',
    })
  const invoke = () =>
    lane!.ctx.typertGateway.invoke({
      namespace: 'zotero',
      method: 'writeItem',
      peer,
      args: {
        request: {
          ref: 'zotero://user/0/item/ITEMKEY1',
          expectedVersion: 4,
          set: { title: 'Changed' },
        },
      },
    })

  expect(await invoke()).toMatchObject({ kind: 'declined', operation: 'update' })
  expect(await invoke()).toMatchObject({
    kind: 'committed-unverified',
    operation: 'update',
    ref: 'zotero://user/0/item/ITEMKEY1',
    key: 'ITEMKEY1',
    serverId: 'server-1',
  })
  await peer.dispose()
})

it('routes owner collection membership changes with the selected exact ref', async () => {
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
  const update = vi.spyOn(lane.ctx.zotero, 'updateItemCollections').mockResolvedValueOnce({
    kind: 'applied',
    ref: 'zotero://user/0/item/ITEMKEY1',
    version: 9,
    collections: ['zotero://user/0/collection/COLECT01'],
    added: ['zotero://user/0/collection/COLECT01'],
    removed: [],
    unchanged: false,
    serverId: 'server-1',
  })
  const result = await lane.ctx.typertGateway.invoke({
    namespace: 'zotero',
    method: 'writeItemCollections',
    peer,
    args: {
      request: {
        ref: 'zotero://user/0/item/ITEMKEY1',
        expectedVersion: 4,
        add: ['zotero://user/0/collection/COLECT01'],
      },
    },
  })
  expect(result).toMatchObject({
    kind: 'applied',
    operation: 'update',
    ref: 'zotero://user/0/item/ITEMKEY1',
  })
  expect(update).toHaveBeenCalledWith(
    {
      item: {
        kind: 'item',
        key: 'ITEMKEY1',
        library: { type: 'user', id: 0 },
      },
      expectedVersion: 4,
      add: ['zotero://user/0/collection/COLECT01'],
    },
    expect.objectContaining({ source: 'owner-submitted' }),
  )
  await peer.dispose()
})

it('maps collection decline, unknown, and unchanged outcomes without losing identity', async () => {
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
  vi.spyOn(lane.ctx.zotero, 'updateItemCollections')
    .mockResolvedValueOnce({ kind: 'declined' })
    .mockResolvedValueOnce({
      kind: 'committed-unverified',
      committed: true,
      retryable: false,
      reason: 'receipt-unknown',
      ref: 'zotero://user/0/item/ITEMKEY1',
      serverId: 'server-1',
    })
    .mockResolvedValueOnce({
      kind: 'applied',
      ref: 'zotero://user/0/item/ITEMKEY1',
      version: 8,
      collections: [],
      added: [],
      removed: [],
      unchanged: true,
    })
  const invoke = (request: Record<string, unknown>) =>
    lane!.ctx.typertGateway.invoke({
      namespace: 'zotero',
      method: 'writeItemCollections',
      peer,
      args: {
        request: { ref: 'zotero://user/0/item/ITEMKEY1', expectedVersion: 8, ...request },
      },
    })

  expect(await invoke({ add: ['zotero://user/0/collection/COLECT01'] })).toMatchObject({
    kind: 'declined',
  })
  expect(await invoke({ remove: ['zotero://user/0/collection/COLECT01'] })).toMatchObject({
    kind: 'committed-unverified',
    ref: 'zotero://user/0/item/ITEMKEY1',
    serverId: 'server-1',
  })
  expect(await invoke({ remove: ['zotero://user/0/collection/COLECT01'] })).toMatchObject({
    kind: 'applied',
    message: 'Collection membership was already up to date.',
  })
  await peer.dispose()
})
