import { afterEach, beforeEach, expect, it } from 'vitest'
import { batchItems } from '../../../src/local/write-batch.js'
import {
  batchHeaders,
  grantAuthorize,
  itemJson,
  SERVER_ID,
  startWriteDomainMock,
  writeDeps,
} from '../../helpers/write-domain-fixtures.js'
import type { MockZotero } from '../../helpers/mock-zotero.js'

let mock: MockZotero

beforeEach(async () => {
  mock = await startWriteDomainMock()
  grantAuthorize(mock)
})

afterEach(async () => {
  await mock.close()
})

it('returns every patched graph ref when readback cannot verify the delete', async () => {
  const root = 'ROOT0001'
  const child = 'CHILD001'
  for (const [key, parent] of [
    [root, undefined],
    [child, root],
  ] as const) {
    mock.route('GET', `/api/users/0/items/${key}`, (_req, _res, h) =>
      h.json(
        itemJson(key, 8, {
          itemType: key === root ? 'attachment' : 'annotation',
          deleted: false,
          ...(parent ? { parentItem: parent } : {}),
        }),
        batchHeaders(8),
      ),
    )
    mock.route('PATCH', `/api/users/0/items/${key}`, (_req, _res, h) =>
      h.raw(204, batchHeaders(9), ''),
    )
  }
  mock.route('GET', `/api/users/0/items/${root}/children`, (_req, _res, h) =>
    h.json([itemJson(child, 8, { itemType: 'annotation', deleted: false, parentItem: root })], {
      ...batchHeaders(8),
      'Total-Results': '1',
    }),
  )
  mock.route('GET', `/api/users/0/items/${child}/children`, (_req, _res, h) =>
    h.json([], { ...batchHeaders(8), 'Total-Results': '0' }),
  )

  const { deps } = writeDeps(mock)
  const result = await batchItems(deps, {
    delete: [
      {
        library: { type: 'user', id: 0 },
        kind: 'item',
        key: root,
        serverId: SERVER_ID,
      },
    ],
  })

  expect(result.kind).toBe('failed')
  expect(result.failed).toMatchObject([
    {
      ref: `zotero://user/0/item/${root}?server=${SERVER_ID}`,
      completedRefs: [
        `zotero://user/0/item/${child}?server=${SERVER_ID}`,
        `zotero://user/0/item/${root}?server=${SERVER_ID}`,
      ],
    },
  ])
})
