import { afterEach, expect, it } from 'vitest'
import { deleteCollection, prepareDeleteCollection } from '../../../src/local/write-collections.js'
import { ZOTERO_WRITE_CONFLICT } from '../../../src/errors.js'
import { SERVER_ID, writeDeps } from '../../helpers/write-domain-fixtures.js'
import { MockZotero } from '../../helpers/mock-zotero.js'

let mock: MockZotero | undefined

afterEach(async () => {
  await mock?.close()
  mock = undefined
})

it('binds confirmed deletion to the exact descendant snapshot and rejects tree drift', async () => {
  mock = await MockZotero.start()
  mock.route('GET', '/api/', (_req, _res, helpers) =>
    helpers.raw(200, { 'Zotero-Server-ID': SERVER_ID }, JSON.stringify({})),
  )
  mock.route('GET', '/api/users/0/collections', (_req, _res, helpers) =>
    helpers.json(
      [
        {
          key: 'ROOT0001',
          version: 4,
          data: { key: 'ROOT0001', version: 4, name: 'Research' },
        },
        {
          key: 'CHILD001',
          version: 3,
          data: {
            key: 'CHILD001',
            version: 3,
            name: 'Methods',
            parentCollection: 'ROOT0001',
          },
        },
      ],
      {
        'Zotero-Server-ID': SERVER_ID,
        'Last-Modified-Version': '20',
        'Total-Results': '2',
      },
    ),
  )
  const { deps } = writeDeps(mock)
  const collection = 'zotero://user/0/collection/ROOT0001'
  const target = await prepareDeleteCollection(deps, { collection })

  expect(target).toMatchObject({
    ref: `${collection}?server=${SERVER_ID}`,
    version: 4,
    libraryVersion: 20,
    descendants: [{ ref: `zotero://user/0/collection/CHILD001?server=${SERVER_ID}`, version: 3 }],
  })
  await expect(
    deleteCollection(deps, {
      collection,
      approvedTarget: { ...target, descendants: [] },
    }),
  ).rejects.toMatchObject({ code: ZOTERO_WRITE_CONFLICT })
  expect(mock.requests.some((request) => request.method === 'DELETE')).toBe(false)
})
