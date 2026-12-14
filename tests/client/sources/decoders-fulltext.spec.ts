// @vitest-environment jsdom
/**
 * Fulltext retrieve facts require a boolean `spillAvailable`. A missing or
 * non-boolean value makes the fact invalid.
 */
import { describe, expect, it } from 'vitest'
import { retrieveMetaOf } from '../../../src/sources/decoders.ts'

describe('retrieveMetaOf fulltext', () => {
  const fact = {
    sourceKind: 'attachment',
    sourceLabel: 'zotero://user/0/attachment/WXYZ6789',
    textFormat: 'markdown',
    totalChars: 20,
    inputTruncated: false,
    start: 0,
    end: 10,
    isTruncated: true,
  }

  it('preserves an explicit spill availability fact', () => {
    expect(
      retrieveMetaOf({ mode: 'fulltext', fulltextRead: { ...fact, spillAvailable: true } }),
    ).toMatchObject({ kind: 'fulltext', fulltextRead: { spillAvailable: true } })
    expect(
      retrieveMetaOf({ mode: 'fulltext', fulltextRead: { ...fact, spillAvailable: false } }),
    ).toMatchObject({ kind: 'fulltext', fulltextRead: { spillAvailable: false } })
  })

  it('marks a fulltext fact without a boolean spill availability as malformed', () => {
    expect(retrieveMetaOf({ mode: 'fulltext', fulltextRead: fact })).toEqual({ kind: 'malformed' })
    expect(
      retrieveMetaOf({ mode: 'fulltext', fulltextRead: { ...fact, spillAvailable: 'yes' } }),
    ).toEqual({ kind: 'malformed' })
  })
})
