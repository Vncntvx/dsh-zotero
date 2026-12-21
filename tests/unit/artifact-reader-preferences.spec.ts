/** Deployment limit validation for parsed-document preparation. */
import { describe, expect, it } from 'vitest'
import {
  ARTIFACT_READER_DEFAULTS,
  artifactReaderPreferencesOf,
} from '../../src/artifact-reader-preferences.js'

describe('artifactReaderPreferencesOf', () => {
  it('defaults when omitted and accepts positive safe integers', () => {
    expect(artifactReaderPreferencesOf(undefined)).toBe(ARTIFACT_READER_DEFAULTS)
    expect(artifactReaderPreferencesOf({ maxOpen: 2, concurrency: 1 })).toEqual({
      ...ARTIFACT_READER_DEFAULTS,
      maxOpen: 2,
      concurrency: 1,
    })
  })

  it('rejects non-objects, arrays, unknown keys and invalid numbers', () => {
    for (const value of [null, 'x', 1, []]) {
      expect(() => artifactReaderPreferencesOf(value)).toThrow('Invalid artifact reader limits')
    }
    expect(() => artifactReaderPreferencesOf({ unknown: 1 })).toThrow(
      'Unknown artifact reader limit: unknown',
    )
    for (const bad of [0, -1, 1.5, Number.NaN, '2']) {
      expect(() => artifactReaderPreferencesOf({ maxOpen: bad })).toThrow(
        'Invalid artifact reader limit: maxOpen',
      )
    }
  })
})
