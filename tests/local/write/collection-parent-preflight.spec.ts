import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { createCollection } from '../../../src/local/write-collections.js'
import { ZOTERO_WRITE_CONFLICT } from '../../../src/errors.js'
import {
  grantAuthorize,
  SERVER_ID,
  startWriteDomainMock,
  writeDeps,
} from '../../helpers/write-domain-fixtures.js'
import { MockZotero } from '../../helpers/mock-zotero.js'

let mock: MockZotero

beforeEach(async () => {
  mock = await startWriteDomainMock()
})

afterEach(async () => {
  await mock.close()
})

describe('createCollection parent preflight', () => {
  it('refuses a collection whose approved parent key changed before execution', async () => {
    grantAuthorize(mock)
    const { deps } = writeDeps(mock)
    await expect(
      createCollection(deps, {
        name: 'Field notes',
        parent: '方法论',
        approvedServerId: SERVER_ID,
        approvedParentKey: 'OTHERC01',
      }),
    ).rejects.toMatchObject({ code: ZOTERO_WRITE_CONFLICT })
    expect(mock.requests.filter((request) => request.method === 'POST')).toHaveLength(0)
  })
})
