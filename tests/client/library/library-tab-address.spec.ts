/**
 * Internal library navigation addresses: five object segments, server-scoped,
 * and round-tripped only for canonical supported-library refs.
 */
import { describe, expect, it } from 'vitest'
import { libraryAddressForRef, libraryTargetOf } from '../../../src/client/library-tab.ts'

describe('library navigation addresses', () => {
  it.each([
    ['zotero://user/0/item/ITEM0001', 'user', 'item', { type: 'user', id: 0 }],
    ['zotero://user/0/attachment/ATT00001', 'user', 'attachment', { type: 'user', id: 0 }],
    ['zotero://user/0/annotation/ANN00001', 'user', 'annotation', { type: 'user', id: 0 }],
    ['zotero://user/0/collection/COLL0001', 'user', 'collection', { type: 'user', id: 0 }],
    ['zotero://user/0/search/SEARCH01', 'user', 'search', { type: 'user', id: 0 }],
    ['zotero://group/42/item/ITEM0001', 'group', 'item', { type: 'group', id: 42 }],
  ])('round-trips %s through its address', (ref, serverId, kind, library) => {
    const address = libraryAddressForRef(ref, serverId)
    expect(address).toBe(
      `dsh-resource://zotero-library/v1/${serverId}/${ref.slice('zotero://'.length)}`,
    )
    expect(libraryTargetOf(address)).toEqual({
      ref: `${ref}?server=${serverId}`,
      serverId,
      kind,
      library,
    })
  })

  it('prefers the ref server qualifier over the fallback instance', () => {
    const address = libraryAddressForRef('zotero://user/0/item/ITEM0001?server=REF1', 'FALL1')
    expect(libraryTargetOf(address)).toMatchObject({
      serverId: 'REF1',
      ref: 'zotero://user/0/item/ITEM0001?server=REF1',
    })
  })

  it.each([
    ['zotero://user/0/item/ITEM0001', undefined],
    ['zotero://user/1/item/ITEM0001', 'S1'],
    ['zotero://group/0/item/ITEM0001', 'S1'],
    ['zotero://user/0/item/ITEM0001', 'bad server'],
    ['not-a-ref', 'S1'],
  ])('refuses to build an address for %s with %s', (ref, serverId) => {
    expect(libraryAddressForRef(ref, serverId)).toBeUndefined()
  })

  it.each([
    'dsh-resource://zotero-library/v1/S1/user/0/item',
    'dsh-resource://zotero-library/v1/S1/user/0/item/ITEM0001/extra',
    'dsh-resource://zotero-library/v1/S1/user/1/item/ITEM0001',
    'dsh-resource://zotero-library/v1/S1/team/0/item/ITEM0001',
    'dsh-resource://zotero-item/v1/S1/user/0/item/ITEM0001',
    'dsh-resource://zotero-library/v1/bad%20id/user/0/item/ITEM0001',
    undefined,
  ])('rejects malformed address %s', (address) => {
    expect(libraryTargetOf(address)).toBeUndefined()
  })
})
