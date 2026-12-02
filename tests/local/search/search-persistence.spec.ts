import { join } from 'node:path'
import { chmod, readFile, symlink, writeFile } from 'node:fs/promises'
import { DatabaseSync } from 'node:sqlite'
import { expect, it, vi } from 'vitest'
import type { ZoteroHttpClient } from '../../../src/http-client.js'
import { DiagnosticsRecorder } from '../../../src/diagnostics.js'
import { ZoteroError, ZOTERO_RESPONSE_TOO_LARGE } from '../../../src/errors.js'
import { MAX_LISTING_ROWS } from '../../../src/local/pagination.js'
import { runSearch } from '../../../src/local/search-domain.js'
import { createSearchIndexCaches } from '../../../src/local/search-index.js'
import { ScopeDirectory } from '../../../src/local/scope-directory.js'
import { PROVIDER_LIMITS, request } from '../../helpers/provider-harness.js'
import { attachment, noteRow, searchHit } from '../../helpers/server/objects.js'
import { ITEM_KEY, SECOND_ITEM_KEY } from '../../helpers/server/keys.js'
import { withTempDir } from '../../helpers/temp-dir.ts'

it('reopens a persisted filtered index with one revision probe and rebuilds after drift or corruption', async () => {
  await withTempDir(async (root) => {
    const rows = Array.from({ length: 250 }, (_, i) =>
      searchHit({
        key: `ITEM${String(i).padStart(4, '0')}`,
        data: { title: `Paper ${i}`, date: '2023' },
        meta: { parsedDate: '2023' },
      }),
    )
    let version = 7
    let revokeOnProbe = false
    const reads: number[] = []
    const transport = {
      getJson: vi.fn(async (_path: string, params: URLSearchParams) => {
        const keys = params.get('itemKey')?.split(',')
        const start = Number(params.get('start') ?? 0)
        const limit = Number(params.get('limit') ?? 100)
        if (keys === undefined) reads.push(limit)
        if (limit === 1 && keys === undefined && revokeOnProbe) {
          revokeOnProbe = false
          await chmod(join(root, 'search.sqlite'), 0o644)
        }
        return {
          json:
            keys === undefined
              ? rows.slice(start, start + limit)
              : rows.filter(({ key }) => keys.includes(key)),
          headers: new Headers({
            'Total-Results': '250',
            'Zotero-Server-ID': 'S1',
            'Last-Modified-Version': String(version),
          }),
        }
      }),
      get: async (path: string, params: URLSearchParams) => {
        const { json, headers } = await transport.getJson(path, params)
        return { body: json.map(({ key }) => key).join('\n'), headers }
      },
    }
    const client = transport as unknown as ZoteroHttpClient
    const directory = new ScopeDirectory(
      client,
      () => 10_000,
      () => 4,
    )
    const diagnostics = new DiagnosticsRecorder()
    diagnostics.setThreshold('debug')
    const run = (searchCaches = createSearchIndexCaches(root), cacheGeneration = 0) =>
      runSearch(
        { client, limits: PROVIDER_LIMITS, searchCaches, sink: diagnostics.sink },
        directory,
        request({ yearFrom: 2023, limit: 1 }),
        undefined,
        { includeSupplemental: false, cacheGeneration },
      )
    const expected = await run()
    expect(reads.splice(0)).toEqual([100, 100, 50])
    const reopened = createSearchIndexCaches(root)
    expect(await run(reopened)).toEqual(expected)
    expect(reads.splice(0)).toEqual([1])
    expect(diagnostics.snapshot().entries).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          event: 'search.filtered.scan',
          detail: expect.objectContaining({ pages: 3, rows: 250, ok: true }),
        }),
        expect.objectContaining({ event: 'search.filtered.cache', detail: { layer: 'disk' } }),
        expect.objectContaining({
          event: 'search.filtered.keys',
          detail: expect.objectContaining({ keys: 1, ok: true }),
        }),
      ]),
    )
    for (let generation = 1; generation <= 10; generation++) {
      expect(await run(reopened, generation)).toEqual(expected)
      expect(reads.splice(0)).toEqual([1])
    }
    ++version
    expect(await run(reopened)).toEqual(expected)
    expect(reads.splice(0)).toEqual([1, 100, 100, 50])
    revokeOnProbe = true
    expect(await run()).toEqual(expected)
    expect(reads.splice(0)).toEqual([1, 100, 100, 50])
    await chmod(join(root, 'search.sqlite'), 0o600)
    await writeFile(join(root, 'search.sqlite'), 'invalid database')
    expect(await run()).toEqual(expected)
    expect(reads).toEqual([100, 100, 50])
  })
})

it('compares the ordered fulltext candidate stream at an unchanged library revision', async () => {
  await withTempDir(async (root) => {
    const initialRows = Array.from(
      { length: 125 },
      (_, i) => `ITEM${String(i).padStart(4, '0')}`,
    ).map((key) => searchHit({ key, meta: { parsedDate: '2023', numChildren: 0 } }))
    let listing = initialRows
    const headers = new Headers({
      'Total-Results': String(initialRows.length),
      'Zotero-Server-ID': 'S1',
      'Last-Modified-Version': '7',
    })
    const readRows = vi.fn(async (_path: string, params: URLSearchParams) => {
      const keys = params.get('itemKey')?.split(',')
      return {
        json:
          keys === undefined
            ? listing.slice(
                Number(params.get('start')),
                Number(params.get('start')) + Number(params.get('limit')),
              )
            : listing.filter(({ key }) => keys.includes(key)),
        headers,
      }
    })
    const readKeys = vi.fn(async (_path: string, params: URLSearchParams) => {
      expect(params.get('format')).toBe('keys')
      const start = Number(params.get('start'))
      const limit = Number(params.get('limit'))
      // Model a server that caps even explicitly requested key windows.
      const keys = listing.slice(start, start + Math.min(limit, 80)).map(({ key }) => key)
      return { body: keys.join('\n') + (keys.length ? '\n' : ''), headers }
    })
    const client = { getJson: readRows, get: readKeys } as unknown as ZoteroHttpClient
    const scopes = new ScopeDirectory(
      client,
      () => 10_000,
      () => 4,
    )
    const searchCaches = createSearchIndexCaches(root)
    const read = (cacheGeneration: number) =>
      runSearch(
        { client, limits: PROVIDER_LIMITS, searchCaches },
        scopes,
        request({ yearFrom: 2023, query: 'term', mode: 'everything', limit: 2 }),
        undefined,
        { includeSupplemental: false, cacheGeneration },
      )
    const cold = await read(0)
    const refsOf = (rows: typeof initialRows) =>
      rows.slice(0, 2).map(({ key }) => `zotero://user/0/item/${key}?server=S1`)
    expect(cold.items.map(({ ref }) => ref)).toEqual(refsOf(initialRows))
    expect(await read(1)).toEqual(cold)
    expect(readRows.mock.calls.at(-1)?.[1].has('itemKey')).toBe(true)
    listing = [...initialRows].reverse()
    expect((await read(1)).items.map(({ ref }) => ref)).toEqual(refsOf(listing))
    expect(readRows.mock.calls.at(-1)?.[1].has('itemKey')).toBe(false)
    expect(readKeys.mock.calls.map(([, params]) => params.get('start'))).toEqual([
      '0',
      '80', // confirm the cold scan before serving it
      '0',
      '80', // validate the persisted candidates
      '0',
      '80', // observe drift at an unchanged revision
      '0',
      '80', // confirm the replacement scan
    ])

    readRows.mockClear()
    readKeys.mockClear()
    readKeys.mockRejectedValueOnce(
      new ZoteroError('Response cap exceeded', ZOTERO_RESPONSE_TOO_LARGE),
    )
    expect((await read(1)).items.map(({ ref }) => ref)).toEqual(refsOf(listing))
    expect(readRows.mock.calls.every(([, params]) => params.has('itemKey'))).toBe(true)
    expect(readKeys.mock.calls.map(([, params]) => params.get('limit'))).toEqual([
      String(MAX_LISTING_ROWS),
      '5000',
      '5000',
    ])

    // The iterator must not publish a scan whose ordered keys changed between windows.
    const stale = [...initialRows.slice(0, 100), ...initialRows.slice(99, 124)]
    listing = initialRows
    readRows.mockImplementationOnce(async () => ({ json: stale.slice(0, 100), headers }))
    readRows.mockImplementationOnce(async () => ({ json: stale.slice(100), headers }))
    expect(await read(2)).toEqual(cold)
  })
})

it('independently validates persisted attachment parents before reuse', async () => {
  await withTempDir(async (root) => {
    const rows = [ITEM_KEY, SECOND_ITEM_KEY].map((key) => searchHit({ key }))
    let objectVersion = 1
    let parent = ITEM_KEY
    let version = 7
    const attachmentFetches: number[] = []
    const client = {
      getJson: vi.fn(async (_path: string, params: URLSearchParams) => {
        const attachments = params.get('itemType') === 'attachment'
        const keys = params.get('itemKey')?.split(',')
        const limit = Number(params.get('limit') ?? 100)
        if (attachments) attachmentFetches.push(params.get('format') === 'versions' ? -1 : limit)
        if (keys?.includes('ATCH1234')) attachmentFetches.push(-2)
        return {
          json:
            params.get('format') === 'versions'
              ? { ATCH1234: objectVersion }
              : attachments || keys?.includes('ATCH1234')
                ? [
                    attachment({
                      key: 'ATCH1234',
                      version: objectVersion,
                      data: { parentItem: parent },
                    }),
                  ]
                : rows
                    .filter(({ key }) => keys === undefined || keys.includes(key))
                    .slice(0, limit),
          headers: new Headers({
            'Total-Results': attachments ? '1' : '2',
            'Zotero-Server-ID': 'S1',
            'Last-Modified-Version': String(version),
          }),
        }
      }),
      get: async () => ({
        body: ITEM_KEY,
        headers: new Headers({
          'Last-Modified-Version': String(version),
          'Zotero-Server-ID': 'S1',
        }),
      }),
    } as unknown as ZoteroHttpClient
    const directory = new ScopeDirectory(
      client,
      () => 10_000,
      () => 4,
    )
    const run = (query: string) =>
      runSearch(
        { client, limits: PROVIDER_LIMITS, searchCaches: createSearchIndexCaches(root) },
        directory,
        request({ query, hasAttachment: true }),
        undefined,
        { includeSupplemental: false },
      )
    const first = await run('initial signature')
    expect(first.items.map(({ ref }) => ref)).toEqual([
      `zotero://user/0/item/${ITEM_KEY}?server=S1`,
    ])
    expect(attachmentFetches.splice(0)).toEqual([100])
    expect((await run('other signature')).items).toEqual(first.items)
    expect(attachmentFetches.splice(0)).toEqual([])

    parent = SECOND_ITEM_KEY
    ++version
    ++objectVersion
    expect((await run('other signature')).items.map(({ ref }) => ref)).toEqual([
      `zotero://user/0/item/${SECOND_ITEM_KEY}?server=S1`,
    ])
    expect(attachmentFetches.splice(0)).toEqual([-1, -2])

    {
      using db = new DatabaseSync(join(root, 'search.sqlite'))
      db.prepare("UPDATE snapshot SET payload = ? WHERE kind = 'attachments'").run('{malformed')
    }
    expect((await run('initial signature')).total).toBe(1)
    expect(attachmentFetches).toEqual([100])
  })
})

it('rejects a database symlink and keeps filtered search available', async () => {
  await withTempDir(async (root) => {
    const target = join(root, 'unrelated')
    await writeFile(target, 'untouched')
    await symlink(target, join(root, 'search.sqlite'))
    const client = {
      getJson: vi.fn(async (_path: string, params: URLSearchParams) => ({
        json:
          params.get('itemType') === 'note'
            ? [noteRow({ data: { note: '<p>Reservoir</p>' } })]
            : params.get('itemType') === 'attachment'
              ? [attachment({ data: { parentItem: ITEM_KEY } })]
              : [searchHit({ key: ITEM_KEY, meta: { parsedDate: '2023' } })],
        headers: new Headers({
          'Total-Results': '1',
          'Zotero-Server-ID': 'S1',
          'Last-Modified-Version': '7',
        }),
      })),
    } as unknown as ZoteroHttpClient
    const directory = new ScopeDirectory(
      client,
      () => 10_000,
      () => 4,
    )
    const verify = (options: Parameters<typeof request>[0], includeSupplemental = false) =>
      runSearch(
        { client, limits: PROVIDER_LIMITS, searchCaches: createSearchIndexCaches(root) },
        directory,
        request(options),
        undefined,
        { includeSupplemental },
      )
    expect(await verify({ yearFrom: 2023, hasAttachment: true })).toMatchObject({ total: 1 })
    expect(await verify({ query: 'reservoir' }, true)).toMatchObject({
      total: 1,
      supplemental: {
        scanned: 1,
        items: [expect.objectContaining({ ref: expect.stringContaining('NOTE1111') })],
      },
    })
    expect(await readFile(target, 'utf8')).toBe('untouched')
  })
})

it('reuses trashed rows only while the exact listing revision remains proven', async () => {
  await withTempDir(async (root) => {
    let version = 7
    let title = 'First title'
    let objectReads = 0

    const client = {
      getJson: vi.fn(async (path: string, params?: URLSearchParams) => {
        const single = path.endsWith(`/${ITEM_KEY}`)
        const row = searchHit({
          key: ITEM_KEY,
          data: { title, deleted: 1 },
          meta: { parsedDate: '2023', numChildren: 0 },
        })
        if (single) objectReads++
        else expect(params?.get('includeTrashed')).toBe('1')
        return {
          json: single ? row : [row],
          headers: new Headers({
            'Total-Results': '1',
            'Zotero-Server-ID': 'S1',
            'Last-Modified-Version': String(version),
          }),
        }
      }),
      get: async () => ({
        body: ITEM_KEY,
        headers: new Headers({
          'Last-Modified-Version': String(version),
          'Zotero-Server-ID': 'S1',
        }),
      }),
    } as unknown as ZoteroHttpClient
    const directory = new ScopeDirectory(
      client,
      () => 10_000,
      () => 4,
    )
    const searchCaches = createSearchIndexCaches(root)
    const run = () =>
      runSearch(
        { client, limits: PROVIDER_LIMITS, searchCaches },
        directory,
        request({ yearFrom: 2023, includeTrashed: true }),
        undefined,
        { includeSupplemental: false },
      )
    const first = await run()
    expect(first.items[0]?.title).toBe(title)
    expect(await run()).toEqual(first)
    expect(objectReads).toBe(0)
    expect(await run()).toEqual(first)
    expect(objectReads).toBe(0)
    ++version
    title = 'Changed at the new revision'
    expect((await run()).items[0]?.title).toBe('Changed at the new revision')
    expect(version).toBe(8)
  })
})
