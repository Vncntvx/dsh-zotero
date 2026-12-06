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

it('returns confirmed owner receipts for each supported panel mutation', async () => {
  const active = await bootOwner()
  const itemRef = 'zotero://user/0/item/ITEMKEY1'
  const collectionRef = 'zotero://user/0/collection/COLL0001'
  const searchRef = 'zotero://user/0/search/SEARCH01'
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
  vi.spyOn(active.ctx.zotero, 'updateItem').mockResolvedValueOnce({
    kind: 'applied',
    ref: itemRef,
    version: 9,
    changed: ['title'],
  })
  vi.spyOn(active.ctx.zotero, 'updateItemTags').mockResolvedValueOnce({
    kind: 'applied',
    ref: itemRef,
    version: 9,
    tags: ['reviewed'],
    added: ['reviewed'],
    removed: [],
    unchanged: false,
  })
  vi.spyOn(active.ctx.zotero, 'updateItemCollections').mockResolvedValueOnce({
    kind: 'applied',
    ref: itemRef,
    version: 9,
    collections: [],
    added: [],
    removed: [],
    unchanged: true,
  })
  vi.spyOn(active.ctx.zotero, 'createNote').mockResolvedValueOnce({
    kind: 'applied',
    ref: 'zotero://user/0/note/NOTE0001',
    key: 'NOTE0001',
    version: 9,
    collections: [],
    tags: [],
    sourceRefs: [],
    libraryVersion: 9,
  })
  vi.spyOn(active.ctx.zotero, 'restoreItems').mockResolvedValueOnce({
    kind: 'restored',
    restored: [{ ref: itemRef, restored: true, version: 9 }],
    unverified: [],
    failed: [],
  })
  vi.spyOn(active.ctx.zotero, 'trashItem').mockResolvedValueOnce({
    kind: 'applied',
    total: 1,
    created: [],
    updated: [],
    deleted: [{ ref: itemRef, key: 'ITEMKEY1', deleted: true, version: 9, children: [] }],
    unverified: [],
    failed: [],
  })
  vi.spyOn(active.ctx.zotero, 'createCollection').mockResolvedValueOnce({
    kind: 'applied',
    ref: collectionRef,
    key: 'COLL0001',
    version: 9,
    name: 'Notes',
    libraryVersion: 9,
  })
  vi.spyOn(active.ctx.zotero, 'updateCollection').mockResolvedValueOnce({
    kind: 'applied',
    ref: collectionRef,
    version: 9,
    name: 'Notes',
    libraryVersion: 9,
  })
  vi.spyOn(active.ctx.zotero, 'deleteCollection').mockResolvedValueOnce({
    kind: 'deleted',
    ref: collectionRef,
    key: 'COLL0001',
    deleted: true,
    libraryVersion: 9,
  })
  vi.spyOn(active.ctx.zotero, 'createItem').mockResolvedValueOnce({
    kind: 'applied',
    ref: itemRef,
    key: 'ITEMKEY1',
    version: 9,
    itemType: 'journalArticle',
    title: 'Paper',
    libraryVersion: 9,
  })
  vi.spyOn(active.ctx.zotero, 'createSavedSearch').mockResolvedValueOnce({
    kind: 'applied',
    ref: searchRef,
    key: 'SEARCH01',
    version: 9,
    name: 'Recent',
    conditions: [],
    libraryVersion: 9,
  })
  vi.spyOn(active.ctx.zotero, 'updateSavedSearch').mockResolvedValueOnce({
    kind: 'applied',
    ref: searchRef,
    key: 'SEARCH01',
    version: 9,
    name: 'Recent',
    conditions: [],
    libraryVersion: 9,
  })
  vi.spyOn(active.ctx.zotero, 'deleteSavedSearch').mockResolvedValueOnce({
    kind: 'deleted',
    ref: searchRef,
    key: 'SEARCH01',
    deleted: true,
    libraryVersion: 9,
  })

  const outcomes = await Promise.all([
    invoke('writeItem', { ref: itemRef, expectedVersion: 8, set: { title: 'Paper' } }),
    invoke('writeItemTags', { ref: itemRef, expectedVersion: 8, add: ['reviewed'] }),
    invoke('writeItemCollections', {
      ref: itemRef,
      expectedVersion: 8,
      add: ['zotero://user/0/collection/COLL0001'],
    }),
    invoke('writeNote', { ref: itemRef, markdown: 'Note' }),
    invoke('restoreItem', { ref: itemRef }),
    invoke('trashItem', { target: itemTarget }),
    invoke('createCollection', { name: 'Notes' }),
    invoke('renameCollection', { ref: collectionRef, name: 'Notes' }),
    invoke('deleteCollection', { target: collectionTarget }),
    invoke('createItem', { itemType: 'journalArticle', title: 'Paper' }),
    invoke('manageSavedSearch', { operation: 'create', name: 'Recent', query: 'paper' }),
    invoke('manageSavedSearch', { operation: 'rename', ref: searchRef, name: 'Recent' }),
    invoke('manageSavedSearch', { operation: 'delete', ref: searchRef }),
  ])

  expect(outcomes.map((outcome) => (outcome as { kind: string }).kind)).toEqual([
    'applied',
    'applied',
    'applied',
    'applied',
    'restored',
    'applied',
    'applied',
    'applied',
    'applied',
    'applied',
    'applied',
    'applied',
    'applied',
  ])
  expect(outcomes[3]).toMatchObject({ ref: 'zotero://user/0/note/NOTE0001', key: 'NOTE0001' })
  expect(outcomes[6]).toMatchObject({ ref: collectionRef, key: 'COLL0001' })
  expect(outcomes[9]).toMatchObject({ ref: itemRef, key: 'ITEMKEY1' })
  expect(outcomes[10]).toMatchObject({ ref: searchRef, key: 'SEARCH01' })
})
