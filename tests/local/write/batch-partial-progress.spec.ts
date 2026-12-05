/**
 * Cancellation after an update landed must report that committed ref, because
 * the next turn cannot safely retry it.
 * @module tests/local/write/batch-partial-progress
 */
import { afterEach, beforeEach, expect, it } from 'vitest'
import { batchItems } from '../../../src/local/write-batch.js'
import {
  batchHeaders,
  grantAuthorize,
  ITEM_KEY,
  ITEM_REF,
  itemJson,
  SERVER_ID,
  SOURCE_REF,
  serveItemRead,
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

it('reports the updated ref when cancellation lands during the delete phase', async () => {
  grantAuthorize(mock)
  serveItemRead(mock, { data: { tags: [], collections: [] }, version: 10 })
  mock.route('POST', '/api/users/0/items', (_req, _res, helpers) => {
    const entries = JSON.parse(mock.requests.at(-1)?.body ?? '[]') as Record<string, unknown>[]
    helpers.json(
      {
        successful: {
          '0': itemJson(ITEM_KEY, 11, {
            ...entries[0],
            key: ITEM_KEY,
            version: 11,
            itemType: 'journalArticle',
          }),
        },
        success: { '0': ITEM_KEY },
        unchanged: {},
        failed: {},
      },
      batchHeaders(11),
    )
  })
  const controller = new AbortController()
  mock.route('GET', `/api/users/0/items/${SOURCE_REF.key}`, (_req, res, helpers) => {
    controller.abort()
    helpers.raw(
      200,
      { 'Zotero-Server-ID': SERVER_ID, 'Last-Modified-Version': '11' },
      JSON.stringify(itemJson(SOURCE_REF.key, 11, { tags: [], collections: [] })),
    )
  })

  const { deps } = writeDeps(mock)
  const error = await batchItems(
    deps,
    {
      update: [{ ref: ITEM_REF, addTags: ['new-tag'] }],
      delete: [SOURCE_REF],
    },
    controller.signal,
  ).catch((cause: unknown) => cause)

  const updatedRef = `zotero://user/0/item/${ITEM_KEY}?server=${SERVER_ID}`
  expect(error).toMatchObject({ code: 'TOOL_ABORTED', completedRefs: [updatedRef] })
  expect((error as Error).message).toContain('Partial progress before this failure')
  expect((error as Error).message).toContain(updatedRef)
})
