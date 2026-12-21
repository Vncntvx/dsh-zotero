/**
 * Search-index cache and batch-read arms: the index key defaults a missing
 * mode, the attachment-presence walk skips parentless rows and caches a
 * version-less result, and key batches omit an absent server claim while
 * forwarding the caller's cancellation.
 */

import { describe, expect, it, vi } from 'vitest'
import { TOOL_ABORTED } from '@deepseek-ai/dsh-tools'
import { ZoteroError, ZOTERO_RESPONSE_TOO_LARGE } from '../../../src/errors.js'
import type { ZoteroHttpClient } from '../../../src/http-client.js'
import {
  attachmentParentKeys,
  attachmentPresenceOf,
  createSearchIndexCaches,
  filteredRowOf,
  probeAttachmentParents,
  searchIndexKeyOf,
  searchRowsByKeys,
} from '../../../src/local/search-index.js'
import type { ZoteroSearchRequest } from '../../../src/types.js'
import { PROVIDER_LIMITS } from '../../helpers/provider-harness.js'
import { attachment, searchHit } from '../../helpers/server/objects.js'
import { withTempDir } from '../../helpers/temp-dir.js'

const LIBRARY = { type: 'user', id: 0 } as const

it('uses wire-proven attachment presence and keeps note children in the full inventory', () => {
  const regular = searchHit({ meta: { numChildren: 0 } })
  const note = searchHit({ data: { itemType: 'note' }, meta: { numChildren: 0 } })
  const unknown = searchHit({ meta: { numChildren: '0' } })
  const standalone = attachment({ key: 'ATTA0001' })
  const presence = (row: unknown) =>
    attachmentPresenceOf(row, filteredRowOf(row, LIBRARY, 'S1').item)
  expect(presence(regular)).toBe(false)
  expect(presence(note)).toBe('inventory')
  expect(presence(unknown)).toBe('inventory')
  expect(presence(standalone)).toBe('probe')
})

it.each([
  { rows: [attachment({ key: 'ATTA0001', data: { parentItem: 'ITEM0001' } })], version: '8' },
  { rows: [attachment({ key: 'ATTA0001', data: { parentItem: 'ITEM0002' } })], version: '7' },
  { rows: [searchHit({ key: 'ATTA0001' })], version: '7' },
])(
  'refuses attachment presence from a different revision, parent, or item type (%j)',
  async ({ rows, version }) => {
    const getJson = vi.fn(async () => ({
      json: rows,
      headers: new Headers({
        'Total-Results': '1',
        'Zotero-Server-ID': 'S1',
        'Last-Modified-Version': version,
      }),
    }))
    await expect(
      probeAttachmentParents(
        { client: { getJson } as unknown as ZoteroHttpClient, limits: PROVIDER_LIMITS },
        LIBRARY,
        ['ITEM0001'],
        'S1',
        7,
      ),
    ).rejects.toMatchObject({ code: 'ZOTERO_UNEXPECTED' })
  },
)

describe('searchIndexKeyOf defaults', () => {
  it('defaults the query mode and absent filters in the index key', () => {
    const request = {
      scope: { kind: 'library' },
      sort: 'dateModified',
      direction: 'desc',
      offset: 0,
      limit: 10,
    } as ZoteroSearchRequest
    const key = searchIndexKeyOf(
      { path: 'users/0/items/top', resolved: { kind: 'library', library: LIBRARY } },
      request,
      undefined,
    )
    expect(JSON.parse(key)).toMatchObject({
      query: '',
      mode: 'metadata',
      itemLevel: 'top',
      tagMatch: 'all',
      cacheGeneration: 0,
    })
  })
})

describe('attachmentParentKeys walk', () => {
  it('skips attachment rows without a parent item', async () => {
    const getJson = vi.fn(async () => ({
      json: [
        attachment({ key: 'ATTA0001', data: { parentItem: '' } }),
        attachment({ key: 'ATTA0002', data: {} }),
        attachment({ key: 'ATTA0003', data: { parentItem: 'ITEM0001' } }),
      ],
      headers: new Headers({
        'Total-Results': '3',
        'Zotero-Server-ID': 'S1',
        'Last-Modified-Version': '7',
      }),
    }))
    const result = await attachmentParentKeys(
      { client: { getJson } as unknown as ZoteroHttpClient, limits: PROVIDER_LIMITS },
      createSearchIndexCaches(),
      LIBRARY,
      'S1',
      false,
      {},
    )
    expect(result.parents).toEqual(new Set(['ITEM0001']))
    expect(result.libraryVersion).toBe(7)
  })

  it('caches a presence set that carries no library version', async () => {
    const getJson = vi.fn(async () => ({
      json: [attachment({ key: 'ATTA0001', data: { parentItem: 'ITEM0001' } })],
      headers: new Headers({ 'Total-Results': '1', 'Zotero-Server-ID': 'S1' }),
    }))
    const caches = createSearchIndexCaches()
    const deps = { client: { getJson } as unknown as ZoteroHttpClient, limits: PROVIDER_LIMITS }
    const first = await attachmentParentKeys(deps, caches, LIBRARY, 'S1', false, {})
    const second = await attachmentParentKeys(deps, caches, LIBRARY, 'S1', false, {})
    expect(first).toEqual({ parents: new Set(['ITEM0001']), serverId: 'S1', fromCache: false })
    expect(second).toEqual({ parents: new Set(['ITEM0001']), serverId: 'S1', fromCache: true })
    expect(getJson).toHaveBeenCalledTimes(1)
  })
})

describe('attachmentParentKeys inventory integrity', () => {
  const revision = { serverId: 'S1', libraryVersion: 7 }

  it('refuses a malformed attachment row instead of indexing it', async () => {
    const getJson = vi.fn(async () => ({
      json: [attachment({ key: 'ATTA0001', data: { itemType: 'note' } })],
      headers: new Headers({
        'Total-Results': '1',
        'Zotero-Server-ID': 'S1',
        'Last-Modified-Version': '7',
      }),
    }))
    await expect(
      attachmentParentKeys(
        { client: { getJson } as unknown as ZoteroHttpClient, limits: PROVIDER_LIMITS },
        createSearchIndexCaches(),
        LIBRARY,
        'S1',
        false,
        { revision },
      ),
    ).rejects.toMatchObject({ code: 'ZOTERO_UNEXPECTED' })
  })

  it('refuses a duplicated attachment key in one inventory walk', async () => {
    const getJson = vi.fn(async () => ({
      json: [
        attachment({ key: 'ATTA0001', data: { parentItem: 'ITEM0001' } }),
        attachment({ key: 'ATTA0001', data: { parentItem: 'ITEM0001' } }),
      ],
      headers: new Headers({
        'Total-Results': '2',
        'Zotero-Server-ID': 'S1',
        'Last-Modified-Version': '7',
      }),
    }))
    await expect(
      attachmentParentKeys(
        { client: { getJson } as unknown as ZoteroHttpClient, limits: PROVIDER_LIMITS },
        createSearchIndexCaches(),
        LIBRARY,
        'S1',
        false,
        { revision },
      ),
    ).rejects.toMatchObject({ code: 'ZOTERO_UNEXPECTED' })
  })

  it('merges only the attachment versions that moved and republishes the manifest', async () => {
    await withTempDir(async (root) => {
      const getJson = vi.fn(async (_path: string, params: URLSearchParams) => {
        if (params.get('format') === 'versions')
          return {
            json: { ATTA0001: 2 },
            headers: new Headers({
              'Total-Results': '1',
              'Zotero-Server-ID': 'S1',
              'Last-Modified-Version': '8',
            }),
          }
        if (params.get('itemKey') === 'ATTA0001')
          return {
            json: [attachment({ key: 'ATTA0001', version: 2, data: { parentItem: 'ITEM0002' } })],
            headers: new Headers({
              'Total-Results': '1',
              'Zotero-Server-ID': 'S1',
              'Last-Modified-Version': '8',
            }),
          }
        return {
          json: [attachment({ key: 'ATTA0001', data: { parentItem: 'ITEM0001' } })],
          headers: new Headers({
            'Total-Results': '1',
            'Zotero-Server-ID': 'S1',
            'Last-Modified-Version': '7',
          }),
        }
      })
      const deps = { client: { getJson } as unknown as ZoteroHttpClient, limits: PROVIDER_LIMITS }
      const first = await attachmentParentKeys(
        deps,
        createSearchIndexCaches(root),
        LIBRARY,
        'S1',
        false,
        {
          revision,
        },
      )
      expect(first.parents).toEqual(new Set(['ITEM0001']))
      const second = await attachmentParentKeys(
        deps,
        createSearchIndexCaches(root),
        LIBRARY,
        'S1',
        false,
        { revision: { serverId: 'S1', libraryVersion: 8 } },
      )
      expect(second).toMatchObject({ parents: new Set(['ITEM0002']), libraryVersion: 8 })
      expect(
        getJson.mock.calls.map(([, params]) => params.get('format') ?? params.get('itemKey')),
      ).toEqual([null, 'versions', 'ATTA0001'])
      const third = await attachmentParentKeys(
        deps,
        createSearchIndexCaches(root),
        LIBRARY,
        'S1',
        false,
        { revision: { serverId: 'S1', libraryVersion: 8 } },
      )
      expect(third.parents).toEqual(new Set(['ITEM0002']))
      expect(getJson).toHaveBeenCalledTimes(3)
    })
  })

  it('halves the attachment version page after a response-too-large reply', async () => {
    await withTempDir(async (root) => {
      const versionLimits: number[] = []
      const getJson = vi.fn(async (_path: string, params: URLSearchParams) => {
        if (params.get('format') === 'versions') {
          const limit = Number(params.get('limit'))
          versionLimits.push(limit)
          if (limit > 1) throw new ZoteroError('page too large', ZOTERO_RESPONSE_TOO_LARGE)
          return {
            json: { ATTA0001: 2 },
            headers: new Headers({
              'Total-Results': '1',
              'Zotero-Server-ID': 'S1',
              'Last-Modified-Version': '8',
            }),
          }
        }
        if (params.get('itemKey') === 'ATTA0001')
          return {
            json: [attachment({ key: 'ATTA0001', version: 2, data: { parentItem: 'ITEM0002' } })],
            headers: new Headers({
              'Total-Results': '1',
              'Zotero-Server-ID': 'S1',
              'Last-Modified-Version': '8',
            }),
          }
        return {
          json: [attachment({ key: 'ATTA0001', data: { parentItem: 'ITEM0001' } })],
          headers: new Headers({
            'Total-Results': '1',
            'Zotero-Server-ID': 'S1',
            'Last-Modified-Version': '7',
          }),
        }
      })
      const deps = { client: { getJson } as unknown as ZoteroHttpClient, limits: PROVIDER_LIMITS }
      await attachmentParentKeys(deps, createSearchIndexCaches(root), LIBRARY, 'S1', false, {
        revision,
      })
      const second = await attachmentParentKeys(
        deps,
        createSearchIndexCaches(root),
        LIBRARY,
        'S1',
        false,
        { revision: { serverId: 'S1', libraryVersion: 8 } },
      )
      expect(second.parents).toEqual(new Set(['ITEM0002']))
      expect(versionLimits[0]).toBeGreaterThan(1)
      expect(versionLimits[1]).toBe(Math.min(5_000, Math.floor(versionLimits[0]! / 2)))
      expect(versionLimits).toContain(1)
    })
  })

  it('refuses a manifest merge whose fetched row disagrees with the version listing', async () => {
    await withTempDir(async (root) => {
      let version = 7
      const getJson = vi.fn(async (_path: string, params: URLSearchParams) => {
        if (params.get('format') === 'versions')
          return {
            json: { ATTA0001: 2 },
            headers: new Headers({
              'Total-Results': '1',
              'Zotero-Server-ID': 'S1',
              'Last-Modified-Version': '8',
            }),
          }
        if (params.get('itemKey') === 'ATTA0001')
          return {
            json: [attachment({ key: 'ATTA0001', version: 1, data: { parentItem: 'ITEM0002' } })],
            headers: new Headers({
              'Total-Results': '1',
              'Zotero-Server-ID': 'S1',
              'Last-Modified-Version': '8',
            }),
          }
        version = 7
        return {
          json: [attachment({ key: 'ATTA0001', version, data: { parentItem: 'ITEM0001' } })],
          headers: new Headers({
            'Total-Results': '1',
            'Zotero-Server-ID': 'S1',
            'Last-Modified-Version': String(version),
          }),
        }
      })
      const deps = { client: { getJson } as unknown as ZoteroHttpClient, limits: PROVIDER_LIMITS }
      await attachmentParentKeys(deps, createSearchIndexCaches(root), LIBRARY, 'S1', false, {
        revision,
      })
      await expect(
        attachmentParentKeys(deps, createSearchIndexCaches(root), LIBRARY, 'S1', false, {
          revision: { serverId: 'S1', libraryVersion: 8 },
        }),
      ).rejects.toMatchObject({ code: 'ZOTERO_UNEXPECTED' })
      expect(getJson).toHaveBeenCalledTimes(3)
    })
  })
})

describe('searchRowsByKeys claims and cancellation', () => {
  it('omits an absent server claim from the batch read and its rows', async () => {
    let serverId: string | undefined
    const getJson = vi.fn(
      async (_path: string, params: URLSearchParams, options?: { serverId?: string }) => {
        serverId = options?.serverId
        const keys = params.get('itemKey')!.split(',')
        return {
          json: keys.map((key) => searchHit({ key })),
          headers: new Headers({ 'Total-Results': String(keys.length) }),
        }
      },
    )
    const result = await searchRowsByKeys(
      { client: { getJson } as unknown as ZoteroHttpClient, limits: PROVIDER_LIMITS },
      LIBRARY,
      undefined,
      ['ITEM0001'],
      false,
      undefined,
    )
    expect(serverId).toBeUndefined()
    expect(result.libraryVersion).toBeUndefined()
    expect(result.byKey.get('ITEM0001')?.item.ref).toBe('zotero://user/0/item/ITEM0001')
  })

  it('propagates caller cancellation to the batch read', async () => {
    const getJson = vi.fn()
    const controller = new AbortController()
    controller.abort()
    await expect(
      searchRowsByKeys(
        { client: { getJson } as unknown as ZoteroHttpClient, limits: PROVIDER_LIMITS },
        LIBRARY,
        'S1',
        ['ITEM0001'],
        false,
        controller.signal,
      ),
    ).rejects.toMatchObject({ code: TOOL_ABORTED })
    expect(getJson).not.toHaveBeenCalled()
  })
})

it('reports wire-proven attachment presence before probing children', () => {
  expect(
    attachmentPresenceOf({}, { itemType: 'journalArticle', bestAttachmentRef: 'A1' } as never),
  ).toBe(true)
  expect(attachmentPresenceOf({}, { itemType: 'journalArticle' } as never)).toBe('inventory')
})
