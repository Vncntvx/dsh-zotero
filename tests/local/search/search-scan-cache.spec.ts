/** Scope-cache TTL and miss revalidation during note-body search. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { LocalApiProvider } from '../../../src/local/provider.js'
import { MockZotero } from '../../helpers/mock-zotero.js'
import {
  createProvider,
  PROVIDER_LIMITS,
  request,
  searchOptions,
  setupProvider,
  teardownProvider,
  zoteroError,
  type ProviderHarness,
} from '../../helpers/provider-harness.js'
import { testHttpClient } from '../../helpers/test-clients.js'
import { SERVER_ID } from '../../helpers/server/keys.js'
import { collectionRow, searchHit } from '../../helpers/server/objects.js'
import { serveJson, serveSearchPage } from '../../helpers/server/serve.js'
import { COLLECTIONS } from './support.js'

let mock: MockZotero
let provider: LocalApiProvider
let harness: ProviderHarness

beforeEach(async () => {
  harness = await setupProvider()
  mock = harness.mock
  provider = harness.provider
})

afterEach(async () => {
  await teardownProvider(harness)
})

function serveNoteRows(
  helpers: { json(body: unknown, headers?: Record<string, string>): void },
  rows: readonly unknown[],
  total = rows.length,
): void {
  helpers.json(rows, { 'Total-Results': String(total) })
}

describe('scope listing cache for note-body search', () => {
  it('re-fetches a scope listing once the TTL expires', async () => {
    const ttlProvider = createProvider(mock, { scopeListingTtlMs: 30 })
    serveJson(mock, '/api/users/0/collections', COLLECTIONS, {
      'Zotero-Server-ID': SERVER_ID,
      'Last-Modified-Version': '7',
    })
    serveSearchPage(mock, {
      items: [],
      total: 0,
      path: '/api/users/0/collections/COLL1234/items/top',
    })
    mock.route('GET', /^\/api\/users\/0\/items(\/top)?$/, (req, res, helpers, search) =>
      search.get('itemType') === 'note'
        ? serveNoteRows(helpers, [])
        : helpers.json([], { 'Total-Results': '0', 'Zotero-Server-ID': SERVER_ID }),
    )
    const searchByName = () =>
      ttlProvider.search(
        request({ query: 'cascade', scope: { kind: 'collection', refOrName: 'LLM Papers' } }),
        undefined,
        searchOptions(),
      )
    await searchByName()
    const first = mock.requests.filter((entry) => entry.pathname === '/api/users/0/collections')
    expect(first).toHaveLength(1)
    const now = Date.now()
    const clock = vi.spyOn(Date, 'now').mockReturnValue(now + 40)
    try {
      await searchByName()
    } finally {
      clock.mockRestore()
    }
    expect(
      mock.requests.filter((entry) => entry.pathname === '/api/users/0/collections'),
    ).toHaveLength(2)
  })

  it('reads that TTL live: a raised TTL adopts the listing the last read cached', async () => {
    // The directory checks the TTL against live provider limits. Cached
    // entries retain their original `fetchedAt`.
    let scopeListingTtlMs = 0
    const live = new LocalApiProvider({
      client: testHttpClient(mock.baseUrl),
      limits: () => ({ ...PROVIDER_LIMITS, scopeListingTtlMs }),
    })
    serveJson(mock, '/api/users/0/collections', COLLECTIONS, {
      'Zotero-Server-ID': SERVER_ID,
      'Last-Modified-Version': '7',
    })
    serveSearchPage(mock, {
      items: [],
      total: 0,
      path: '/api/users/0/collections/COLL1234/items/top',
    })
    mock.route('GET', /^\/api\/users\/0\/items(\/top)?$/, (req, res, helpers, search) =>
      search.get('itemType') === 'note'
        ? serveNoteRows(helpers, [])
        : helpers.json([], { 'Total-Results': '0', 'Zotero-Server-ID': SERVER_ID }),
    )
    const searchByName = () =>
      live.search(
        request({ query: 'cascade', scope: { kind: 'collection', refOrName: 'LLM Papers' } }),
        undefined,
        searchOptions(),
      )
    const listingReads = () =>
      mock.requests.filter((entry) => entry.pathname === '/api/users/0/collections').length

    // TTL 0 makes every lookup fetch the listing.
    await searchByName()
    await searchByName()
    expect(listingReads()).toBe(2)

    // Raising the TTL makes the second read's cached listing reusable.
    scopeListingTtlMs = 30_000
    await searchByName()
    expect(listingReads()).toBe(2)
  })

  it('does not refetch a freshly read listing for an unknown collection name', async () => {
    serveJson(mock, '/api/users/0/collections', COLLECTIONS, {
      'Zotero-Server-ID': SERVER_ID,
      'Last-Modified-Version': '7',
    })
    await zoteroError(
      provider.search(
        request({ query: 'cascade', scope: { kind: 'collection', refOrName: 'Missing' } }),
        undefined,
        searchOptions(),
      ),
      'ZOTERO_NOT_FOUND',
      'No collection',
    )
    // The fresh listing establishes this miss; the next case covers cached
    // miss revalidation.
    expect(
      mock.requests.filter((entry) => entry.pathname === '/api/users/0/collections'),
    ).toHaveLength(1)
  })

  it('finds a collection created after the cached listing via the miss re-check', async () => {
    let created = false
    // The re-check after `created` changes returns a different listing.
    mock.route('GET', '/api/users/0/collections', (req, res, helpers) =>
      helpers.json(created ? [collectionRow({ data: { name: 'Brand New' } })] : COLLECTIONS, {
        'Zotero-Server-ID': SERVER_ID,
        'Last-Modified-Version': '7',
      }),
    )
    serveSearchPage(mock, {
      items: [],
      total: 0,
      path: '/api/users/0/collections/COLL1234/items/top',
    })
    mock.route('GET', /^\/api\/users\/0\/items(\/top)?$/, (req, res, helpers, search) =>
      search.get('itemType') === 'note'
        ? serveNoteRows(helpers, [])
        : helpers.json([], { 'Total-Results': '0', 'Zotero-Server-ID': SERVER_ID }),
    )
    await zoteroError(
      provider.search(
        request({ query: 'cascade', scope: { kind: 'collection', refOrName: 'Brand New' } }),
        undefined,
        searchOptions(),
      ),
      'ZOTERO_NOT_FOUND',
      'No collection',
    )
    created = true
    const result = await provider.search(
      request({ query: 'cascade', scope: { kind: 'collection', refOrName: 'Brand New' } }),
      undefined,
      searchOptions(),
    )
    expect(result.scope).toEqual({
      kind: 'collection',
      ref: 'zotero://user/0/collection/COLL1234?server=S1',
      name: 'Brand New',
    })
  })

  it('fails loud when the note-scan response is not an array', async () => {
    mock.route('GET', /^\/api\/users\/0\/items(\/top)?$/, (req, res, helpers, search) => {
      if (search.get('itemType') === 'note')
        helpers.json({ notAnArray: true }, { 'Total-Results': '1' })
      else helpers.json([searchHit()], { 'Total-Results': '1', 'Zotero-Server-ID': SERVER_ID })
    })
    await zoteroError(
      provider.search(request({ query: 'cascade infrastructure' }), undefined, searchOptions()),
      'ZOTERO_UNEXPECTED',
    )
  })
})
