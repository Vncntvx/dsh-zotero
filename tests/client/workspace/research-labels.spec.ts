/** Research label projections: identity statuses, stage paths and time formatting. */
import { describe, expect, it } from 'vitest'
import {
  identityLabel,
  researchDate,
  stageLabel,
} from '../../../src/client/components/workspace/research-labels.ts'

describe('research labels', () => {
  it('maps known identity statuses and falls back for unknown ones', () => {
    expect(identityLabel('matched')).toBe('researchIdentityMatched')
    expect(identityLabel('title-only')).toBe('researchIdentityTitle')
    expect(identityLabel('user-designated')).toBe('researchIdentityDesignated')
    expect(identityLabel('something-else')).toBe('researchUnknownIdentity')
  })

  it('resolves stage suffixes and formats valid dates only', () => {
    expect(stageLabel('write/draft')).toBe('researchStageWrite')
    expect(stageLabel('unknown')).toBeUndefined()
    expect(researchDate(undefined, 'en', 0)).toBeUndefined()
    expect(researchDate(0, 'en', 0)).toBeUndefined()
    expect(researchDate(Number.NaN, 'en', 0)).toBeUndefined()
    const now = Date.UTC(2026, 0, 10, 12, 0)
    expect(researchDate(now - 30 * 60_000, 'en', now)).toMatchObject({ iso: expect.any(String) })
    expect(researchDate(now - 5 * 3600_000, 'en', now)).toMatchObject({ iso: expect.any(String) })
    expect(researchDate(now - 3 * 86400_000, 'en', now)).toMatchObject({ iso: expect.any(String) })
  })
})
