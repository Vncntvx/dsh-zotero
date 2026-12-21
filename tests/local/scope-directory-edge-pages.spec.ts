/** Scope listing pagination fences and named-candidate directory error arms. */
import { expect, it } from 'vitest'
import { ZOTERO_LIBRARY_VERSION_HEADER, ZOTERO_TOTAL_RESULTS_HEADER } from '../../src/constants.js'
import type { ZoteroHttpClient } from '../../src/http-client.js'
import { PERSONAL_LIBRARY } from '../../src/refs.js'
import { ScopeDirectory } from '../../src/local/scope-directory.js'
import { PROVIDER_LIMITS } from '../helpers/provider-harness.js'

const headers = (total?: number): Headers =>
  new Headers([
    [ZOTERO_LIBRARY_VERSION_HEADER, '7'],
    ...(total === undefined ? [] : [[ZOTERO_TOTAL_RESULTS_HEADER, String(total)]]),
  ] as [string, string][])
const row = (key: string, name: string, parent?: string) => ({
  key,
  version: 1,
  data: { name, ...(parent === undefined ? {} : { parentCollection: parent }) },
})

function directoryFor(
  getJson: (path: string, query?: URLSearchParams) => Promise<{ json: unknown; headers: Headers }>,
): ScopeDirectory {
  return new ScopeDirectory(
    { getJson } as unknown as ZoteroHttpClient,
    () => PROVIDER_LIMITS.scopeListingTtlMs,
    () => PROVIDER_LIMITS.graphConcurrency,
  )
}

it('rejects a scope listing that reports fewer rows than its first page', async () => {
  const directory = directoryFor(async () => ({
    json: [row('AAAA0001', 'One'), row('BBBB0001', 'Two')],
    headers: headers(1),
  }))
  await expect(
    directory.scopeListingOf('collections', { library: PERSONAL_LIBRARY }, undefined),
  ).rejects.toMatchObject({ code: 'ZOTERO_UNEXPECTED' })
})

it('pages a total-reporting scope listing and returns every folded entry', async () => {
  const starts: string[] = []
  const directory = directoryFor(async (_path, query) => {
    const start = query?.get('start')
    if (start === '0') {
      starts.push('0')
      return { json: [row('AAAA0001', 'One')], headers: headers(2) }
    }
    if (start === '1') {
      starts.push('1')
      return { json: [row('BBBB0001', 'Two')], headers: headers(2) }
    }
    return { json: [row('AAAA0001', 'One')], headers: headers(2) }
  })
  const listing = await directory.scopeListingOf(
    'collections',
    { library: PERSONAL_LIBRARY },
    undefined,
  )
  expect(listing.entries.map((entry) => entry.name)).toEqual(['One', 'Two'])
  expect(starts).toEqual(['0', '1'])
})

it('rejects a paged listing whose total or library version drifts', async () => {
  const directory = directoryFor(async (_path, query) => {
    if (query === undefined) return { json: [row('AAAA0001', 'One')], headers: headers(2) }
    return { json: [row('AAAA0001', 'One')], headers: headers(1) }
  })
  await expect(
    directory.scopeListingOf('collections', { library: PERSONAL_LIBRARY }, undefined),
  ).rejects.toMatchObject({ code: 'ZOTERO_SOURCE_PAGE_STALE' })
})

it('rejects duplicate collection keys in named candidates', async () => {
  const directory = directoryFor(async () => ({
    json: [row('AAAA0001', 'One'), row('AAAA0001', 'Duplicate')],
    headers: headers(),
  }))
  await expect(
    directory.namedCandidates(
      { kind: 'collection', name: 'One', library: PERSONAL_LIBRARY },
      new AbortController().signal,
    ),
  ).rejects.toMatchObject({ code: 'ZOTERO_UNEXPECTED' })
})

it('reports an incomplete or cyclic collection ancestor path', async () => {
  const directory = directoryFor(async () => ({
    json: [row('AAAA0001', 'One', 'MISSING1')],
    headers: headers(),
  }))
  await expect(
    directory.namedCandidates(
      { kind: 'collection', name: 'One', library: PERSONAL_LIBRARY },
      new AbortController().signal,
    ),
  ).resolves.toEqual([
    expect.objectContaining({
      name: 'One',
      reason: expect.stringContaining('incomplete or cyclic'),
    }),
  ])
})

it('rejects a saved search that changes during candidate discovery', async () => {
  const directory = directoryFor(async (path) => {
    if (path.endsWith('/searches/SEARCH01')) {
      return { json: row('SEARCH01', 'Changed'), headers: headers() }
    }
    return { json: [row('SEARCH01', 'Search')], headers: headers() }
  })
  await expect(
    directory.namedCandidates(
      { kind: 'savedSearch', name: 'Search', library: PERSONAL_LIBRARY },
      new AbortController().signal,
    ),
  ).rejects.toMatchObject({ code: 'ZOTERO_SOURCE_PAGE_STALE' })
})
