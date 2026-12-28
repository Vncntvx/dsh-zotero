/** The pin-face check accepts an unbounded engines range and rejects an upper bound. */
import { describe, expect, it } from 'vitest'
import { collectPinFaceProblems } from '../../../scripts/harness-state.mjs'

describe('collectPinFaceProblems engines range', () => {
  const unbounded = () => ({
    engines: { dsh: '>=0.1.7-rc.1' },
    peerDependencies: { '@deepseek-ai/dsh-tools': '>=0.1.7-rc.1' },
  })

  it('accepts an unbounded engines range', () => {
    expect(collectPinFaceProblems(unbounded(), '0.1.7-rc.1')).toEqual([])
  })

  it('rejects an upper-bounded engines range', () => {
    const bounded = {
      ...unbounded(),
      engines: { dsh: '>=0.1.7-rc.1 <0.2.0-0' },
    }
    expect(collectPinFaceProblems(bounded, '0.1.7-rc.1').join('\n')).toMatch(
      /engines\.dsh is ">=0\.1\.7-rc\.1 <0\.2\.0-0", expected ">=0\.1\.7-rc\.1"/,
    )
  })
})
