/**
 * Dynamic-listing validation over a persisted filtered index: a cached page is
 * only served when the ordered key stream still proves the same revision, and
 * a stream that cannot be proven is never accepted as an empty result.
 * @module tests/local/search/search-persistence-listing
 */
import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { expect, it, vi } from 'vitest'
import type { ZoteroHttpClient } from '../../../src/http-client.js'
import { runSearch } from '../../../src/local/search-domain.js'
import { createSearchIndexCaches } from '../../../src/local/search-index.js'
import { ScopeDirectory } from '../../../src/local/scope-directory.js'
import { PROVIDER_LIMITS, request } from '../../helpers/provider-harness.js'
import { searchHit } from '../../helpers/server/objects.js'
import { withTempDir } from '../../helpers/temp-dir.js'

const rows = [
  searchHit({ key: 'ITEM0001', data: { title: 'Needle one' }, meta: { parsedDate: '2024' } }),
  searchHit({ key: 'ITEM0002', data: { title: 'Needle two' }, meta: { parsedDate: '2024' } }),
]

function world(getVersion: () => number, onKeyRead?: () => void | Promise<void>) {
  const listingStarts: number[] = []
  const keyReads: number[] = []
  const getJson = vi.fn(async (_path: string, params: URLSearchParams) => {
    const start = Number(params.get('start') ?? 0)
    const limit = Number(params.get('limit') ?? 100)
    listingStarts.push(start)
    return {
      json: rows.slice(start, start + limit),
      headers: new Headers({
        'Zotero-Server-ID': 'S1',
        'Last-Modified-Version': '7',
        'Total-Results': String(rows.length),
      }),
    }
  })
  const get = vi.fn(async (_path: string, params: URLSearchParams) => {
    keyReads.push(Number(params.get('start') ?? 0))
    await onKeyRead?.()
    return {
      body: rows.map(({ key }) => key).join('\n'),
      headers: new Headers({
        'Zotero-Server-ID': 'S1',
        'Last-Modified-Version': String(getVersion()),
        'Total-Results': String(rows.length),
      }),
    }
  })
  const client = { getJson, get } as unknown as ZoteroHttpClient
  const directory = new ScopeDirectory(
    client,
    () => 60_000,
    () => 2,
  )
  const search = (root: string) =>
    runSearch(
      { client, limits: PROVIDER_LIMITS, searchCaches: createSearchIndexCaches(root) },
      directory,
      request({ mode: 'everything', query: 'needle', yearFrom: 2024, limit: 10 }),
      undefined,
      { includeSupplemental: false },
    )
  return { search, listingStarts, keyReads, getJson }
}

it('serves a persisted dynamic page only while the ordered keys prove the revision', async () => {
  await withTempDir(async (root) => {
    const env = world(() => 7)
    const first = await env.search(root)
    expect(first.total).toBe(2)
    expect(env.getJson).toHaveBeenCalledOnce()

    const second = await env.search(root)
    expect(second.total).toBe(2)
    // The persisted page was validated against the key stream and served
    // without re-listing the candidate objects.
    expect(
      env.getJson.mock.calls.filter(([, params]) => params.get('itemKey') === null),
    ).toHaveLength(1)
    expect(env.keyReads.length).toBeGreaterThan(1)
  })
})

it('rescans once when a persisted page cannot prove the key stream revision', async () => {
  await withTempDir(async (root) => {
    let badOnce = false
    const env = world(() => {
      if (badOnce) {
        badOnce = false
        return 8
      }
      return 7
    })
    await env.search(root)
    badOnce = true
    const rescanned = await env.search(root)
    expect(rescanned.total).toBe(2)
    expect(env.listingStarts).toEqual([0, 0])
    expect(env.keyReads.length).toBeGreaterThanOrEqual(2)
  })
})

it('fails loud after one rescan when the listing and candidates keep drifting', async () => {
  await withTempDir(async (root) => {
    const env = world(() => 8)
    await expect(env.search(root)).rejects.toThrow(/filtered search candidates/)
    expect(env.listingStarts).toEqual([0, 0])
  })
})

it('rescans when the persisted cache becomes unreadable during key validation', async () => {
  await withTempDir(async (root) => {
    let corrupt = false
    const env = world(
      () => 7,
      async () => {
        if (!corrupt) return
        corrupt = false
        await writeFile(join(root, 'search.sqlite'), 'not a database')
      },
    )
    await env.search(root)
    corrupt = true
    const rescanned = await env.search(root)
    expect(rescanned.total).toBe(2)
    expect(env.listingStarts).toEqual([0, 0])
  })
})
