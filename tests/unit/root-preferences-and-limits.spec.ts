/** Strict preference validation and positive host byte-limit extraction. */
import { describe, expect, it } from 'vitest'
import { LIBRARY_DEFAULTS, libraryPreferencesOf } from '../../src/library-preferences.js'
import { tooLargeLimitOf } from '../../src/too-large-limit.js'

describe('libraryPreferencesOf errors', () => {
  it('refuses malformed booleans, list order, detail fields and sections', () => {
    expect(() =>
      libraryPreferencesOf({ ...LIBRARY_DEFAULTS, journalMetricsEnabled: 'yes' }),
    ).toThrow('Invalid library preference: journalMetricsEnabled')
    expect(() =>
      libraryPreferencesOf({ ...LIBRARY_DEFAULTS, journalMetricListOrder: 'bad' }),
    ).toThrow('Invalid library preference: journalMetricListOrder')
    expect(() =>
      libraryPreferencesOf({ ...LIBRARY_DEFAULTS, journalMetricDetailFields: 1 }),
    ).toThrow('Invalid library preference: journalMetricDetailFields')
    expect(() =>
      libraryPreferencesOf({ ...LIBRARY_DEFAULTS, easyScholarSecretKeyRef: 'bad-key' }),
    ).toThrow('Invalid library preference: easyScholarSecretKeyRef')
    expect(() =>
      libraryPreferencesOf({ ...LIBRARY_DEFAULTS, detailExpandedSections: ['x'] }),
    ).toThrow('Invalid library preference: detailExpandedSections')
    expect(() => libraryPreferencesOf({ ...LIBRARY_DEFAULTS, scopeChangeBehavior: 'x' })).toThrow(
      'Invalid library preference: scopeChangeBehavior',
    )
  })
})

describe('tooLargeLimitOf', () => {
  it('accepts only a positive safe integer limit in error details', () => {
    expect(tooLargeLimitOf(undefined)).toBeUndefined()
    expect(tooLargeLimitOf(null)).toBeUndefined()
    expect(tooLargeLimitOf({})).toBeUndefined()
    expect(tooLargeLimitOf({ details: null })).toBeUndefined()
    expect(tooLargeLimitOf({ details: {} })).toBeUndefined()
    expect(tooLargeLimitOf({ details: { limit: '10' } })).toBeUndefined()
    expect(tooLargeLimitOf({ details: { limit: 0 } })).toBeUndefined()
    expect(tooLargeLimitOf({ details: { limit: 1.5 } })).toBeUndefined()
    expect(tooLargeLimitOf({ details: { limit: 1024 } })).toBe(1024)
  })
})
