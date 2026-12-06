import { expect, it } from 'vitest'
import { ZoteroError } from '../../../src/errors.js'
import { trashTargetOf } from '../../../src/local/trash-item.js'

it('binds each descendant Zotero type and version to the Trash target', () => {
  const target = trashTargetOf(
    'zotero://user/0/item/ROOT0001',
    [
      { key: 'ATTACH01', version: 3, itemType: 'attachment', deleted: false },
      { key: 'ANNO0001', version: 4, itemType: 'annotation', deleted: false },
      { key: 'ROOT0001', version: 5, itemType: 'book', deleted: false },
    ],
    'server-1',
  )

  expect(target).toEqual({
    ref: 'zotero://user/0/item/ROOT0001?server=server-1',
    serverId: 'server-1',
    version: 5,
    descendants: [
      { ref: 'zotero://user/0/attachment/ATTACH01?server=server-1', version: 3 },
      { ref: 'zotero://user/0/annotation/ANNO0001?server=server-1', version: 4 },
    ],
  })
})

it('rejects an empty Trash graph before constructing a target', () => {
  expect(() => trashTargetOf('zotero://user/0/item/ROOT0001', [], 'server-1')).toThrow(ZoteroError)
})
