import { expect, it } from 'vitest'
import type { SearchProjectionInput } from '../../src/presentation-meta.js'
import { projectGetMeta, projectSearchMeta } from '../../src/presentation-meta.js'

function searchResult(title: string): SearchProjectionInput {
  return {
    scope: { kind: 'library', library: { type: 'user', id: 0 } },
    items: [
      {
        ref: 'zotero://user/0/item/ABCDEFGH',
        title,
        creatorSummary: 'Researcher',
        year: 2026,
        itemType: 'journalArticle',
      },
    ],
    total: 1,
    offset: 0,
    returned: 1,
  }
}

it.each([
  ['a'.repeat(118) + '😀tail', 'a'.repeat(118) + '😀'],
  ['a'.repeat(119) + '😀tail', 'a'.repeat(119)],
  ['a'.repeat(120) + '😀tail', 'a'.repeat(120)],
])('truncates titles on complete UTF-16 boundaries', (title, expected) => {
  const result = projectSearchMeta(searchResult(title))
  expect(result.items[0]!.title).toBe(expected)
  expect(result.items[0]!.title).not.toContain('\uFFFD')
})

it('detaches the abstract preview at a complete UTF-16 boundary', () => {
  const prefix = 'a'.repeat(1199)
  const detail = projectGetMeta({
    ref: 'zotero://user/0/item/ABCDEFGH',
    itemType: 'journalArticle',
    title: 'Study',
    creators: [],
    abstract: `${prefix}😀tail`,
    abstractTruncated: false,
    tags: [],
    collections: [],
    children: { total: 0 },
  })
  expect(detail.researchAbstract).toEqual({ text: prefix, truncated: true })
})
