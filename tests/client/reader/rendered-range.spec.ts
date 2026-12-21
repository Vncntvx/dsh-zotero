// @vitest-environment jsdom
/** Rendered text offsets, canonical ranges, multi-block note ranges and scrolling. */
import { describe, expect, it, vi } from 'vitest'
import {
  canonicalTextRange,
  noteRenderedRanges,
  renderedOffset,
  renderedRange,
  scrollToRenderedRange,
} from '../../../src/client/reader/rendered-range.ts'

function host(...nodes: (string | HTMLElement)[]) {
  const root = document.createElement('div')
  for (const node of nodes) {
    if (typeof node === 'string') root.append(document.createTextNode(node))
    else root.append(node)
  }
  document.body.append(root)
  return root
}

describe('renderedOffset', () => {
  it('returns the text offset for a contained node and rejects foreign nodes', () => {
    const root = host('abc', 'def')
    const text = root.firstChild!
    expect(renderedOffset(root, text, 1)).toBe(1)
    expect(renderedOffset(root, document.createTextNode('x'), 0)).toBeUndefined()
    root.remove()
  })
})

describe('canonicalTextRange', () => {
  it('rejects empty and missing text and projects unique occurrences', () => {
    expect(canonicalTextRange('source', 'pane', { start: 0, end: 0 })).toBeUndefined()
    expect(canonicalTextRange('source', 'pane', { start: 0, end: 2 })).toBeUndefined()
    expect(canonicalTextRange('abcdef', 'xxcdeyy', { start: 2, end: 5 })).toEqual({
      start: 2,
      end: 5,
    })
  })

  it('uses surrounding context to resolve repeated text and gives up when ambiguous', () => {
    const prefix = 'A'.repeat(40)
    const source = `${prefix}needle${'B'.repeat(40)}needle`
    const pane = `${'X'.repeat(10)}${prefix}needle`
    const resolved = canonicalTextRange(source, pane, { start: 50, end: 56 })
    expect(resolved).toEqual({ start: 40, end: 46 })
    expect(canonicalTextRange('needle needle', 'needle', { start: 0, end: 6 })).toBeUndefined()
  })
})

describe('noteRenderedRanges', () => {
  it('returns nothing for an empty quote or a mismatched rendering', () => {
    const body = host('Hello world')
    expect(noteRenderedRanges(body, 'Hello', '')).toEqual([])
    expect(noteRenderedRanges(body, 'Hello', '   ')).toEqual([])
    expect(noteRenderedRanges(body, 'Other', 'Hello')).toEqual([])
    body.remove()
  })

  it('projects exact spans and reports a mismatched span', () => {
    const body = host('Hello ', 'world')
    expect(noteRenderedRanges(body, 'Hello world', 'Hello', { start: 0, end: 5 })).toHaveLength(1)
    expect(noteRenderedRanges(body, 'Hello world', 'Hello', { start: 0, end: 4 })).toEqual([])
    expect(noteRenderedRanges(body, 'Hello world', 'world', { start: 100, end: 105 })).toEqual([])
    body.remove()
  })

  it('returns all repeated occurrences and skips offsets outside the rendering', () => {
    const body = host('a a a')
    const ranges = noteRenderedRanges(body, 'a a a', 'a')
    expect(ranges.length).toBe(3)
    const escaped = host('a<>&"')
    expect(noteRenderedRanges(escaped, 'a<>&"', 'x')).toEqual([])
    expect(noteRenderedRanges(escaped, 'a<>&"', 'a', { start: 0, end: 1 })).toHaveLength(1)
    body.remove()
    escaped.remove()
  })
})

describe('renderedRange', () => {
  it('rejects invalid bounds and builds ranges across multiple text nodes', () => {
    const root = host('abc', document.createElement('span'), 'defgh')
    const span = root.children[0]!
    span.append(document.createTextNode('xyz'))
    expect(renderedRange(root, { start: 0, end: 0 })).toBeUndefined()
    expect(renderedRange(root, { start: -1, end: 2 })).toBeUndefined()
    expect(renderedRange(root, { start: 0.5, end: 2 })).toBeUndefined()
    const range = renderedRange(root, { start: 1, end: 7 })!
    expect(range.toString()).toBe('bcxyzd')
    expect(renderedRange(root, { start: 3, end: 99 })).toBeUndefined()
    root.remove()
  })
})

describe('scrollToRenderedRange', () => {
  it('scrolls a sized viewport and falls back to scrollIntoView otherwise', () => {
    const root = host('content')
    const viewport = document.createElement('div')
    viewport.getBoundingClientRect = vi.fn(() => ({ top: 10 }) as DOMRect)
    Object.defineProperty(viewport, 'clientHeight', { value: 20 })
    let box = { top: 90, width: 10, height: 40 } as DOMRect
    const range = {
      getBoundingClientRect: () => box,
      startContainer: { parentElement: root },
    } as unknown as Range
    scrollToRenderedRange(range, viewport)
    expect(viewport.scrollTop).toBe(90)
    box = { top: 0, width: 0, height: 0 } as DOMRect
    const scroll = vi.fn()
    root.scrollIntoView = scroll
    scrollToRenderedRange(range, viewport)
    expect(scroll).toHaveBeenCalledWith({ block: 'center', inline: 'nearest' })
    scrollToRenderedRange(range, null)
    expect(scroll).toHaveBeenCalledTimes(2)
    root.remove()
  })
})
