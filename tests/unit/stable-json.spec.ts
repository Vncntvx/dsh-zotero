/**
 * `stableJson` is the shared content-hash serializer for research records.
 * @module tests/unit/stable-json
 */

import { describe, expect, it } from 'vitest'
import { stableJson } from '../../src/stable-json.js'

describe('stableJson', () => {
  it('orders object keys recursively and keeps array order', () => {
    expect(stableJson({ b: 1, a: [{ d: 2, c: 3 }] })).toBe('{"a":[{"c":3,"d":2}],"b":1}')
    expect(stableJson([2, 1])).not.toBe(stableJson([1, 2]))
  })

  it('normalizes a root undefined to the JSON null literal', () => {
    expect(stableJson(undefined)).toBe('null')
    expect(stableJson({ present: undefined, kept: 1 })).toBe('{"kept":1}')
    expect(stableJson([undefined])).toBe('[null]')
  })

  it('keeps native JSON semantics for numbers and rejects BigInt', () => {
    expect(stableJson({ nan: Number.NaN, infinity: Number.POSITIVE_INFINITY })).toBe(
      '{"infinity":null,"nan":null}',
    )
    expect(() => stableJson({ big: 1n })).toThrow(TypeError)
  })
})
