/** Live wire semantics with an isolated scripted Local API. */
import { expect, it } from 'vitest'
import { setupProvider, teardownProvider } from '../helpers/provider-harness.ts'
import { serveJson } from '../helpers/server/serve.ts'
import { attachment, versionHeaders } from '../helpers/server/objects.ts'
import { ATTACHMENT_KEY, ITEM_KEY, SECOND_ITEM_KEY } from '../helpers/server/keys.ts'
import {
  ZOTERO_NOT_FOUND,
  ZOTERO_PROVIDER_UNAVAILABLE,
  ZOTERO_UNEXPECTED,
} from '../../src/errors.ts'

const ref = `zotero://user/0/attachment/${ATTACHMENT_KEY}?server=S1`
const signal = new AbortController().signal
const personal = { type: 'user', id: 0 } as const
const prefix = '/api/users/0'
const attachmentPath = `${prefix}/items/${ATTACHMENT_KEY}`
const parentPath = `${prefix}/items/${ITEM_KEY}`
const collection = 'COLL0001'
const parent = (data: Record<string, unknown> = {}, meta?: { parsedDate: string }) => ({
  key: ITEM_KEY,
  meta,
  data: {
    key: ITEM_KEY,
    itemType: 'journalArticle',
    title: 'Evidence',
    collections: [collection],
    ...data,
  },
})

it('validates the current server for library and collection scopes', async () => {
  const harness = await setupProvider()
  try {
    serveJson(harness.mock, `${prefix}/collections`, [], versionHeaders())
    serveJson(
      harness.mock,
      `${prefix}/collections/${collection}`,
      { key: collection },
      versionHeaders(),
    )
    expect(
      await harness.provider.parsedSearchAuthority(personal, undefined, undefined, signal),
    ).toBe('S1')
    expect(await harness.provider.parsedSearchAuthority(personal, collection, 'S1', signal)).toBe(
      'S1',
    )
    await expect(
      harness.provider.parsedSearchAuthority(personal, 'MISSING1', 'S1', signal),
    ).rejects.toMatchObject({ code: ZOTERO_NOT_FOUND })
    serveJson(harness.mock, '/api/groups/42/collections', [], { 'Zotero-API-Version': '3' })
    await expect(
      harness.provider.parsedSearchAuthority(
        { type: 'group', id: 42 },
        undefined,
        undefined,
        signal,
      ),
    ).rejects.toMatchObject({ code: ZOTERO_PROVIDER_UNAVAILABLE })
  } finally {
    await teardownProvider(harness)
  }
})

it.each([
  { where: 'attachment', data: { deleted: true }, code: ZOTERO_NOT_FOUND },
  { where: 'parent', data: { deleted: 1 }, code: ZOTERO_NOT_FOUND },
  { where: 'parent', data: { collections: ['broken'] }, code: ZOTERO_UNEXPECTED },
] as const)('rejects unusable $where collection authority', async ({ where, data, code }) => {
  const harness = await setupProvider()
  try {
    serveJson(
      harness.mock,
      attachmentPath,
      attachment({ data: { parentItem: ITEM_KEY, ...(where === 'attachment' ? data : {}) } }),
      versionHeaders(),
    )
    serveJson(harness.mock, parentPath, parent(where === 'parent' ? data : {}), versionHeaders())
    await expect(harness.provider.parsedSearchAttachment(ref, signal)).rejects.toMatchObject({
      code,
    })
  } finally {
    await teardownProvider(harness)
  }
})

it('requires a library version before parsed membership can be trusted', async () => {
  const harness = await setupProvider()
  try {
    serveJson(harness.mock, `${prefix}/items`, [attachment({ data: { parentItem: ITEM_KEY } })], {
      'Zotero-Server-ID': 'S1',
      'Total-Results': '1',
    })
    await expect(
      harness.provider.parsedSearchAttachments(personal, [ref], 'S1', signal),
    ).rejects.toMatchObject({
      code: ZOTERO_UNEXPECTED,
      message: expect.stringContaining('version'),
    })
  } finally {
    await teardownProvider(harness)
  }
})

it('requires the active-only attachment read to name its serving database', async () => {
  const harness = await setupProvider()
  try {
    serveJson(harness.mock, attachmentPath, attachment({ data: { parentItem: ITEM_KEY } }), {
      'Last-Modified-Version': '20',
    })
    await expect(harness.provider.parsedSearchAttachment(ref, signal)).rejects.toMatchObject({
      code: ZOTERO_UNEXPECTED,
      message: expect.stringContaining('serving database'),
    })
  } finally {
    await teardownProvider(harness)
  }
})

it('requires the active-only parent read to name the same serving database', async () => {
  const harness = await setupProvider()
  try {
    serveJson(
      harness.mock,
      attachmentPath,
      attachment({ data: { parentItem: ITEM_KEY } }),
      versionHeaders('S1', 20),
    )
    serveJson(harness.mock, parentPath, parent(), { 'Last-Modified-Version': '20' })
    await expect(harness.provider.parsedSearchAttachment(ref, signal)).rejects.toMatchObject({
      code: ZOTERO_UNEXPECTED,
      message: expect.stringContaining('serving database'),
    })
  } finally {
    await teardownProvider(harness)
  }
})

it('reuses initial membership only at the authoritative revision and always rereads selected identities', async () => {
  const harness = await setupProvider()
  let revision = 12
  let title = 'Before'
  let serverId = 'S1'
  const requests: string[] = []
  try {
    harness.mock.route('GET', `${prefix}/items`, (_req, _res, helpers, params) => {
      const key = params.get('itemKey')
      requests.push(key ?? params.get('format') ?? 'unknown')
      const rows =
        key === ATTACHMENT_KEY
          ? [attachment({ data: { parentItem: ITEM_KEY } })]
          : key === ITEM_KEY
            ? [parent({ title })]
            : []
      helpers.json(rows, versionHeaders(serverId, revision))
    })
    const candidate = () =>
      harness.provider.parsedSearchAttachments(personal, [ref], 'S1', signal, true)
    const initial = await candidate()
    expect(initial.entries.get(ref)?.item?.title).toBe('Before')
    expect(requests.splice(0)).toEqual([ATTACHMENT_KEY, ITEM_KEY])

    const cached = await candidate()
    expect(cached.entries).toEqual(initial.entries)
    expect(requests.splice(0)).toEqual(['keys'])
    const selected = await harness.provider.parsedSearchAttachments(personal, [ref], 'S1', signal)
    expect(selected.entries).toEqual(initial.entries)
    expect(requests.splice(0)).toEqual([ATTACHMENT_KEY, ITEM_KEY])

    revision++
    title = 'After'
    await expect(cached.verify()).rejects.toThrow('library version changed')
    expect(requests.splice(0)).toEqual(['keys'])
    const fresh = await candidate()
    expect(fresh.entries.get(ref)?.item?.title).toBe('After')
    expect(requests.splice(0)).toEqual(['keys', ATTACHMENT_KEY, ITEM_KEY])

    serverId = 'S2'
    await expect(candidate()).rejects.toThrow(/server|instance|database/i)
    expect(requests).toEqual(['keys'])
  } finally {
    await teardownProvider(harness)
  }
})

it.each([true, false])('resolves live membership for a child attachment: %s', async (child) => {
  const harness = await setupProvider()
  try {
    serveJson(
      harness.mock,
      attachmentPath,
      attachment({ data: child ? { parentItem: ITEM_KEY } : { collections: [collection] } }),
      versionHeaders(),
    )
    serveJson(harness.mock, parentPath, parent(), versionHeaders())
    expect(await harness.provider.parsedSearchAttachment(ref, signal)).toMatchObject({
      serverId: 'S1',
      attachmentRef: ref,
      collectionKeys: [collection],
      ...(child ? { item: { ref: `zotero://user/0/item/${ITEM_KEY}?server=S1` } } : {}),
    })
  } finally {
    await teardownProvider(harness)
  }
})

it('resolves batch membership once for each child, excludes missing keys, and rechecks the revision', async () => {
  const harness = await setupProvider()
  const standalone = 'DOCS0001'
  const missing = 'DOCS0002'
  const removed = 'DOCS0003'
  const trashed = 'DOCS0004'
  const belongsTo = (key: string) => `zotero://user/0/attachment/${key}?server=S1`
  let revision = 12
  try {
    harness.mock.route('GET', `${prefix}/items`, (_req, _res, helpers, params) => {
      const keys = params.get('itemKey')?.split(',')
      const rows =
        keys === undefined
          ? []
          : keys.includes(ITEM_KEY)
            ? [parent({ date: '2024', publicationTitle: 'Journal' }, { parsedDate: '2024' })]
            : [
                attachment({ data: { parentItem: ITEM_KEY } }),
                attachment({
                  key: standalone,
                  data: { parentItem: false, collections: ['COLL0002'] },
                }),
                attachment({ key: removed, data: { parentItem: SECOND_ITEM_KEY } }),
                attachment({ key: trashed, data: { deleted: 1 } }),
              ]
      helpers.json(rows, versionHeaders('S1', revision))
    })
    const snapshot = await harness.provider.parsedSearchAttachments(
      personal,
      [ref, ...[standalone, missing, removed, trashed].map(belongsTo)],
      'S1',
      signal,
    )
    expect([...snapshot.entries]).toEqual([
      [
        ref,
        expect.objectContaining({
          collectionKeys: [collection],
          item: expect.objectContaining({ title: 'Evidence', year: 2024, venue: 'Journal' }),
        }),
      ],
      [belongsTo(standalone), expect.objectContaining({ collectionKeys: ['COLL0002'] })],
    ])
    await snapshot.verify()
    ++revision
    await expect(snapshot.verify()).rejects.toThrow('library version changed')
    const empty = await harness.provider.parsedSearchAttachments(personal, [], 'S1', signal)
    expect(empty.entries.size).toBe(0)
    await empty.verify()
  } finally {
    await teardownProvider(harness)
  }
})

it.each([
  { where: 'attachment', data: { parentItem: 'invalid' }, message: 'invalid parent' },
  { where: 'parent', data: { itemType: 'note' }, message: 'invalid parent metadata' },
  { where: 'parent', data: { collections: ['invalid'] }, message: 'invalid collection membership' },
])('rejects malformed $where authority in a batch', async ({ where, data, message }) => {
  const harness = await setupProvider()
  try {
    harness.mock.route('GET', `${prefix}/items`, (_req, _res, helpers, params) => {
      const row =
        params.get('itemKey') === ATTACHMENT_KEY
          ? attachment({ data: { parentItem: ITEM_KEY, ...(where === 'attachment' ? data : {}) } })
          : parent(where === 'parent' ? data : {})
      helpers.json([row], versionHeaders('S1', 12))
    })
    await expect(
      harness.provider.parsedSearchAttachments(personal, [ref], 'S1', signal),
    ).rejects.toThrow(message)
  } finally {
    await teardownProvider(harness)
  }
})
