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

it('rejects Trash restoration without an owner Remote principal', async () => {
  lane = await setupHostLane({ userWriteEnabled: true })
  await lane.ctx.plugin(ZoteroLibraryService, {})
  const service = lane.ctx.get('zoteroLibrary') as ZoteroLibraryService
  const restoreItems = vi.spyOn(lane.ctx.zotero, 'restoreItems')
  await expect(
    service.restoreItem({ ref: 'zotero://user/0/item/ITEMKEY1' }, new AbortController().signal),
  ).rejects.toMatchObject({ code: 'remote-access/denied' })
  expect(restoreItems).not.toHaveBeenCalled()
  expect(lane.mock.requests).toHaveLength(0)
})

it('restores a trashed item graph through the shared owner write domain', async () => {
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
  const restoreItems = vi.spyOn(lane.ctx.zotero, 'restoreItems').mockResolvedValueOnce({
    kind: 'partial',
    serverId: 'server-1',
    restored: [{ ref: 'zotero://user/0/item/ITEMKEY1', restored: true, version: 5 }],
    unverified: [],
    failed: [
      {
        op: 'update',
        ref: 'zotero://user/0/item/CHILD001',
        code: 'ZOTERO_UNEXPECTED',
        message: 'child restore failed',
      },
    ],
  })

  const result = await lane.ctx.typertGateway.invoke({
    namespace: 'zotero',
    method: 'restoreItem',
    peer,
    args: { request: { ref: 'zotero://user/0/item/ITEMKEY1' } },
  })

  expect(result).toMatchObject({
    kind: 'partial',
    operation: 'update',
    items: [
      { ref: 'zotero://user/0/item/ITEMKEY1', status: 'restored' },
      { ref: 'zotero://user/0/item/CHILD001', status: 'failed', message: 'child restore failed' },
    ],
  })
  expect(restoreItems).toHaveBeenCalledWith(
    {
      items: [{ kind: 'item', key: 'ITEMKEY1', library: { type: 'user', id: 0 } }],
    },
    expect.objectContaining({ source: 'owner-submitted', risk: 'mutation' }),
  )
  await peer.dispose()
})

it('creates a collection without requiring an active conversation', async () => {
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
  const createCollection = vi.spyOn(lane.ctx.zotero, 'createCollection').mockResolvedValueOnce({
    kind: 'applied',
    ref: 'zotero://user/0/collection/COLL0001',
    key: 'COLL0001',
    version: 4,
    name: 'Field notes',
    libraryVersion: 4,
    serverId: 'server-1',
  })

  const result = await lane.ctx.typertGateway.invoke({
    namespace: 'zotero',
    method: 'createCollection',
    peer,
    args: { request: { name: 'Field notes' } },
  })

  expect(result).toMatchObject({
    kind: 'applied',
    operation: 'create',
    ref: 'zotero://user/0/collection/COLL0001',
  })
  expect(createCollection).toHaveBeenCalledWith(
    { name: 'Field notes' },
    expect.objectContaining({ source: 'owner-submitted' }),
  )
  await peer.dispose()
})

it('creates an item with its submitted metadata through the owner write domain', async () => {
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
  const createItem = vi.spyOn(lane.ctx.zotero, 'createItem').mockResolvedValueOnce({
    kind: 'applied',
    ref: 'zotero://user/0/item/ITEM00001',
    key: 'ITEM00001',
    version: 4,
    itemType: 'journalArticle',
    title: 'A paper',
    tags: ['review'],
    collections: ['zotero://user/0/collection/COLL0001'],
    libraryVersion: 4,
    serverId: 'server-1',
  })

  const result = await lane.ctx.typertGateway.invoke({
    namespace: 'zotero',
    method: 'createItem',
    peer,
    args: {
      request: {
        itemType: 'journalArticle',
        title: 'A paper',
        creators: [{ creatorType: 'author', lastName: 'Curie', firstName: 'Marie' }],
        tags: ['review'],
        collections: ['zotero://user/0/collection/COLL0001'],
      },
    },
  })

  expect(result).toMatchObject({
    kind: 'applied',
    operation: 'create',
    ref: 'zotero://user/0/item/ITEM00001',
  })
  expect(createItem).toHaveBeenCalledWith(
    expect.objectContaining({
      itemType: 'journalArticle',
      title: 'A paper',
      creators: [{ creatorType: 'author', firstName: 'Marie', lastName: 'Curie' }],
      tags: ['review'],
      collections: ['zotero://user/0/collection/COLL0001'],
    }),
    expect.objectContaining({ source: 'owner-submitted' }),
  )
  await peer.dispose()
})

it('saves a title search through an owner Remote without an Agent session', async () => {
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
  const createSavedSearch = vi.spyOn(lane.ctx.zotero, 'createSavedSearch').mockResolvedValueOnce({
    kind: 'applied',
    ref: 'zotero://user/0/search/SEARCH01',
    key: 'SEARCH01',
    version: 3,
    name: 'Recent papers',
    conditions: [{ condition: 'title', operator: 'contains', value: 'zotero' }],
    libraryVersion: 3,
    serverId: 'server-1',
  })

  const result = await lane.ctx.typertGateway.invoke({
    namespace: 'zotero',
    method: 'manageSavedSearch',
    peer,
    args: { request: { operation: 'create', name: 'Recent papers', query: 'zotero' } },
  })

  expect(result).toMatchObject({
    kind: 'applied',
    operation: 'create',
    ref: 'zotero://user/0/search/SEARCH01',
  })
  expect(createSavedSearch).toHaveBeenCalledWith(
    {
      name: 'Recent papers',
      conditions: [{ condition: 'title', operator: 'contains', value: 'zotero' }],
    },
    expect.objectContaining({ source: 'owner-submitted' }),
  )
  await peer.dispose()
})

it('renames the selected exact collection through the owner write domain', async () => {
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
  const updateCollection = vi.spyOn(lane.ctx.zotero, 'updateCollection').mockResolvedValueOnce({
    kind: 'applied',
    ref: 'zotero://user/0/collection/COLL0001',
    version: 6,
    name: 'Field notes',
    libraryVersion: 6,
    serverId: 'server-1',
  })

  const result = await lane.ctx.typertGateway.invoke({
    namespace: 'zotero',
    method: 'renameCollection',
    peer,
    args: {
      request: { ref: 'zotero://user/0/collection/COLL0001', name: 'Field notes' },
    },
  })

  expect(result).toMatchObject({
    kind: 'applied',
    operation: 'edit',
    ref: 'zotero://user/0/collection/COLL0001',
  })
  expect(updateCollection).toHaveBeenCalledWith(
    {
      collection: { kind: 'collection', key: 'COLL0001', library: { type: 'user', id: 0 } },
      name: 'Field notes',
    },
    expect.objectContaining({ source: 'owner-submitted' }),
  )
  await peer.dispose()
})

it('previews the exact collection subtree for an owner before delete confirmation', async () => {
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
  const target = {
    ref: 'zotero://user/0/collection/COLL0001',
    serverId: 'server-1',
    version: 4,
    libraryVersion: 9,
    descendants: [{ ref: 'zotero://user/0/collection/CHILD001', version: 3 }],
  }
  const preflightWrite = vi
    .spyOn(lane.ctx.zotero, 'previewCollectionDelete')
    .mockResolvedValueOnce(target)

  const result = await lane.ctx.typertGateway.invoke({
    namespace: 'zotero',
    method: 'previewCollectionDelete',
    peer,
    args: { request: { ref: target.ref } },
  })

  expect(result).toEqual({ target })
  expect(preflightWrite).toHaveBeenCalledWith(
    { kind: 'collection', key: 'COLL0001', library: { type: 'user', id: 0 } },
    expect.any(AbortSignal),
  )
  await peer.dispose()
})

it('deletes only the approved collection subtree snapshot', async () => {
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
  const target = {
    ref: 'zotero://user/0/collection/COLL0001',
    serverId: 'server-1',
    version: 4,
    libraryVersion: 9,
    descendants: [{ ref: 'zotero://user/0/collection/CHILD001', version: 3 }],
  }
  const deleteCollection = vi.spyOn(lane.ctx.zotero, 'deleteCollection').mockResolvedValueOnce({
    kind: 'deleted',
    ref: target.ref,
    key: 'COLL0001',
    deleted: true,
    libraryVersion: 10,
    serverId: 'server-1',
  })

  const result = await lane.ctx.typertGateway.invoke({
    namespace: 'zotero',
    method: 'deleteCollection',
    peer,
    args: { request: { target } },
  })

  expect(result).toMatchObject({ kind: 'applied', operation: 'delete', ref: target.ref })
  expect(deleteCollection).toHaveBeenCalledWith(
    {
      collection: 'zotero://user/0/collection/COLL0001',
      approvedTarget: target,
    },
    expect.objectContaining({
      source: 'owner-submitted',
      risk: 'mutation',
      plan: expect.stringContaining('zotero://user/0/collection/CHILD001 (version 3)'),
    }),
  )
  await peer.dispose()
})
