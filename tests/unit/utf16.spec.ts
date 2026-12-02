import { expect, it } from 'vitest'
import { clipUtf16Prefix } from '../../src/utf16.ts'

it('drops a trailing high surrogate and leaves other prefixes intact', () => {
  const text = 'ax😀'
  expect(clipUtf16Prefix(text, 3)).toBe('ax')
  expect(clipUtf16Prefix(text, 4)).toBe('ax😀')
  expect(clipUtf16Prefix(text, 2)).toBe('ax')
  expect(clipUtf16Prefix(text, 0)).toBe('')
  expect(clipUtf16Prefix(text, 99)).toBe(text)
})

it('keeps a complete pair at the limit and drops an isolated high surrogate', () => {
  expect(clipUtf16Prefix('😀', 2)).toBe('😀')
  expect(clipUtf16Prefix('a\uD800b', 2)).toBe('a')
  expect(clipUtf16Prefix('a\uD800b', 3)).toBe('a\uD800b')
  // A lone low surrogate is not half of a pair at this cut, so keep it.
  expect(clipUtf16Prefix('a\uDC00b', 2)).toBe('a\uDC00')
})

it('clamps non-positive and non-finite limits to an empty prefix', () => {
  expect(clipUtf16Prefix('text', -1)).toBe('')
  expect(clipUtf16Prefix('text', Number.NaN)).toBe('')
})
