import { describe, expect, it } from 'vitest'
import {
  ZOTERO_NOT_FOUND,
  ZOTERO_UNEXPECTED,
  ZoteroError,
  errnoCodeOf,
  errorCauseOf,
  errorDetailOf,
  errorMessageOf,
  isNotFoundError,
  isUnreachableCause,
  writeLibraryUnsupportedMessage,
  writeNoteTooLongMessage,
} from '../../src/errors.js'

function withCause(cause: unknown): Error {
  return new Error('outer', { cause })
}

describe('errorMessageOf', () => {
  it('reads Error messages', () => {
    expect(errorMessageOf(new Error('boom'))).toBe('boom')
  })

  it('stringifies non-Error values and reads message-bearing objects', () => {
    expect(errorMessageOf('plain string')).toBe('plain string')
    expect(errorMessageOf(42)).toBe('42')
    expect(errorMessageOf({ message: 'object boom' })).toBe('object boom')
    expect(() =>
      errorMessageOf(
        new Proxy(
          {},
          {
            get: () => {
              throw new Error('trap')
            },
            getPrototypeOf: () => {
              throw new Error('trap')
            },
          },
        ),
      ),
    ).not.toThrow()
  })
})

describe('errorCauseOf', () => {
  it('reads the cause of an Error', () => {
    const cause = new Error('inner')
    expect(errorCauseOf(withCause(cause))).toBe(cause)
  })

  it('returns the error itself when cause is absent, and undefined for non-Errors', () => {
    const err = new Error('no cause')
    expect(errorCauseOf(err)).toBe(err)
    expect(errorCauseOf('not an error')).toBeUndefined()
  })
})

describe('errnoCodeOf', () => {
  it('reads a string code from the cause chain', () => {
    expect(errnoCodeOf(withCause({ code: 'ECONNREFUSED' }))).toBe('ECONNREFUSED')
  })

  it('walks nested cause chains to a deep code', () => {
    const deep = Object.assign(new Error('system'), { code: 'ECONNREFUSED' })
    const wrapped = new Error('wrap', { cause: deep })
    expect(errnoCodeOf(new TypeError('fetch failed', { cause: wrapped }))).toBe('ECONNREFUSED')
  })

  it('reads codes out of AggregateError members', () => {
    const coded = Object.assign(new Error('socket'), { code: 'ETIMEDOUT' })
    expect(errnoCodeOf(new AggregateError([new Error('plain'), coded], 'happy eyeballs'))).toBe(
      'ETIMEDOUT',
    )
  })

  it('returns undefined for causes without a usable code', () => {
    expect(errnoCodeOf(withCause({ code: 7 }))).toBeUndefined()
    expect(errnoCodeOf(withCause({}))).toBeUndefined()
    expect(errnoCodeOf(withCause(null))).toBeUndefined()
    expect(errnoCodeOf(withCause('refused'))).toBeUndefined()
    expect(errnoCodeOf(new Error('no cause'))).toBeUndefined()
    expect(errnoCodeOf(new AggregateError([new Error('plain')], 'empty'))).toBeUndefined()
  })

  it('skips a domain code on the error itself and reads the errno from its cause', () => {
    const wrapped = new ZoteroError('timeout', 'ZOTERO_TIMEOUT', {
      cause: { code: 'ETIMEDOUT' },
    })
    expect(errnoCodeOf(wrapped)).toBe('ETIMEDOUT')
    expect(isUnreachableCause(wrapped)).toBe(true)
  })
})

describe('errorDetailOf', () => {
  it('appends a distinct errno code from the cause chain', () => {
    expect(
      errorDetailOf(new TypeError('fetch failed', { cause: { code: 'UND_ERR_INVALID_ARG' } })),
    ).toBe('fetch failed (UND_ERR_INVALID_ARG)')
  })

  it('leaves the message alone when it already carries the code', () => {
    const error = Object.assign(new Error('fetch failed (ECONNRESET)'), {
      cause: { code: 'ECONNRESET' },
    })
    expect(errorDetailOf(error)).toBe('fetch failed (ECONNRESET)')
  })

  it('leaves a codeless error and a non-Error value unchanged', () => {
    expect(errorDetailOf(new Error('boom'))).toBe('boom')
    expect(errorDetailOf('plain')).toBe('plain')
  })

  it('skips a domain code and appends the underlying errno from the cause', () => {
    const wrapped = new ZoteroError('timeout', 'ZOTERO_TIMEOUT', {
      cause: { code: 'ETIMEDOUT' },
    })
    expect(errorDetailOf(wrapped)).toBe('timeout (ETIMEDOUT)')
  })
})

describe('isUnreachableCause', () => {
  it('recognizes unreachable network codes', () => {
    expect(isUnreachableCause(withCause({ code: 'ECONNREFUSED' }))).toBe(true)
    expect(isUnreachableCause(withCause({ code: 'ETIMEDOUT' }))).toBe(true)
  })

  it('rejects unrelated codes and codeless causes', () => {
    expect(isUnreachableCause(withCause({ code: 'UND_ERR_SOCKET' }))).toBe(false)
    expect(isUnreachableCause(withCause({}))).toBe(false)
    expect(isUnreachableCause(new Error('plain'))).toBe(false)
  })
})

describe('isNotFoundError', () => {
  it('recognizes only translated 404 domain errors', () => {
    expect(isNotFoundError(new ZoteroError('missing', ZOTERO_NOT_FOUND))).toBe(true)
    expect(isNotFoundError(new ZoteroError('other', ZOTERO_UNEXPECTED))).toBe(false)
    expect(isNotFoundError(new Error('missing'))).toBe(false)
  })
})

describe('writeNoteTooLongMessage', () => {
  it('names the bound the note exceeded and how to get under it', () => {
    expect(writeNoteTooLongMessage(1200)).toBe(
      'The note markdown exceeds the 1200-character bound; shorten it or split the note.',
    )
  })
})

it('names the unsupported write library in the refusal message', () => {
  expect(writeLibraryUnsupportedMessage({ type: 'group', id: 7 })).toContain('zotero://group/7')
})
