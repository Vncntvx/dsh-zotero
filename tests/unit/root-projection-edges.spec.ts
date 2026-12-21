/** Root projection edge branches: browse library ids, attachment ids and empty conditions. */
import { describe, expect, it } from 'vitest'
import { attachmentIdOf } from '../../src/result-receipt.js'
import { browseRowOf } from '../../src/browse-rows.js'
import { describeConditions } from '../../src/normalize-saved-search.js'

describe('root projection edges', () => {
  it('falls back when a browse library id is not numeric and when a name is absent', () => {
    expect(browseRowOf({ library: { type: 'group', id: 'x' } })).toMatchObject({
      kind: 'library',
      name: 'group/',
      libraryId: 'group/',
    })
    expect(browseRowOf({ library: { type: 'user', id: 0 }, name: 'Mine' })).toMatchObject({
      name: 'Mine',
      libraryId: 'user/0',
    })
  })

  it('returns undefined for non-string attachment ids and reports empty saved-search conditions', () => {
    expect(attachmentIdOf({ attachmentId: 1 })).toBeUndefined()
    expect(attachmentIdOf({ attachmentId: 'A1' })).toBe('A1')
    expect(attachmentIdOf(null)).toBeUndefined()
    expect(describeConditions([])).toBe('No conditions')
    expect(describeConditions([{ condition: 'title', operator: 'is', value: 'x' }])).toContain(
      'title is',
    )
  })
})
