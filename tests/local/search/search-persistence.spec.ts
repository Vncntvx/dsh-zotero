import { join } from 'node:path'
import { chmod, readFile, symlink, writeFile } from 'node:fs/promises'
import { DatabaseSync } from 'node:sqlite'
import { expect, it, vi } from 'vitest'
import type { ZoteroHttpClient } from '../../../src/http-client.js'
import { DiagnosticsRecorder } from '../../../src/diagnostics.js'
import { runSearch } from '../../../src/local/search-domain.js'
import { createSearchIndexCaches } from '../../../src/local/search-index.js'
import { ScopeDirectory } from '../../../src/local/scope-directory.js'
import { FilteredSearchIndexStore } from '../../../src/local/persistent-filtered-index.js'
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
    const client = {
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
    } as unknown as ZoteroHttpClient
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
    expect(await run(reopened, 1)).toEqual(expected)
    expect(reads.splice(0)).toEqual([100, 100, 50])
    expect(await run(createSearchIndexCaches(root), 1)).toEqual(expected)
    expect(reads.splice(0)).toEqual([100, 100, 50])
    ++version
    expect(await run(reopened)).toEqual(expected)
    expect(reads.splice(0)).toEqual([100, 100, 50])
    revokeOnProbe = true
    expect(await run()).toEqual(expected)
    expect(reads.splice(0)).toEqual([1, 100, 100, 50])
    await chmod(join(root, 'search.sqlite'), 0o600)
    await writeFile(join(root, 'search.sqlite'), 'invalid database')
    expect(await run()).toEqual(expected)
    expect(reads).toEqual([100, 100, 50])
  })
})

it('preserves the newest complete filtered generation when writes finish out of order or fail', async () => {
  await withTempDir(async (root) => {
    const store = new FilteredSearchIndexStore(root)
    const retained = {
      serverId: 'S1',
      libraryVersion: 10,
      fetchedAt: 100,
      candidates: [{ key: ITEM_KEY }],
    }
    const read = () => store.readPage('library', retained, { offset: 0, limit: 10 })
    await store.write('library', retained)
    await store.write('library', { ...retained, libraryVersion: 9, candidates: [] })
    expect(await read()).toEqual({ keys: [ITEM_KEY], total: 1 })
    await expect(
      store.write('library', {
        ...retained,
        libraryVersion: 11,
        candidates: [{ key: SECOND_ITEM_KEY }, { key: ITEM_KEY, year: 2024.1 }],
      }),
    ).rejects.toThrow('INTEGER')
    expect(await read()).toEqual({ keys: [ITEM_KEY], total: 1 })
    await store.write('unversioned', { ...retained, libraryVersion: undefined })
    expect(await store.readRevision('unversioned')).toBeUndefined()
    {
      using db = new DatabaseSync(join(root, 'search.sqlite'))
      db.exec('DELETE FROM candidate')
    }
    expect(await read()).toBeUndefined()
  })
})

it('keeps the last complete note snapshot if a database write fails', async () => {
  await withTempDir(async (root) => {
    const store = new FilteredSearchIndexStore(root)
    const original = { pages: {}, memberships: {}, fetchedAt: 100 }
    await store.writeSnapshot('notes', 'library', original)
    {
      using db = new DatabaseSync(join(root, 'search.sqlite'))
      db.exec(`CREATE TRIGGER reject_snapshot BEFORE INSERT ON snapshot
        BEGIN SELECT RAISE(ABORT, 'snapshot write rejected'); END;`)
    }
    await expect(
      store.writeSnapshot('notes', 'library', { ...original, fetchedAt: 200 }),
    ).rejects.toThrow('snapshot write rejected')
    expect(await store.readSnapshot('notes', 'library')).toEqual(original)
  })
})

it('independently validates persisted attachment parents before reuse', async () => {
  await withTempDir(async (root) => {
    const rows = [ITEM_KEY, SECOND_ITEM_KEY].map((key) => searchHit({ key }))
    let parent = ITEM_KEY
    let version = 7
    const attachmentFetches: number[] = []
    const client = {
      getJson: vi.fn(async (_path: string, params: URLSearchParams) => {
        const attachments = params.get('itemType') === 'attachment'
        const keys = params.get('itemKey')?.split(',')
        const limit = Number(params.get('limit') ?? 100)
        if (attachments) attachmentFetches.push(limit)
        return {
          json: attachments
            ? [attachment({ data: { parentItem: parent } })]
            : rows.filter(({ key }) => keys === undefined || keys.includes(key)).slice(0, limit),
          headers: new Headers({
            'Total-Results': attachments ? '1' : '2',
            'Zotero-Server-ID': 'S1',
            'Last-Modified-Version': String(version),
          }),
        }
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
    expect(attachmentFetches.splice(0)).toEqual([1])

    parent = SECOND_ITEM_KEY
    ++version
    expect((await run('other signature')).items.map(({ ref }) => ref)).toEqual([
      `zotero://user/0/item/${SECOND_ITEM_KEY}?server=S1`,
    ])
    expect(attachmentFetches.splice(0)).toEqual([1, 100])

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
    let probesBeforeChange = -1
    const client = {
      getJson: vi.fn(async (path: string, params?: URLSearchParams) => {
        const single = path.endsWith(`/${ITEM_KEY}`)
        if (!single && params?.get('limit') === '1' && --probesBeforeChange === 0) {
          ++version
          title = 'Changed at the new revision'
        }
        const row = searchHit({
          key: ITEM_KEY,
          data: { title, deleted: 1 },
          meta: { parsedDate: '2023' },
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
    expect(objectReads).toBe(1)
    expect(await run()).toEqual(first)
    expect(objectReads).toBe(1)
    probesBeforeChange = 2
    expect((await run()).items[0]?.title).toBe('Changed at the new revision')
    expect(version).toBe(8)
  })
})
