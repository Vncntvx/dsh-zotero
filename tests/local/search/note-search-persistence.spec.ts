import { mkdir, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { expect, it, vi } from 'vitest'
import type { ZoteroHttpClient } from '../../../src/http-client.js'
import { runSearch } from '../../../src/local/search-domain.js'
import { createSearchIndexCaches } from '../../../src/local/search-index.js'
import { ScopeDirectory } from '../../../src/local/scope-directory.js'
import { PROVIDER_LIMITS, request } from '../../helpers/provider-harness.js'
import { noteRow } from '../../helpers/server/objects.js'
import { withTempDir } from '../../helpers/temp-dir.ts'

it('reuses tokenized note pages across providers only at the same identified revision', async () => {
  await withTempDir(async (root) => {
    let version = 7
    let scans = 0
    const client = {
      getJson: vi.fn(async (_path: string, params: URLSearchParams) => {
        const isNotePage = params.get('itemType') === 'note'
        if (isNotePage) scans++
        return {
          json: isNotePage ? [noteRow({ data: { note: '<p>Reservoir calibration</p>' } })] : [],
          headers: new Headers({
            'Total-Results': isNotePage ? '1' : '0',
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
        request({ query }),
        undefined,
        { includeSupplemental: true },
      )
    expect(await run('reservoir')).toMatchObject({ total: 0, supplemental: { scanned: 1 } })
    expect(await run('calibration')).toMatchObject({ total: 0, supplemental: { scanned: 1 } })
    expect(scans).toBe(1)
    {
      using db = new DatabaseSync(join(root, 'search.sqlite'))
      db.prepare("UPDATE snapshot SET payload = ? WHERE kind = 'notes'").run('{malformed')
    }
    expect(await run('reservoir')).toMatchObject({ total: 0, supplemental: { scanned: 1 } })
    expect(scans).toBe(2)
    for (const payload of [
      { pages: {}, memberships: { ITEM0001: ['COLL0001', 9] }, fetchedAt: 0 },
      { pages: { '0:100': [{ row: {}, tokens: [] }] }, memberships: {}, fetchedAt: 0 },
    ]) {
      {
        using db = new DatabaseSync(join(root, 'search.sqlite'))
        db.prepare("UPDATE snapshot SET payload = ? WHERE kind = 'notes'").run(
          JSON.stringify(payload),
        )
      }
      expect(await run('reservoir')).toMatchObject({ total: 0, supplemental: { scanned: 1 } })
    }
    expect(scans).toBe(4)
    ++version
    await run('reservoir')
    expect(scans).toBe(5)
  })
})

it('rebuilds a capped note scan when its probe finds uncovered notes', async () => {
  await withTempDir(async (root) => {
    const starts: string[] = []
    const client = {
      getJson: vi.fn(async (_path: string, params: URLSearchParams) => {
        const isNotePage = params.get('itemType') === 'note'
        const start = params.get('start') ?? '0'
        if (isNotePage) starts.push(start)
        return {
          json: isNotePage
            ? [
                noteRow({
                  key: start === '0' ? 'NOTE0001' : 'NOTE0002',
                  data: { note: '<p>Reservoir calibration</p>' },
                }),
              ]
            : [],
          headers: new Headers({
            'Total-Results': isNotePage ? '2' : '0',
            'Zotero-Server-ID': 'S1',
            'Last-Modified-Version': '7',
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
    for (const query of ['reservoir', 'calibration']) {
      const result = await runSearch(
        { client, limits: { ...PROVIDER_LIMITS, maxNoteScanRecords: 1 }, searchCaches },
        directory,
        request({ query }),
        undefined,
        { includeSupplemental: true },
      )
      expect(result).toMatchObject({ total: 0, supplemental: { scanned: 1, truncated: true } })
    }
    expect(starts).toEqual(['0', '1', '1'])
  })
})

it.each([undefined, 8])(
  'removes already cached note pages when the cap probe reports revision %s',
  async (drift) => {
    await withTempDir(async (root) => {
      let probeVersion: number | undefined = 7
      const reads: string[] = []
      const client = {
        getJson: vi.fn(async (_path: string, params: URLSearchParams) => {
          const note = params.get('itemType') === 'note'
          const start = params.get('start') ?? '0'
          if (note) reads.push(start)
          const version = note && start === '1' ? probeVersion : 7
          const headers = new Headers({
            'Zotero-Server-ID': 'S1',
            'Total-Results': note ? '2' : '0',
          })
          if (version !== undefined) headers.set('Last-Modified-Version', String(version))
          return {
            json: note
              ? [
                  noteRow({
                    key: start === '0' ? 'NOTE0001' : 'NOTE0002',
                    data: { note: 'Reservoir calibration' },
                  }),
                ]
              : [],
            headers,
          }
        }),
      } as unknown as ZoteroHttpClient
      const directory = new ScopeDirectory(
        client,
        () => 10_000,
        () => 4,
      )
      const run = () =>
        runSearch(
          {
            client,
            limits: { ...PROVIDER_LIMITS, maxNoteScanRecords: 1 },
            searchCaches: createSearchIndexCaches(root),
          },
          directory,
          request({ query: 'reservoir' }),
          undefined,
          { includeSupplemental: true },
        )
      const first = await run()
      expect(first.supplemental).toMatchObject({ scanned: 1, truncated: true })
      expect(reads.splice(0)).toEqual(['0', '1'])
      probeVersion = drift
      await expect(run()).rejects.toThrow('library version changed')
      expect(reads.splice(0)).toEqual(['1'])
      probeVersion = 7
      expect(await run()).toEqual(first)
      expect(reads).toEqual(['0', '1'])
    })
  },
)

it('keeps the note scan verdict when the cached snapshot cannot be deleted', async () => {
  await withTempDir(async (root) => {
    let probeVersion: number | undefined = 7
    const client = {
      getJson: vi.fn(async (_path: string, params: URLSearchParams) => {
        const note = params.get('itemType') === 'note'
        const start = params.get('start') ?? '0'
        const version = note && start === '1' ? probeVersion : 7
        const headers = new Headers({
          'Zotero-Server-ID': 'S1',
          'Total-Results': note ? '2' : '0',
        })
        if (version !== undefined) headers.set('Last-Modified-Version', String(version))
        return {
          json: note
            ? [
                noteRow({
                  key: start === '0' ? 'NOTE0001' : 'NOTE0002',
                  data: { note: 'Reservoir calibration' },
                }),
              ]
            : [],
          headers,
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
        {
          client,
          limits: { ...PROVIDER_LIMITS, maxNoteScanRecords: 1 },
          searchCaches,
        },
        directory,
        request({ query: 'reservoir' }),
        undefined,
        { includeSupplemental: true },
      )
    expect(await run()).toMatchObject({ supplemental: { scanned: 1, truncated: true } })
    await rm(join(root, 'search.sqlite'))
    await mkdir(join(root, 'search.sqlite'))
    probeVersion = 8
    await expect(run()).rejects.toThrow('library version changed')
  })
})
