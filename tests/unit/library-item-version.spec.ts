import { expect, it } from 'vitest'
import { itemViewOf } from '../../src/library-views.js'

it('forwards a Local API object version into the Literature panel detail', () => {
  const view = itemViewOf({
    ref: 'zotero://user/0/item/ITEMKEY1',
    itemType: 'journalArticle',
    title: 'Versioned item',
    creators: [],
    abstractTruncated: false,
    tags: [],
    collections: [],
    children: { total: 0 },
    version: 12,
  })

  expect(view.version).toBe(12)
})
