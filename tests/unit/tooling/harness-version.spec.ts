/** Compatibility upper bound and prerelease matching of the tested harness line. */
import { describe, expect, it } from 'vitest'
import { satisfies } from 'semver'
import { harnessUpperBoundOf } from '../../../scripts/shared/harness-version.mjs'

const rangeOf = (pin: string): string => `>=${pin} <${harnessUpperBoundOf(pin)}`
const matches = (version: string, range: string): boolean =>
  satisfies(version, range, { includePrerelease: true })

describe('harness compatibility bound', () => {
  it('excludes the next minor with the -0 prerelease sentinel', () => {
    expect(harnessUpperBoundOf('0.3.0-rc.1')).toBe('0.4.0-0')
    expect(harnessUpperBoundOf('9.9.9')).toBe('9.10.0-0')
    expect(harnessUpperBoundOf('not-a-version')).toBeUndefined()
  })

  it('admits the pinned line and rejects every prerelease of the next minor', () => {
    const range = rangeOf('0.3.0-rc.1')
    expect(range).toBe('>=0.3.0-rc.1 <0.4.0-0')
    for (const version of ['0.3.0-rc.1', '0.3.0-rc.2', '0.3.0', '0.3.9'])
      expect(matches(version, range)).toBe(true)
    for (const version of ['0.3.0-alpha.1', '0.4.0-0', '0.4.0-rc.1', '0.4.0', '0.5.0-alpha.1'])
      expect(matches(version, range)).toBe(false)
  })

  it('locks why the bound needs -0 under includePrerelease', () => {
    expect(matches('0.4.0-rc.1', '>=0.3.0-rc.1 <0.4.0')).toBe(true)
    expect(matches('0.4.0-rc.1', '>=0.3.0-rc.1 <0.4.0-0')).toBe(false)
  })
})
