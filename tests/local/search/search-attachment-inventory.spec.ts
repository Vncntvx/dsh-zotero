/** A large attachment manifest must be complete before replacing its stored revision. */
import { expect, it } from 'vitest'
import type { ZoteroHttpClient } from '../../../src/http-client.js'
import { ZoteroError, ZOTERO_RESPONSE_TOO_LARGE } from '../../../src/errors.js'
import { ItemBatchVersionDriftError } from '../../../src/local/item-batch.js'
import { MAX_LISTING_ROWS } from '../../../src/local/pagination.js'
import { attachmentParentKeys, createSearchIndexCaches } from '../../../src/local/search-index.js'
import { PROVIDER_LIMITS } from '../../helpers/provider-harness.js'
import { ITEM_KEY, SECOND_ITEM_KEY } from '../../helpers/server/keys.js'
import { attachment } from '../../helpers/server/objects.js'
import { withTempDir } from '../../helpers/temp-dir.ts'

const LIBRARY = { type: 'user', id: 0 } as const
const THIRD_ITEM = 'ITEM3333'
const FOURTH_ITEM = 'ITEM4444'
const row = (key: string, version: number, parentItem: string) =>
  attachment({ key, version, data: { parentItem } })
const initial = [
  row('ATCH1111', 3, ITEM_KEY),
  row('ATCH2222', 4, SECOND_ITEM_KEY),
  row('ATCH3333', 5, ITEM_KEY),
]

function inventory(root: string) {
  let libraryVersion = 7
  let secondWindow: 'normal' | 'other-revision' | 'duplicate' = 'normal'
  let rows = initial
  const versionWindows: [number, number][] = []
  const objectBatches: string[][] = []
  let fullScans = 0
  const client = {
    getJson: async (path: string, params: URLSearchParams) => {
      expect(path).toBe('users/0/items')
      const start = Number(params.get('start') ?? 0)
      const limit = Number(params.get('limit') ?? MAX_LISTING_ROWS)
      const headers = new Headers({
        'Zotero-Server-ID': 'S1',
        'Last-Modified-Version': String(libraryVersion),
        'Total-Results': String(rows.length),
      })
      if (params.get('format') === 'versions') {
        versionWindows.push([start, limit])
        if (limit > 5000) throw new ZoteroError('Response cap exceeded', ZOTERO_RESPONSE_TOO_LARGE)
        if (start === 1 && secondWindow === 'other-revision')
          headers.set('Last-Modified-Version', String(libraryVersion + 1))
        const entry = rows[start === 1 && secondWindow === 'duplicate' ? 0 : start]!
        return { headers, json: { [entry.key]: entry.version } }
      }
      const keys = params.get('itemKey')?.split(',')
      if (keys !== undefined) {
        objectBatches.push(keys)
        return { headers, json: rows.filter(({ key }) => keys.includes(key)) }
      }
      fullScans++
      return { headers, json: rows.slice(start, start + limit) }
    },
  } as unknown as ZoteroHttpClient
  return {
    read: (requestedVersion = libraryVersion) =>
      attachmentParentKeys(
        { client, limits: PROVIDER_LIMITS },
        createSearchIndexCaches(root),
        LIBRARY,
        'S1',
        false,
        { revision: { serverId: 'S1', libraryVersion: requestedVersion } },
      ),
    update: (fault: typeof secondWindow = 'normal') => {
      rows = [initial[1]!, row('ATCH3333', 6, THIRD_ITEM), row('ATCH4444', 1, FOURTH_ITEM)]
      libraryVersion = 8
      secondWindow = fault
    },
    versionWindows,
    objectBatches,
    fullScans: () => fullScans,
  }
}

it('assembles short versions windows, fetches only changed attachments and removes deleted parents', async () => {
  await withTempDir(async (root) => {
    const state = inventory(root)
    expect((await state.read()).parents).toEqual(new Set([ITEM_KEY, SECOND_ITEM_KEY]))
    state.update()
    const current = await state.read()
    expect(current.parents).toEqual(new Set([SECOND_ITEM_KEY, THIRD_ITEM, FOURTH_ITEM]))
    expect(current.libraryVersion).toBe(8)
    expect(state.versionWindows).toEqual([
      [0, MAX_LISTING_ROWS],
      [0, 5000],
      [1, 5000],
      [2, 5000],
    ])
    expect(state.objectBatches).toEqual([['ATCH3333', 'ATCH4444']])
    expect((await state.read()).parents).toEqual(current.parents)
    expect(state.versionWindows).toHaveLength(4)
    expect(state.fullScans()).toBe(1)
  })
})

it.each(['other-revision', 'duplicate'] as const)(
  'preserves the prior attachment manifest when the next window is %s',
  async (fault) => {
    await withTempDir(async (root) => {
      const state = inventory(root)
      const prior = await state.read()
      state.update(fault)
      await expect(state.read()).rejects.toBeInstanceOf(ItemBatchVersionDriftError)
      expect(state.objectBatches).toEqual([])
      expect((await state.read(7)).parents).toEqual(prior.parents)
      expect(state.fullScans()).toBe(1)
      state.update()
      expect((await state.read()).parents).toEqual(
        new Set([SECOND_ITEM_KEY, THIRD_ITEM, FOURTH_ITEM]),
      )
    })
  },
)
