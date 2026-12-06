import RemoteAccessService from '@deepseek-ai/dsh-api-remote-access'
import TypertGatewayService from '@deepseek-ai/dsh-api-gateway'
import { Peer } from '@deepseek-ai/dsh-client-connection'
import { afterEach, expect, it, vi } from 'vitest'
import { ZoteroLibraryService } from '../../src/library/service.js'
import { setupHostLane, type HostLane } from '../helpers/lanes/host-lane.js'

let lane: HostLane | undefined
let peer: Peer | undefined

afterEach(async () => {
  await peer?.dispose()
  peer = undefined
  await lane?.teardown()
  lane = undefined
})

async function bootOwner(): Promise<HostLane> {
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
  peer = new Peer(lane.ctx, { principal: { kind: 'owner' } })
  return lane
}

async function invoke(method: string, request: Record<string, unknown>): Promise<unknown> {
  if (lane === undefined || peer === undefined) throw new Error('Owner lane is not running.')
  return await lane.ctx.typertGateway.invoke({
    namespace: 'zotero',
    method,
    peer,
    args: { request },
  })
}

it('preserves commit-unknown identities from owner creation receipts', async () => {
  const active = await bootOwner()
  vi.spyOn(active.ctx.zotero, 'createCollection').mockResolvedValueOnce({
    kind: 'committed-unverified',
    committed: true,
    retryable: false,
    reason: 'commit-unknown',
    key: 'COLL0001',
    serverId: 'server-1',
  })
  vi.spyOn(active.ctx.zotero, 'createItem').mockResolvedValueOnce({
    kind: 'committed-unverified',
    committed: true,
    retryable: false,
    reason: 'commit-unknown',
    ref: 'zotero://user/0/item/ITEM00001',
    key: 'ITEM00001',
    serverId: 'server-1',
  })
  vi.spyOn(active.ctx.zotero, 'createSavedSearch').mockResolvedValueOnce({
    kind: 'committed-unverified',
    committed: true,
    retryable: false,
    reason: 'commit-unknown',
    key: 'SEARCH01',
    serverId: 'server-1',
  })

  await expect(invoke('createCollection', { name: 'Notes' })).resolves.toMatchObject({
    kind: 'committed-unverified',
    operation: 'create',
    key: 'COLL0001',
    serverId: 'server-1',
  })
  await expect(
    invoke('createItem', { itemType: 'journalArticle', title: 'Example' }),
  ).resolves.toMatchObject({
    kind: 'committed-unverified',
    operation: 'create',
    ref: 'zotero://user/0/item/ITEM00001',
    key: 'ITEM00001',
    serverId: 'server-1',
  })
  await expect(
    invoke('manageSavedSearch', { operation: 'create', name: 'Recent', query: 'paper' }),
  ).resolves.toMatchObject({
    kind: 'committed-unverified',
    operation: 'create',
    key: 'SEARCH01',
    serverId: 'server-1',
  })
})

it('returns explicit declines for each owner panel mutation without retry metadata', async () => {
  const active = await bootOwner()
  const collectionRef = 'zotero://user/0/collection/COLL0001'
  const searchRef = 'zotero://user/0/search/SEARCH01'
  const itemRef = 'zotero://user/0/item/ITEMKEY1'
  const itemTarget = {
    ref: `${itemRef}?server=server-1`,
    serverId: 'server-1',
    version: 8,
    descendants: [],
  }
  const collectionTarget = {
    ref: `${collectionRef}?server=server-1`,
    serverId: 'server-1',
    version: 8,
    libraryVersion: 10,
    descendants: [],
  }
  vi.spyOn(active.ctx.zotero, 'restoreItems').mockResolvedValueOnce({ kind: 'declined' })
  vi.spyOn(active.ctx.zotero, 'trashItem').mockResolvedValueOnce({ kind: 'declined' })
  vi.spyOn(active.ctx.zotero, 'createCollection').mockResolvedValueOnce({ kind: 'declined' })
  vi.spyOn(active.ctx.zotero, 'updateCollection').mockResolvedValueOnce({ kind: 'declined' })
  vi.spyOn(active.ctx.zotero, 'deleteCollection').mockResolvedValueOnce({ kind: 'declined' })
  vi.spyOn(active.ctx.zotero, 'createItem').mockResolvedValueOnce({ kind: 'declined' })
  const saved = vi.spyOn(active.ctx.zotero, 'createSavedSearch')
  saved.mockResolvedValueOnce({ kind: 'declined' })
  vi.spyOn(active.ctx.zotero, 'updateSavedSearch').mockResolvedValueOnce({ kind: 'declined' })
  vi.spyOn(active.ctx.zotero, 'deleteSavedSearch').mockResolvedValueOnce({ kind: 'declined' })

  const cases: Array<[string, Record<string, unknown>, string]> = [
    ['restoreItem', { ref: itemRef }, 'update'],
    ['trashItem', { target: itemTarget }, 'delete'],
    ['createCollection', { name: 'Notes' }, 'create'],
    ['renameCollection', { ref: collectionRef, name: 'Notes' }, 'edit'],
    ['deleteCollection', { target: collectionTarget }, 'delete'],
    ['createItem', { itemType: 'journalArticle', title: 'Paper' }, 'create'],
    ['manageSavedSearch', { operation: 'create', name: 'Recent', query: 'paper' }, 'create'],
    ['manageSavedSearch', { operation: 'rename', ref: searchRef, name: 'Recent' }, 'edit'],
    ['manageSavedSearch', { operation: 'delete', ref: searchRef }, 'delete'],
  ]
  for (const [method, request, operation] of cases)
    await expect(invoke(method, request)).resolves.toMatchObject({
      kind: 'declined',
      operation,
    })

  expect(saved).toHaveBeenCalledTimes(1)
})

it('returns a structured partial receipt for an owner Trash graph write', async () => {
  const active = await bootOwner()
  const target = {
    ref: 'zotero://user/0/item/ITEMKEY1?server=server-1',
    serverId: 'server-1',
    version: 8,
    descendants: [{ ref: 'zotero://user/0/attachment/ATTACH01?server=server-1', version: 6 }],
  }
  vi.spyOn(active.ctx.zotero, 'trashItem').mockResolvedValueOnce({
    kind: 'partial',
    total: 2,
    created: [],
    updated: [],
    deleted: [],
    unverified: [
      {
        op: 'delete',
        index: 0,
        committed: true,
        retryable: false,
        reason: 'commit-unknown',
        ref: target.descendants[0]!.ref,
        serverId: target.serverId,
      },
    ],
    failed: [],
    serverId: target.serverId,
  })

  await expect(invoke('trashItem', { target })).resolves.toMatchObject({
    kind: 'partial',
    operation: 'delete',
    ref: target.ref,
    serverId: 'server-1',
    items: [
      {
        ref: target.descendants[0]!.ref,
        status: 'committed-unverified',
      },
    ],
  })
})

it('keeps owner restoration outcomes itemized when a graph result is unverified', async () => {
  const active = await bootOwner()
  vi.spyOn(active.ctx.zotero, 'restoreItems').mockResolvedValueOnce({
    kind: 'partial',
    serverId: 'server-1',
    restored: [],
    unverified: [
      {
        kind: 'committed-unverified',
        committed: true,
        retryable: false,
        reason: 'commit-unknown',
        ref: 'zotero://user/0/item/CHILD001',
        serverId: 'server-1',
      },
    ],
    failed: [],
  })

  await expect(
    invoke('restoreItem', { ref: 'zotero://user/0/item/ITEMKEY1' }),
  ).resolves.toMatchObject({
    kind: 'partial',
    operation: 'update',
    items: [
      {
        ref: 'zotero://user/0/item/CHILD001',
        status: 'committed-unverified',
      },
    ],
  })
})

it('preserves requested identities when owner writes may have committed without server identity', async () => {
  const active = await bootOwner()
  const itemRef = 'zotero://user/0/item/ITEMKEY1'
  const uncertain = {
    kind: 'committed-unverified' as const,
    committed: true as const,
    retryable: false as const,
    reason: 'commit-unknown' as const,
    serverId: 'server-1',
  }
  vi.spyOn(active.ctx.zotero, 'updateItem').mockResolvedValueOnce(uncertain)
  vi.spyOn(active.ctx.zotero, 'updateItemTags').mockResolvedValueOnce(uncertain)
  vi.spyOn(active.ctx.zotero, 'updateItemCollections').mockResolvedValueOnce(uncertain)
  vi.spyOn(active.ctx.zotero, 'createNote').mockResolvedValueOnce(uncertain)
  vi.spyOn(active.ctx.zotero, 'createCollection').mockResolvedValueOnce(uncertain)
  vi.spyOn(active.ctx.zotero, 'updateCollection').mockResolvedValueOnce(uncertain)
  vi.spyOn(active.ctx.zotero, 'deleteCollection').mockResolvedValueOnce(uncertain)
  vi.spyOn(active.ctx.zotero, 'createItem').mockResolvedValueOnce(uncertain)
  vi.spyOn(active.ctx.zotero, 'createSavedSearch').mockResolvedValueOnce(uncertain)
  vi.spyOn(active.ctx.zotero, 'updateSavedSearch').mockResolvedValueOnce(uncertain)
  vi.spyOn(active.ctx.zotero, 'deleteSavedSearch').mockResolvedValueOnce(uncertain)

  const results = await Promise.all([
    invoke('writeItem', { ref: itemRef, expectedVersion: 8, set: { title: 'Paper' } }),
    invoke('writeItemTags', { ref: itemRef, expectedVersion: 8, add: ['reviewed'] }),
    invoke('writeItemCollections', {
      ref: itemRef,
      expectedVersion: 8,
      add: ['zotero://user/0/collection/COLL0001'],
    }),
    invoke('writeNote', { ref: itemRef, markdown: 'Note' }),
    invoke('createCollection', { name: 'Notes' }),
    invoke('renameCollection', { ref: 'zotero://user/0/collection/COLL0001', name: 'Notes' }),
    invoke('deleteCollection', {
      target: {
        ref: 'zotero://user/0/collection/COLL0001?server=server-1',
        serverId: 'server-1',
        version: 8,
        libraryVersion: 10,
        descendants: [],
      },
    }),
    invoke('createItem', { itemType: 'journalArticle', title: 'Paper' }),
    invoke('manageSavedSearch', { operation: 'create', name: 'Recent', query: 'paper' }),
    invoke('manageSavedSearch', {
      operation: 'rename',
      ref: 'zotero://user/0/search/SEARCH01',
      name: 'Recent',
    }),
    invoke('manageSavedSearch', { operation: 'delete', ref: 'zotero://user/0/search/SEARCH01' }),
  ])

  expect(results).toHaveLength(11)
  for (const result of results) expect(result).toMatchObject({ kind: 'committed-unverified' })
  expect(results[0]).toMatchObject({ ref: itemRef, operation: 'update' })
  expect(results[1]).toMatchObject({ ref: itemRef, operation: 'update' })
  expect(results[2]).toMatchObject({ ref: itemRef, operation: 'update' })
  expect(results[3]).toMatchObject({ operation: 'create' })
})

it('retains failed graph refs when Zotero omits an item identity', async () => {
  const active = await bootOwner()
  const itemRef = 'zotero://user/0/item/ITEMKEY1?server=server-1'
  vi.spyOn(active.ctx.zotero, 'restoreItems').mockResolvedValueOnce({
    kind: 'partial',
    restored: [],
    unverified: [],
    failed: [{ op: 'update', code: 'ZOTERO_UNEXPECTED', message: 'Restore failed.' }],
  })
  vi.spyOn(active.ctx.zotero, 'trashItem').mockResolvedValueOnce({
    kind: 'partial',
    total: 1,
    created: [],
    updated: [],
    deleted: [],
    unverified: [],
    failed: [{ op: 'delete', index: 0, code: 'ZOTERO_UNEXPECTED', message: 'Trash failed.' }],
  })

  await expect(invoke('restoreItem', { ref: itemRef })).resolves.toMatchObject({
    kind: 'partial',
    items: [{ ref: itemRef, status: 'failed', message: 'Restore failed.' }],
  })
  await expect(
    invoke('trashItem', {
      target: { ref: itemRef, serverId: 'server-1', version: 8, descendants: [] },
    }),
  ).resolves.toMatchObject({
    kind: 'partial',
    items: [{ ref: itemRef, status: 'failed', message: 'Trash failed.' }],
  })
})

it('rejects every direct panel mutation when the Remote principal is not the owner', async () => {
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
  const itemTarget = {
    ref: 'zotero://user/0/item/ITEMKEY1?server=server-1',
    serverId: 'server-1',
    version: 8,
    descendants: [],
  }
  const collectionTarget = {
    ref: 'zotero://user/0/collection/COLL0001?server=server-1',
    serverId: 'server-1',
    version: 8,
    libraryVersion: 10,
    descendants: [],
  }
  const service = lane.ctx.get('zoteroLibrary') as ZoteroLibraryService
  const signal = new AbortController().signal
  const calls = [
    () => service.restoreItem({ ref: 'zotero://user/0/item/ITEMKEY1' }, signal),
    () => service.previewItemTrash({ ref: 'zotero://user/0/item/ITEMKEY1' }, signal),
    () => service.trashItem({ target: itemTarget }, signal),
    () => service.createCollection({ name: 'Notes' }, signal),
    () =>
      service.renameCollection(
        { ref: 'zotero://user/0/collection/COLL0001', name: 'Notes' },
        signal,
      ),
    () => service.previewCollectionDelete({ ref: 'zotero://user/0/collection/COLL0001' }, signal),
    () => service.deleteCollection({ target: collectionTarget }, signal),
    () => service.createItem({ itemType: 'journalArticle', title: 'Example' }, signal),
    () =>
      service.manageSavedSearch({ operation: 'create', name: 'Recent', query: 'paper' }, signal),
  ]

  for (const call of calls)
    await expect(call()).rejects.toMatchObject({ code: 'remote-access/denied' })
  expect(lane.mock.requests).toHaveLength(0)
})
