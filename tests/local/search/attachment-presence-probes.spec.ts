/**
 * Attachment presence from scoped probes: when the candidate wire already
 * carries `numChildren`, the filtered scan probes only those parents in one
 * scoped `itemKey=` batch instead of walking the whole attachment index.
 * @module tests/local/search/attachment-presence-probes
 */
import { expect, it, vi } from 'vitest'
import type { ZoteroHttpClient } from '../../../src/http-client.js'
import { parseRef } from '../../../src/refs.js'
import { runSearch } from '../../../src/local/search-domain.js'
import { createSearchIndexCaches } from '../../../src/local/search-index.js'
import { ScopeDirectory } from '../../../src/local/scope-directory.js'
import { PROVIDER_LIMITS, request } from '../../helpers/provider-harness.js'
import { attachment, searchHit } from '../../helpers/server/objects.js'

const PARENT_WITH_CHILD = 'ITEM0001'
const PARENT_WITHOUT_CHILD = 'ITEM0002'

function world(options: { probeFails?: boolean } = {}) {
  const candidates = [
    searchHit({
      key: PARENT_WITH_CHILD,
      data: { title: 'Has a PDF', date: '2024' },
      meta: { parsedDate: '2024', numChildren: 1 },
    }),
    searchHit({
      key: PARENT_WITHOUT_CHILD,
      data: { title: 'No children', date: '2024' },
      meta: { parsedDate: '2024', numChildren: 0 },
    }),
  ]
  const probeCalls: string[] = []
  const listingCalls: number[] = []
  const getJson = vi.fn(
    async (path: string, params?: URLSearchParams, callOptions?: { signal?: AbortSignal }) => {
      callOptions?.signal?.throwIfAborted()
      const keys = params?.get('itemKey')
      const headers = new Headers({
        'Zotero-Server-ID': 'S1',
        'Last-Modified-Version': '7',
      })
      if (params?.get('itemType') === 'attachment') {
        probeCalls.push(keys ?? 'all')
        if (options.probeFails) throw new Error('attachment probe unavailable')
        const rows =
          keys === null || keys === undefined
            ? []
            : [attachment({ key: 'ATCH0001', data: { parentItem: PARENT_WITH_CHILD } })]
        headers.set('Total-Results', String(rows.length))
        return { json: rows, headers }
      }
      if (keys !== null && keys !== undefined) {
        const rows = candidates.filter((row) => keys.split(',').includes(String(row.key)))
        headers.set('Total-Results', String(rows.length))
        return { json: rows, headers }
      }
      const start = Number(params?.get('start') ?? 0)
      const limit = Number(params?.get('limit') ?? 100)
      listingCalls.push(start)
      headers.set('Total-Results', String(candidates.length))
      return { json: candidates.slice(start, start + limit), headers }
    },
  )
  const get = vi.fn(async (_path: string, params?: URLSearchParams) => ({
    body: candidates.map(({ key }) => key).join('\n'),
    headers: new Headers({
      'Zotero-Server-ID': 'S1',
      'Last-Modified-Version': '7',
      'Total-Results': String(candidates.length),
      ...(params?.get('limit') === '1' ? { 'Total-Results': '1' } : {}),
    }),
  }))
  const client = { getJson, get } as unknown as ZoteroHttpClient
  const directory = new ScopeDirectory(
    client,
    () => 60_000,
    () => 2,
  )
  return {
    client,
    directory,
    candidates,
    probeCalls,
    listingCalls,
    search: (overrides: Parameters<typeof request>[0] = {}) =>
      runSearch(
        { client, limits: PROVIDER_LIMITS, searchCaches: createSearchIndexCaches() },
        directory,
        request({ yearFrom: 2024, hasAttachment: true, limit: 10, ...overrides }),
        undefined,
        { includeSupplemental: false },
      ),
  }
}

it('probes only the parents whose wire rows report children', async () => {
  const env = world()
  const result = await env.search()
  expect(result.total).toBe(1)
  expect(result.items.map((item) => parseRef(item.ref).key)).toEqual([PARENT_WITH_CHILD])
  // One scoped probe naming the candidate with children; no full attachment
  // walk, so a library-wide presence index is not read for an exact filter.
  expect(env.probeCalls).toEqual([PARENT_WITH_CHILD])
  expect(env.listingCalls).toEqual([0])
})

it('never treats a failed attachment probe as an absence fact', async () => {
  const env = world({ probeFails: true })
  await expect(env.search()).rejects.toThrow('attachment probe unavailable')
  expect(env.probeCalls).toEqual([PARENT_WITH_CHILD])
})
