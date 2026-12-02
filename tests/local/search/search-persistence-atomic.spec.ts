import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { expect, it } from 'vitest'
import { FilteredSearchIndexStore } from '../../../src/local/persistent-filtered-index.js'
import { ITEM_KEY, SECOND_ITEM_KEY } from '../../helpers/server/keys.js'
import { withTempDir } from '../../helpers/temp-dir.ts'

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
    expect(await read()).toBeUndefined()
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

it('refuses corrupted duplicate candidates separated across pages', async () => {
  await withTempDir(async (root) => {
    const store = new FilteredSearchIndexStore(root)
    const listing = {
      serverId: 'S1',
      libraryVersion: 7,
      fetchedAt: 100,
      candidates: [{ key: ITEM_KEY }, { key: SECOND_ITEM_KEY }],
    }
    await store.write('library', listing)
    const first = () => store.readPage('library', listing, { offset: 0, limit: 1 })
    expect(await first()).toEqual({ keys: [ITEM_KEY], total: 2 })
    {
      using db = new DatabaseSync(join(root, 'search.sqlite'))
      db.prepare('UPDATE candidate SET item_key=? WHERE listing_order=1').run(ITEM_KEY)
    }
    expect(await first()).toBeUndefined()
  })
})

it('keeps counts scoped to filter shape and invalidates a republished same-revision listing', async () => {
  await withTempDir(async (root) => {
    const writer = new FilteredSearchIndexStore(root)
    const reader = new FilteredSearchIndexStore(root)
    const revision = { serverId: 'S1', libraryVersion: 7, fetchedAt: 100 }
    await writer.write('everything', {
      ...revision,
      candidates: [
        { key: ITEM_KEY, year: 2022, hasAttachment: false },
        { key: SECOND_ITEM_KEY, year: 2024, hasAttachment: true },
      ],
    })
    const page = (filters = {}) =>
      reader.readPage('everything', revision, { limit: 1, offset: 0, ...filters })
    expect(await page({ yearFrom: 2023 })).toEqual({ keys: [SECOND_ITEM_KEY], total: 1 })
    expect(await page({ yearTo: 2023 })).toEqual({ keys: [ITEM_KEY], total: 1 })
    expect(await page({ hasAttachment: false })).toEqual({ keys: [ITEM_KEY], total: 1 })
    expect(await page({ hasAttachment: false, offset: 1 })).toEqual({ keys: [], total: 1 })
    await writer.write('everything', {
      ...revision,
      candidates: [
        { key: ITEM_KEY, year: 2024, hasAttachment: true },
        { key: SECOND_ITEM_KEY, year: 2024, hasAttachment: true },
      ],
    })
    expect(await page({ yearFrom: 2023 })).toEqual({ keys: [ITEM_KEY], total: 2 })
    expect(await page({ hasAttachment: false })).toEqual({ keys: [], total: 0 })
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
