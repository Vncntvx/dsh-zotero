import { describe, expect, it } from 'vitest'
import { siblingAlignmentNote } from '../../../scripts/harness-state.mjs'

describe('siblingAlignmentNote', () => {
  it('names a sibling package version that differs from the pin', () => {
    expect(siblingAlignmentNote('0.2.3-alpha.4', '0.2.3-alpha.5', 'a', 'b')).toBe(
      'sibling harness is 0.2.3-alpha.5, pin 0.2.3-alpha.4; checks read dsh-v0.2.3-alpha.4',
    )
  })

  it('names a sibling HEAD that is not the pinned tag', () => {
    expect(
      siblingAlignmentNote('0.2.3-alpha.4', '0.2.3-alpha.4', 'headcommit00', 'tagcommit000'),
    ).toBe(
      'sibling HEAD headcommit00 is not dsh-v0.2.3-alpha.4 (tagcommit000); checks read the tag',
    )
  })

  it('stays silent when the sibling version and HEAD agree with the pin', () => {
    expect(siblingAlignmentNote('0.2.3-alpha.4', '0.2.3-alpha.4', 'same', 'same')).toBeUndefined()
    expect(siblingAlignmentNote('0.2.3-alpha.4', undefined, 'a', 'b')).toBeUndefined()
  })
})
