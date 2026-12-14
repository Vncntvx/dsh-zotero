/** Agent metadata cleanup, from the read tool through both approvals to the native HTTP receipts. */
import { afterEach, beforeEach, expect, it } from 'vitest'
import { setupHostLane, expectValue, type HostLane } from '../../helpers/lanes/host-lane.js'
import {
  ApprovingQuestions,
  StubApproval,
  approvalAsks,
  resetApprovalStub,
} from '../../helpers/approval-stub.js'
import {
  batchHeaders,
  grantAuthorize,
  itemJson,
  serveMetadataItem,
  SERVER_ID,
  ITEM_KEY,
} from '../../helpers/write-domain-fixtures.js'
import type { ZoteroGetBatchResult, ZoteroBatchItemsResult } from '../../../src/types.js'

let lane: HostLane
const ref = (key: string) => `zotero://user/0/item/${key}?server=${SERVER_ID}`
const plans = () =>
  (lane.ctx.get('userQuestions') as unknown as ApprovingQuestions).asks.map(
    (ask) => ask.questions[0]!.detail!,
  )
const path = '/api/users/0/items'
const edit = { ref: ref(ITEM_KEY), expectedVersion: 10, clear: ['url'] }
beforeEach(async () => {
  resetApprovalStub()
  lane = await setupHostLane(
    { writeEnabled: true },
    {
      compose: async (ctx) => {
        await ctx.plugin(StubApproval)
        await ctx.plugin(ApprovingQuestions)
      },
    },
  )
  lane.mock.route('GET', '/api/', (_req, _res, h) => h.json({}, batchHeaders(1000)))
  lane.mock.route('GET', '/api/itemTypeFields', (_req, _res, h) =>
    h.json(
      ['title', 'url', 'date', 'publicationTitle', 'DOI', 'extra', 'abstractNote'].map((field) => ({
        field,
      })),
      batchHeaders(1000),
    ),
  )
  grantAuthorize(lane.mock)
})
afterEach(async () => {
  await lane.teardown()
})

it('reads the whole manifest before clearing 600 resolver URLs in 12 reviewed native writes', async () => {
  let revision = 1000
  const keys = Array.from({ length: 600 }, (_, i) => `R${String(i).padStart(7, '0')}`)
  const records = new Map(
    keys.map((key, i) => [
      key,
      { version: i + 1, title: `Paper ${i}`, url: `https://go.exlibris.link/${key}` },
    ]),
  )
  const read = (key: string) => {
    const { version, title, url } = records.get(key)!
    return itemJson(key, version, { title, ...(url ? { url } : {}), tags: [], collections: [] })
  }
  lane.mock.route('GET', /^\/api\/users\/0\/items\/R\d{7}$/, (req, _res, h) =>
    h.json(read(req.url!.split('?')[0]!.slice(-8)), batchHeaders(revision)),
  )
  lane.mock.route('GET', path, (_req, _res, h, params) =>
    h.json(params.get('itemKey')!.split(',').reverse().map(read), batchHeaders(revision)),
  )
  lane.mock.route('POST', path, (_req, _res, h) => {
    const body: { key: string; version: number; url: string }[] = JSON.parse(
      lane.mock.requests.at(-1)!.body,
    )
    const successful = Object.fromEntries(
      body.map(({ key, url }, i) => {
        Object.assign(records.get(key)!, { url, version: ++revision })
        return [i, read(key)]
      }),
    )
    h.json(
      {
        successful,
        success: Object.fromEntries(body.map(({ key }, i) => [i, key])),
        failed: {},
        unchanged: {},
      },
      batchHeaders(revision),
    )
  })
  const manifest: (typeof edit)[] = []
  for (let start = 0; start < keys.length; start += 10) {
    const refs = keys.slice(start, start + 10).map(ref)
    const readResult = expectValue(
      await lane.runTool('zotero_get_batch', { refs }),
      'zotero_get_batch',
    )
    const { items, counts } = readResult.value as unknown as ZoteroGetBatchResult
    expect(counts.succeeded).toBe(10)
    for (const [index, row] of items.entries()) {
      if (row.status !== 'ok') throw new Error(row.message)
      expect(row.item).toMatchObject({
        ref: refs[index],
        version: start + index + 1,
        url: `https://go.exlibris.link/${keys[start + index]}`,
      })
      manifest.push({ ...edit, ref: row.item.ref, expectedVersion: row.item.version! })
    }
  }
  expect(manifest).toHaveLength(600)
  for (let start = 0; start < manifest.length; start += 50) {
    const update = manifest.slice(start, start + 50)
    const result = expectValue(
      await lane.runTool('zotero_batch_items', { update }),
      'zotero_batch_items',
    )
    const receipt = result.value as unknown as ZoteroBatchItemsResult
    expect(receipt).toMatchObject({ kind: 'applied', total: 50, failed: [], unverified: [] })
    expect(receipt.updated).toHaveLength(50)
    for (const [i, row] of receipt.updated.entries()) {
      expect(row).toMatchObject({
        index: i,
        ref: update[i]!.ref,
        changed: ['url'],
        cleared: ['url'],
        unchanged: false,
        version: 1001 + start + i,
      })
    }
    const plan = plans().at(-1)!
    expect(plan).toContain('Clear url: 50')
    expect(plan).toContain('not atomic')
    for (const key of keys.slice(start, start + 50))
      expect(plan).toContain(`Clear url: https://go.exlibris.link/${key} -> [clear]`)
  }
  expect(approvalAsks).toHaveLength(12)
  expect(plans()).toHaveLength(12)
  const writes = lane.mock.requests.filter((r) => r.method === 'POST' && r.pathname === path)
  expect(writes).toHaveLength(12)
  expect(writes.map((r) => r.headers['if-unmodified-since-version'])).toEqual(
    writes.map((_, i) => String(1000 + i * 50)),
  )
  expect(writes.flatMap((r) => JSON.parse(r.body))).toEqual(
    keys.map((key, i) => ({ key, version: i + 1, url: '' })),
  )
  expect(lane.mock.requests.filter((r) => r.method === 'PATCH')).toHaveLength(0)
  expect([...records.values()].every((r) => r.url === '')).toBe(true)
}, 30000)

it('reviews the old values without URL secrets, warns about Extra, and verifies all six clears', async () => {
  serveMetadataItem(
    lane.mock,
    {
      title: 'Old',
      date: '2024',
      DOI: '10.1/a',
      url: 'https://user:password@host.test/entry?token=secret#data',
      publicationTitle: 'Venue',
      abstractNote: 'Long abstract',
      extra: 'Citation Key: paper2024\nPMID: 1234',
      citationKey: 'native',
    },
    11,
  )
  const clear = ['abstractNote', 'date', 'doi', 'extra', 'publicationTitle', 'url']
  const result = expectValue(
    await lane.runTool('zotero_update_item', { ...edit, set: { title: 'New' }, clear }),
    'zotero_update_item',
  )
  expect(result.value).toMatchObject({
    kind: 'applied',
    changed: [...clear, 'title'].sort(),
    cleared: clear,
    version: 11,
  })
  const plan = plans()[0]!
  expect(plan).toContain('Set title: Old -> New')
  expect(plan).toContain('Clear doi: 10.1/a -> [clear]')
  expect(plan).toContain('Removes all Extra content')
  expect(plan).toContain('paper2024')
  expect(plan).toContain('https://host.test/entry')
  expect(plan).not.toMatch(/password|secret|#data/)
  expect(JSON.parse(lane.mock.requests.find((r) => r.method === 'PATCH')!.body)).toEqual({
    version: 10,
    title: 'New',
    date: '',
    DOI: '',
    url: '',
    publicationTitle: '',
    abstractNote: '',
    extra: '',
  })
})

it.each(['version', 'contents', 'missing'])(
  'blocks all writes when one row changes after approval: %s',
  async (reason) => {
    let reads = 0
    lane.mock.route('GET', path, (_req, _res, h) => {
      const second = ++reads === 2
      const rows = [itemJson(ITEM_KEY, 10, { title: 'First', url: 'first' })]
      if (!second || reason !== 'missing')
        rows.push(
          itemJson('SECOND01', second && reason === 'version' ? 11 : 10, {
            title: 'Second',
            url: second ? 'modified' : 'original',
          }),
        )
      h.json(rows, batchHeaders(1000))
    })
    const result = await lane.runTool('zotero_batch_items', {
      update: [edit, { ...edit, ref: ref('SECOND01') }],
    })
    expect(result.isError).toBe(true)
    expect(JSON.stringify(result.content)).toContain('SECOND01')
    expect(plans()).toHaveLength(1)
    expect(lane.mock.requests.every((r) => r.method === 'GET')).toBe(true)
  },
)

it('reviews unchanged items without requesting credentials or sending writes', async () => {
  lane.mock.route('GET', path, (_req, _res, h) =>
    h.json([itemJson(ITEM_KEY, 10, { title: 'Old' })], batchHeaders(1000)),
  )
  const result = expectValue(
    await lane.runTool('zotero_batch_items', { update: [edit] }),
    'zotero_batch_items',
  )
  expect(result.value).toMatchObject({
    kind: 'applied',
    updated: [{ index: 0, version: 10, unchanged: true, changed: [], cleared: [] }],
  })
  expect(plans()[0]).toContain('0 write requests')
  expect(lane.mock.requests.every((r) => r.method === 'GET')).toBe(true)
})

it('rejects ambiguous or unbounded inputs before approval and I/O', async () => {
  for (const fields of [
    { clear: [] },
    { clear: ['title'] },
    { clear: ['doi', 'doi'] },
    { clear: ['DOI'] },
    { clear: ['annotationComment'] },
    { set: { url: '' } },
    { set: { url: null } },
    { set: { url: '  ' } },
    { set: { url: 'x' }, clear: ['url'] },
    { set: {} },
    { expectedVersion: -1, clear: ['url'] },
    { clear: ['url'], tagChanges: { add: ['bad'] } },
  ]) {
    const result = await lane.runTool('zotero_update_item', {
      ref: edit.ref,
      expectedVersion: 10,
      ...fields,
    })
    expect(result.isError, JSON.stringify(fields)).toBe(true)
  }
  for (const args of [
    { update: [{ ref: edit.ref, clear: ['url'] }] },
    { update: [edit], create: [{ itemType: 'book', title: 'test' }] },
    { update: [edit], delete: [ref('SECOND01')] },
    { update: [edit, edit] },
    {
      update: Array.from({ length: 51 }, (_, i) => ({
        ...edit,
        ref: ref(String(i).padStart(8, '0')),
      })),
    },
  ]) {
    expect((await lane.runTool('zotero_batch_items', args)).isError).toBe(true)
  }
  expect(plans()).toHaveLength(0)
  expect(approvalAsks).toHaveLength(0)
  expect(lane.mock.requests).toHaveLength(0)
})
