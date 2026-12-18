/** Metadata target protection and proof across non-atomic native batches. */
import { afterEach, beforeEach, it, expect } from 'vitest'
import { WRITE_ABORTED_AFTER_DISPATCH_MESSAGE } from '../../../src/errors.js'
import { updateItem } from '../../../src/local/write-domain.js'
import { batchItems } from '../../../src/local/write-batch.js'
import { previewMetadata } from '../../../src/local/write-metadata.js'
import { parseRef } from '../../../src/refs.js'
import {
  ITEM_REF,
  ITEM_KEY,
  COLLECTION_KEY,
  batchHeaders,
  grantAuthorize,
  itemJson,
  serveItemRead,
  serveMetadataItem,
  startWriteDomainMock,
  writeDeps,
} from '../../helpers/write-domain-fixtures.js'
import type { MockZotero } from '../../helpers/mock-zotero.js'

let mock: MockZotero
const path = '/api/users/0/items'
const clear = { item: ITEM_REF, expectedVersion: 10, clear: ['url'] } as const
const original = {
  title: 'Paper',
  url: 'https://example.org',
  tags: [{ tag: 'auto', type: 1 }],
  collections: [],
}
beforeEach(async () => {
  mock = await startWriteDomainMock()
  grantAuthorize(mock)
  mock.route('GET', '/api/itemTypeFields', (_req, _res, h) =>
    h.json(
      ['url', 'title', 'DOI', 'extra'].map((field) => ({ field })),
      batchHeaders(20),
    ),
  )
})
afterEach(async () => {
  await mock.close()
})

it.each(['attachment', 'note', 'annotation'])(
  'rejects %s disguised as a regular item before schema lookup',
  async (itemType) => {
    serveItemRead(mock, { data: { ...original, itemType } })
    await expect(updateItem(writeDeps(mock).deps, clear)).rejects.toMatchObject({
      code: 'ZOTERO_INVALID_ARGUMENT',
    })
    expect(
      mock.requests.some((r) => r.method !== 'GET' || r.pathname === '/api/itemTypeFields'),
    ).toBe(false)
  },
)

it.each([{ title: '  ' }, { deleted: true }, { extra: 'DOI: 10.1/abc' }, { extra: 'Type: book' }])(
  'blocks unsafe clears (%j)',
  async (data) => {
    serveItemRead(mock, { data: { ...original, ...data } })
    await expect(updateItem(writeDeps(mock).deps, clear)).rejects.toMatchObject({
      code: 'ZOTERO_INVALID_ARGUMENT',
    })
    expect(mock.requests.every((r) => r.method === 'GET')).toBe(true)
  },
)

it('allows a replacement title and removal of risky Extra in the same patch', async () => {
  serveMetadataItem(mock, { url: 'resolver', extra: 'DOI: 10.1/a' }, 21)
  const { deps } = writeDeps(mock)
  const request = { ...clear, set: { title: ' Title ' }, clear: ['url', 'extra'] as const }
  const { approval } = await previewMetadata(deps, request)
  await expect(
    updateItem(deps, { ...request, approvedMetadata: approval, set: { title: 'Other' } }),
  ).rejects.toMatchObject({ code: 'ZOTERO_WRITE_CONFLICT' })
  expect(mock.requests.every((r) => r.method === 'GET')).toBe(true)
  await expect(updateItem(deps, { ...request, approvedMetadata: approval })).resolves.toMatchObject(
    { kind: 'applied', changed: ['extra', 'title', 'url'], cleared: ['extra', 'url'] },
  )
  await expect(updateItem(deps, { ...clear, expectedVersion: 21 })).resolves.toMatchObject({
    version: 21,
    unchanged: true,
    changed: [],
    cleared: [],
  })
  expect(mock.requests.filter((r) => r.method === 'PATCH')).toHaveLength(1)
})

it('rejects an oversized review rather than truncating deleted data', async () => {
  serveItemRead(mock, { data: { ...original, extra: 'x'.repeat(65536) } })
  await expect(
    previewMetadata(writeDeps(mock).deps, { ...clear, clear: ['extra'] }),
  ).rejects.toThrow('64 KiB')
  expect(mock.requests.every((r) => r.method === 'GET')).toBe(true)
})

it('does not accept a 204 when the URL survived, even at the new version', async () => {
  let version = 10
  mock.route('GET', `${path}/${ITEM_KEY}`, (_req, _res, h) =>
    h.json(itemJson(ITEM_KEY, version, original), batchHeaders(version)),
  )
  mock.route('PATCH', `${path}/${ITEM_KEY}`, (_req, _res, h) =>
    h.raw(204, batchHeaders(++version), ''),
  )
  await expect(updateItem(writeDeps(mock).deps, clear)).resolves.toMatchObject({
    kind: 'committed-unverified',
    reason: 'saved-state-unverified',
    libraryVersion: 11,
    retryable: false,
  })
  expect(version).toBe(11)
})

it('preserves original indices and only fills missing evidence, never contradictory fields', async () => {
  const keys = [ITEM_KEY, 'SKIP0002', 'FAIL0003', 'READ0004', 'DIFF0005', 'TAGS0006']
  const reads: string[][] = []
  mock.route('GET', path, (_req, _res, h, params) => {
    const requested = params.get('itemKey')!.split(',')
    reads.push(requested)
    h.json(
      requested.map((key) =>
        itemJson(key, reads.length === 1 ? 10 : 22, {
          ...original,
          url: key === keys[1] || reads.length > 1 ? '' : original.url,
        }),
      ),
      batchHeaders(reads.length === 1 ? 20 : 24),
    )
  })
  mock.route('POST', path, (_req, _res, h) =>
    h.json(
      {
        successful: {
          0: itemJson(ITEM_KEY, 21, {
            ...original,
            url: '',
            DOI: '10.1/new',
            tags: [{ tag: 'added' }, ...original.tags],
            collections: [COLLECTION_KEY],
          }),
          2: itemJson(keys[3]!, 22),
          3: itemJson(keys[4]!, 23, { title: 'Unexpected' }),
          4: itemJson(keys[5]!, 24, { ...original, url: '', tags: [{ tag: 'auto' }] }),
        },
        success: {},
        unchanged: {},
        failed: { 1: { key: keys[2], code: 412, message: 'Conflict' } },
      },
      batchHeaders(24),
    ),
  )
  const result = await batchItems(writeDeps(mock).deps, {
    update: keys.map((key, i) => ({
      ref: parseRef(`zotero://user/0/item/${key}`),
      expectedVersion: 10,
      clear: ['url'],
      ...(i === 0
        ? { set: { doi: '10.1/new' }, addTags: ['added'], addCollections: ['方法论'] }
        : {}),
    })),
  })
  expect(result.kind).toBe('partial')
  expect(result.updated).toMatchObject([
    {
      index: 0,
      changed: ['doi', 'url'],
      cleared: ['url'],
      addedTags: ['added'],
      addedCollections: [expect.stringContaining(COLLECTION_KEY)],
    },
    { index: 1, unchanged: true, changed: [], cleared: [] },
    { index: 3, version: 22 },
  ])
  expect(result.failed).toMatchObject([{ index: 2, code: 'ZOTERO_WRITE_CONFLICT' }])
  expect(result.unverified).toMatchObject([
    { index: 4, retryable: false, version: 23 },
    { index: 5, retryable: false, version: 24 },
  ])
  expect(reads).toEqual([keys, [keys[3]]])
  const sends = mock.requests.filter((r) => r.method === 'POST' && r.pathname === path)
  expect(sends).toHaveLength(1)
  expect(JSON.parse(sends[0]!.body)[0]).toEqual({
    key: ITEM_KEY,
    version: 10,
    url: '',
    DOI: '10.1/new',
    tags: [...original.tags, { tag: 'added' }],
    collections: [COLLECTION_KEY],
  })
})

it('stops on the native library precondition without resubmitting', async () => {
  mock.route('GET', path, (_req, _res, h) =>
    h.json([itemJson(ITEM_KEY, 10, original)], batchHeaders(20)),
  )
  mock.route('POST', path, (_req, _res, h) => h.raw(412, batchHeaders(21), 'Version conflict'))
  await expect(
    batchItems(writeDeps(mock).deps, {
      update: [{ ref: ITEM_REF, expectedVersion: 10, clear: ['url'] }],
    }),
  ).rejects.toMatchObject({ code: 'ZOTERO_WRITE_CONFLICT' })
  expect(mock.requests.filter((r) => r.method === 'POST' && r.pathname === path)).toHaveLength(1)
})

it('reports a post-dispatch abort during the metadata proof read as commit-unknown', async () => {
  const controller = new AbortController()
  let patched = false
  const itemPath = `${path}/${ITEM_KEY}`
  mock.route('GET', itemPath, (_req, _res, h) => {
    if (!patched)
      return h.json(itemJson(ITEM_KEY, 10, { ...original, title: 'Old' }), batchHeaders(10))
    controller.abort()
    return h.delayJson(itemJson(ITEM_KEY, 11, { ...original, title: 'New' }), 1000)
  })
  mock.route('PATCH', itemPath, (_req, _res, h) => {
    patched = true
    h.raw(204, batchHeaders(11), '')
  })
  await expect(
    updateItem(
      writeDeps(mock).deps,
      { item: ITEM_REF, expectedVersion: 10, set: { title: 'New' } },
      controller.signal,
    ),
  ).rejects.toMatchObject({
    name: 'ZoteroWriteCommitUnknownError',
    message: WRITE_ABORTED_AFTER_DISPATCH_MESSAGE,
  })
  expect(mock.requests.filter((r) => r.method === 'PATCH' && r.pathname === itemPath)).toHaveLength(
    1,
  )
})
