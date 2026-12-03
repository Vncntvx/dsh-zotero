// @vitest-environment jsdom
import { afterEach, expect, it } from 'vitest'
import {
  matchTextOffsets,
  textMatchWindow,
} from '../../../src/client/reader/text-document-bytes.ts'
import { indexTextNodes, textMatchRange } from '../../../src/client/reader/text-search.ts'
import { canonicalTextRange } from '../../../src/client/reader/rendered-range.ts'

function matches(root: HTMLElement, query: string) {
  const index = indexTextNodes(root)
  const found = matchTextOffsets(index.text, query)
  return Array.from(textMatchWindow(found, 0, found.count), (offset) =>
    textMatchRange(index, offset, query.trim().length)?.toString(),
  )
}

afterEach(() => {
  document.body.replaceChildren()
})

it('maps a repeated source selection using its surrounding text and rejects an ambiguous anchor', () => {
  const source = 'First method: repeated result.\nSecond method: repeated result.'
  const second = 'Second method: repeated result.'
  const result = second.indexOf('repeated')
  expect(canonicalTextRange(source, second, { start: result, end: result + 8 })).toEqual({
    start: source.lastIndexOf('repeated'),
    end: source.lastIndexOf('repeated') + 8,
  })
  expect(canonicalTextRange(source, 'repeated', { start: 0, end: 8 })).toBeUndefined()
})

it('matches case-insensitively across inline elements and returns DOM ranges', () => {
  const root = document.createElement('article')
  root.innerHTML =
    '<p>Same <strong>sentence</strong> appears.</p><p>same sentence appears again.</p>'
  expect(matches(root, 'SAME SENTENCE')).toEqual(['Same sentence', 'same sentence'])
})

it('does not join separate blocks and treats query punctuation literally', () => {
  const root = document.createElement('article')
  root.innerHTML = '<p>cross</p><p>boundary</p><p>A+B is literal.</p>'

  expect(matches(root, 'crossboundary')).toHaveLength(0)
  expect(matches(root, 'a+b')).toEqual(['A+B'])
})

it('keeps the last match addressable beyond the former 1000-result limit', () => {
  const root = document.createElement('article')
  root.textContent = 'x'.repeat(1002)

  const index = indexTextNodes(root)
  const offsets = matchTextOffsets(index.text, 'x')
  expect(offsets.count).toBe(1002)
  const [last] = textMatchWindow(offsets, 1001, 1)
  expect(textMatchRange(index, last!, 1)?.startOffset).toBe(1001)
})

it('keeps every match in a dense 32 MiB attachment within a bitset and block index', () => {
  const characters = 32 * 1024 * 1024
  const result = matchTextOffsets('a'.repeat(characters), 'a')
  expect(result.count).toBe(characters)
  expect(result.offsets.byteLength + (result.blocks?.byteLength ?? 0)).toBeLessThan(4.1 * 1024 ** 2)
  expect([...textMatchWindow(result, 8_189, 6)]).toEqual([8_189, 8_190, 8_191, 8_192, 8_193, 8_194])
  expect([...textMatchWindow(result, characters - 1, 256)]).toEqual([characters - 1])
}, 15_000)

it('jumps across empty blocks and retains sparse match offsets', () => {
  const prefix = 'a'.repeat(9_000)
  const gap = 'b'.repeat(30_000)
  const dense = matchTextOffsets(`${prefix}${gap}aa`, 'a')
  expect([...textMatchWindow(dense, 8_999, 256)]).toEqual([8_999, 39_000, 39_001])
  const sparse = matchTextOffsets(`${prefix}${gap}x`, 'x')
  expect(sparse.blocks).toBeUndefined()
  expect([...textMatchWindow(sparse, 0, 256)]).toEqual([39_000])
})

it('ignores empty queries, hidden controls, and missing text nodes', () => {
  const root = document.createElement('article')
  root.innerHTML =
    '<p>Visible <button>hidden button</button><span hidden>hidden span</span> text<br>line</p><p aria-hidden="true">secret</p>'
  expect(matches(root, '   ')).toHaveLength(0)
  expect(matches(root, 'hidden')).toHaveLength(0)
  expect(matches(root, 'secret')).toHaveLength(0)
  expect(matches(root, 'Visible textline')).toHaveLength(0)
})
