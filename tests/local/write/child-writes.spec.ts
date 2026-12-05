/** Operation-specific snapshots must accept real child-item wire shapes. */
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { restoreItems } from '../../../src/local/write-library-maintenance.js'
import { updateNote } from '../../../src/local/write-notes.js'
import { batchItems } from '../../../src/local/write-batch.js'
import { updateItemCollections, updateItemTags } from '../../../src/local/write-item-lists.js'
import {
  batchHeaders,
  COLLECTION_KEY,
  grantAuthorize,
  ITEM_KEY,
  ITEM_REF,
  itemJson,
  startWriteDomainMock,
  writeDeps,
} from '../../helpers/write-domain-fixtures.js'
import type { MockZotero } from '../../helpers/mock-zotero.js'

let mock: MockZotero
beforeEach(async () => {
  mock = await startWriteDomainMock()
})
afterEach(async () => {
  await mock.close()
})

function child(itemType = 'note', data: Record<string, unknown> = {}, includeReceipt = true) {
  // Stateful so the restore's read-back sees the graph it wrote: the item
  // flips out of the Trash and advances when its PATCH lands. A Trash graph
  // read also lists children (a childless object answers an empty page).
  let deleted = data.deleted === 1
  let version = 10
  mock.route('GET', `/api/users/0/items/${ITEM_KEY}`, (_req, _res, h) =>
    h.json(
      itemJson(ITEM_KEY, version, {
        itemType,
        parentItem: 'PARENT01',
        tags: [{ tag: 'existing', type: 1 }],
        ...data,
        deleted: deleted ? 1 : data.deleted === undefined ? undefined : 0,
      }),
      batchHeaders(version),
    ),
  )
  mock.route('GET', `/api/users/0/items/${ITEM_KEY}/children`, (_req, _res, h) =>
    h.json([], { ...batchHeaders(version), 'Total-Results': '0' }),
  )
  mock.route('PATCH', `/api/users/0/items/${ITEM_KEY}`, (req, _res, h) => {
    expect(req.headers['if-unmodified-since-version']).toBe('10')
    deleted = false
    version = 11
    h.raw(204, includeReceipt ? batchHeaders(11) : { 'Zotero-Server-ID': 'srv-write-domain-1' }, '')
  })
  grantAuthorize(mock)
  return writeDeps(mock).deps
}

describe('child item write preconditions', () => {
  it('updates child note HTML without reading tags or collections', async () => {
    const deps = child('note', { tags: undefined })
    await expect(
      updateNote(deps, { item: ITEM_REF, markdown: '**updated**' }),
    ).resolves.toMatchObject({ kind: 'applied', version: 11 })
    expect(JSON.parse(mock.requests.find((r) => r.method === 'PATCH')!.body!)).toEqual({
      note: expect.stringContaining('<strong>updated</strong>'),
    })
  })

  it('refuses to replace a note whose approved version has changed', async () => {
    const deps = child('note', { tags: undefined })
    await expect(
      updateNote(deps, { item: ITEM_REF, markdown: 'stale plan', approvedVersion: 9 }),
    ).rejects.toMatchObject({ code: 'ZOTERO_WRITE_CONFLICT' })
    expect(mock.requests.filter((request) => request.method === 'PATCH')).toHaveLength(0)
  })

  it('returns an unverified receipt for a note PATCH without a version', async () => {
    const deps = child('note', { tags: undefined }, false)
    await expect(updateNote(deps, { item: ITEM_REF, markdown: 'updated' })).resolves.toMatchObject({
      kind: 'committed-unverified',
      reason: 'receipt-unknown',
      key: ITEM_KEY,
      retryable: false,
    })
    expect(mock.requests.filter((request) => request.method === 'PATCH')).toHaveLength(1)
  })

  it.each(['note', 'attachment', 'annotation'])(
    'restores child %s without list state',
    async (itemType) => {
      const deps = child(itemType, { tags: undefined, deleted: 1 })
      const result = await restoreItems(deps, { items: [ITEM_REF] })
      expect(result.failed).toEqual([])
      expect(result.restored).toMatchObject([{ restored: true, version: 11 }])
      expect(JSON.parse(mock.requests.find((r) => r.method === 'PATCH')!.body!)).toEqual({
        deleted: 0,
      })
    },
  )

  it('merges child tags without requiring collection membership', async () => {
    const deps = child()
    await updateItemTags(deps, { item: ITEM_REF, add: ['new'] })
    expect(JSON.parse(mock.requests.find((r) => r.method === 'PATCH')!.body!)).toEqual({
      tags: [{ tag: 'existing', type: 1 }, { tag: 'new' }],
    })
  })

  it('accepts tag-only batch updates on children', async () => {
    const deps = child()
    mock.route('POST', '/api/users/0/items', (_req, _res, h) =>
      h.json(
        {
          successful: {
            '0': itemJson(ITEM_KEY, 11, {
              itemType: 'note',
              tags: [
                { tag: 'existing', type: 1 },
                { tag: 'new', type: 0 },
              ],
            }),
          },
          success: { '0': ITEM_KEY },
          unchanged: {},
          failed: {},
        },
        batchHeaders(11),
      ),
    )
    const result = await batchItems(deps, { update: [{ ref: ITEM_REF, addTags: ['new'] }] })
    expect(result.failed).toEqual([])
    expect(result.updated).toMatchObject([{ addedTags: ['new'], addedCollections: [] }])
  })

  it('refuses direct collection membership on children with a typed argument error', async () => {
    const deps = child()
    await expect(
      updateItemCollections(deps, {
        item: ITEM_REF,
        add: [`zotero://user/0/collection/${COLLECTION_KEY}`],
      }),
    ).rejects.toMatchObject({ code: 'ZOTERO_INVALID_ARGUMENT' })
    expect(mock.requests.some((r) => r.method === 'PATCH')).toBe(false)
  })

  it.each([undefined, 'invalid'])(
    'still refuses missing or malformed tags (%s) before merging',
    async (tags) => {
      const deps = child('note', { tags })
      await expect(updateItemTags(deps, { item: ITEM_REF, add: ['new'] })).rejects.toMatchObject({
        code: 'ZOTERO_UNEXPECTED',
      })
      expect(mock.requests.some((r) => r.method === 'PATCH')).toBe(false)
    },
  )
})
