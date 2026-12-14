/** Concurrent listing pagination: window discovery and short-page gap repair. */
import { describe, expect, it } from 'vitest'
import type { ZoteroHttpClient } from '../../src/http-client.js'
import { ZoteroError, ZOTERO_RESPONSE_TOO_LARGE, ZOTERO_UNEXPECTED } from '../../src/errors.js'
import {
  nextOffsetOrFail,
  readOrderedKeyListing,
  readPagesConcurrentlyFolded,
  requireCompleteKeys,
} from '../../src/local/pagination.js'

const orderedRevision = { serverId: 'S1', libraryVersion: 7 }

function orderedKeyPage(body: string, options: { total?: number; version?: number } = {}) {
  return {
    body,
    headers: new Headers({
      'Zotero-Server-ID': orderedRevision.serverId,
      'Last-Modified-Version': String(options.version ?? orderedRevision.libraryVersion),
      'Total-Results': String(options.total ?? 2),
    }),
  }
}

function orderedKeysOf(
  pages: ReturnType<typeof orderedKeyPage>[],
  signal = new AbortController().signal,
) {
  const windows: number[] = []
  const client = {
    get: async (_path: string, params: URLSearchParams) => {
      expect(params.get('format')).toBe('keys')
      expect(params.get('q')).toBe('same query')
      windows.push(Number(params.get('start')))
      return pages[windows.length - 1]!
    },
  } as unknown as ZoteroHttpClient
  const keys = readOrderedKeyListing(
    client,
    '/items/top',
    new URLSearchParams({ q: 'same query' }),
    orderedRevision,
    'filtered search candidates',
    signal,
  )
  return { keys, windows }
}

it('preserves ordered candidates across short key windows and accepts an empty listing', async () => {
  const populated = orderedKeysOf([orderedKeyPage('ITEM2222\r\n'), orderedKeyPage('ITEM1111')])
  await expect(populated.keys).resolves.toEqual(['ITEM2222', 'ITEM1111'])
  expect(populated.windows).toEqual([0, 1])
  await expect(orderedKeysOf([orderedKeyPage('', { total: 0 })]).keys).resolves.toEqual([])
})

it.each([
  orderedKeyPage('ITEM2222', { version: 8 }),
  orderedKeyPage('ITEM2222', { total: 3 }),
  orderedKeyPage('ITEM1111'),
])('rejects drift or overlapping keys in the second window (%j)', async (secondPage) => {
  const { keys, windows } = orderedKeysOf([orderedKeyPage('ITEM1111'), secondPage])
  await expect(keys).resolves.toBeUndefined()
  expect(windows).toEqual([0, 1])
})

it('rejects duplicated keys within one response and leaves an already-cancelled read undispatched', async () => {
  await expect(orderedKeysOf([orderedKeyPage('ITEM1111\nITEM1111')]).keys).rejects.toMatchObject({
    code: ZOTERO_UNEXPECTED,
  })
  const reason = new Error('Superseded query')
  const { keys, windows } = orderedKeysOf([], AbortSignal.abort(reason))
  await expect(keys).rejects.toBe(reason)
  expect(windows).toEqual([])
})

it.each([
  [0, 3, 2, 10],
  [10, 2, 11, 10],
  [0, 3, 20, 2],
])(
  'rejects a server page outside its declared total or requested window (%s, %s, %s, %s)',
  (offset, count, total, limit) => {
    expect(() => nextOffsetOrFail(offset, count, total, 'listing', limit)).toThrow(
      'beyond the reported window',
    )
  },
)

it('accepts an empty out-of-range page as the end of a listing', () => {
  expect(nextOffsetOrFail(10, 0, 3, 'listing', 10)).toBeUndefined()
})

it('refuses a complete key listing whose rows disagree with its total', () => {
  // The listing claims to be complete, so the rows it carries must add up to
  // the total it reports; a short answer is a truncated read, not a short one.
  expect(() =>
    requireCompleteKeys('ITEM1111\nITEM2222', new Headers({ 'Total-Results': '3' }), 'items'),
  ).toThrow('Zotero returned an invalid key listing for items')
  expect(requireCompleteKeys('ITEM1111', new Headers({ 'Total-Results': '1' }), 'items')).toEqual([
    'ITEM1111',
  ])
})

function rowsOf(total: number): { key: string }[] {
  return Array.from({ length: total }, (_, index) => ({
    key: `K${String(index).padStart(4, '0')}`,
  }))
}

function clientOf(
  rows: readonly { key: string }[],
  options: {
    readonly pageCap?: number
    readonly responseLimit?: number
    readonly requested?: number[]
    readonly shortAt?: Map<number, number>
    readonly overlongAt?: Set<number>
    readonly versionAt?: Map<number, number>
    readonly serverId?: string
  } = {},
): ZoteroHttpClient {
  return {
    maxResponseBytes: 16 * 1024 * 1024,
    getJson: async (_path: string, params: URLSearchParams) => {
      const start = Number(params.get('start') ?? '0')
      const limit = Number(params.get('limit') ?? '100')
      options.requested?.push(limit)
      if (options.responseLimit !== undefined && limit > options.responseLimit)
        throw new ZoteroError('Response exceeds byte budget', ZOTERO_RESPONSE_TOO_LARGE)
      const capped = Math.min(limit, options.pageCap ?? limit)
      const short = options.shortAt?.get(start)
      const overlong = options.overlongAt?.has(start) === true
      const pageSize = overlong ? limit + 1 : (short ?? capped)
      const version = options.versionAt?.get(start) ?? 7
      return {
        json: rows.slice(start, start + pageSize),
        headers: new Headers({
          'Zotero-Server-ID': options.serverId ?? 'S1',
          'Last-Modified-Version': String(version),
          'Total-Results': String(rows.length),
        }),
      }
    },
  } as unknown as ZoteroHttpClient
}

const what = { body: 'listing', page: 'listing' }

describe('readPagesConcurrentlyFolded', () => {
  it.each([
    { pageCap: 500, expectedOffsets: [0, 100, 600, 1100] },
    { responseLimit: 500, expectedOffsets: [0, 100, 600, 1100] },
    { expectedOffsets: [0, 100, 1100] },
  ])('uses the largest verified scan stride within server limits (%j)', async (scenario) => {
    const rows = rowsOf(1_240)
    const requested: number[] = []
    const result = await readPagesConcurrentlyFolded(
      clientOf(rows, { ...scenario, requested }),
      '/items',
      new URLSearchParams(),
      undefined,
      undefined,
      what,
      4,
      (page) => page,
      1_000,
    )
    expect(requested.slice(0, 2)).toEqual([100, 1_000])
    expect(result.pages.map((page) => page.offset)).toEqual(scenario.expectedOffsets)
    expect(result.pages.flatMap((page) => page.value)).toEqual(rows)
  })

  it('walks full pages at the configured window', async () => {
    const rows = rowsOf(250)
    const result = await readPagesConcurrentlyFolded(
      clientOf(rows),
      '/items',
      new URLSearchParams(),
      undefined,
      undefined,
      what,
      4,
      (page) => page,
    )
    expect(result.total).toBe(250)
    expect(result.pages.map((page) => page.offset)).toEqual([0, 100, 200])
    expect(result.pages.flatMap((page) => page.value)).toHaveLength(250)
  })

  it('uses the first page cap as the stride instead of skipping rows', async () => {
    const rows = rowsOf(100)
    const result = await readPagesConcurrentlyFolded(
      clientOf(rows, { pageCap: 40 }),
      '/items',
      new URLSearchParams(),
      undefined,
      undefined,
      what,
      4,
      (page) => page,
    )
    expect(result.pages.map((page) => page.offset)).toEqual([0, 40, 80])
    expect(result.pages.flatMap((page) => page.value)).toHaveLength(100)
  })

  it('repairs a short middle page at the exact missing offset', async () => {
    const rows = rowsOf(120)
    const result = await readPagesConcurrentlyFolded(
      clientOf(rows, { shortAt: new Map([[100, 10]]) }),
      '/items',
      new URLSearchParams(),
      undefined,
      undefined,
      what,
      4,
      (page) => page,
    )
    expect(result.pages.map((page) => page.offset)).toEqual([0, 100, 110])
    expect(result.pages.flatMap((page) => page.value)).toHaveLength(120)
  })

  it('repairs two short windows in offset order', async () => {
    const rows = rowsOf(320)
    const result = await readPagesConcurrentlyFolded(
      clientOf(rows, {
        // Two concurrent windows come back short; the repairs run in offset
        // order even when the windows settle in another order.
        shortAt: new Map([
          [100, 60],
          [200, 90],
        ]),
      }),
      '/items',
      new URLSearchParams(),
      undefined,
      undefined,
      what,
      4,
      (page) => page,
    )
    expect(result.pages.map((page) => page.offset)).toEqual([0, 100, 160, 200, 290, 300])
    expect(result.pages.flatMap((page) => page.value)).toHaveLength(320)
  })

  it('refuses an overlong page', async () => {
    const rows = rowsOf(120)
    await expect(
      readPagesConcurrentlyFolded(
        clientOf(rows, { overlongAt: new Set([0]) }),
        '/items',
        new URLSearchParams(),
        undefined,
        undefined,
        what,
        4,
        (page) => page,
      ),
    ).rejects.toMatchObject({ code: ZOTERO_UNEXPECTED })
  })

  it('refuses an empty in-range page', async () => {
    const rows = rowsOf(120)
    await expect(
      readPagesConcurrentlyFolded(
        clientOf(rows, { shortAt: new Map([[100, 0]]) }),
        '/items',
        new URLSearchParams(),
        undefined,
        undefined,
        what,
        4,
        (page) => page,
      ),
    ).rejects.toMatchObject({ code: ZOTERO_UNEXPECTED })
  })

  it('refuses a repair page from a different library version', async () => {
    const rows = rowsOf(120)
    await expect(
      readPagesConcurrentlyFolded(
        clientOf(rows, {
          shortAt: new Map([[100, 10]]),
          versionAt: new Map([[110, 8]]),
        }),
        '/items',
        new URLSearchParams(),
        undefined,
        undefined,
        what,
        4,
        (page) => page,
      ),
    ).rejects.toMatchObject({ code: ZOTERO_UNEXPECTED })
  })

  it('refuses an answer from a different instance', async () => {
    const rows = rowsOf(10)
    await expect(
      readPagesConcurrentlyFolded(
        clientOf(rows, { serverId: 'S2' }),
        '/items',
        new URLSearchParams(),
        'S1',
        undefined,
        what,
        4,
        (page) => page,
      ),
    ).rejects.toMatchObject({ code: 'ZOTERO_SERVER_MISMATCH' })
  })

  it('returns one empty page when the listing reports zero rows', async () => {
    const result = await readPagesConcurrentlyFolded(
      clientOf([]),
      '/items',
      new URLSearchParams(),
      undefined,
      undefined,
      what,
      4,
      (page) => page,
    )
    expect(result.total).toBe(0)
    expect(result.pages).toHaveLength(1)
    expect(result.pages[0]?.value).toEqual([])
  })

  it('refuses a later window that returns more rows than requested', async () => {
    const rows = rowsOf(250)
    await expect(
      readPagesConcurrentlyFolded(
        clientOf(rows, { overlongAt: new Set([100]) }),
        '/items',
        new URLSearchParams(),
        undefined,
        undefined,
        what,
        4,
        (page) => page,
      ),
    ).rejects.toMatchObject({ code: ZOTERO_UNEXPECTED })
  })

  it('refuses a repair page that cannot fill its gap', async () => {
    const rows = rowsOf(120)
    await expect(
      readPagesConcurrentlyFolded(
        clientOf(rows, {
          shortAt: new Map([
            [100, 10],
            [110, 0],
          ]),
        }),
        '/items',
        new URLSearchParams(),
        undefined,
        undefined,
        what,
        4,
        (page) => page,
      ),
    ).rejects.toMatchObject({ code: ZOTERO_UNEXPECTED })
  })

  it('returns folded pages in listing order after a short page', async () => {
    const rows = rowsOf(120)
    const result = await readPagesConcurrentlyFolded(
      clientOf(rows, { shortAt: new Map([[100, 10]]) }),
      '/items',
      new URLSearchParams(),
      undefined,
      undefined,
      what,
      4,
      (page) => page,
    )
    expect(
      result.pages.flatMap((page) => page.value).map((row) => (row as { key: string }).key),
    ).toEqual(rows.map((row) => row.key))
  })
})
