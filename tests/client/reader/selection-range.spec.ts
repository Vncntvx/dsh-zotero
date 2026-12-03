// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest'
import { documentSelectionRange } from '../../../src/client/reader/selection-range.ts'

afterEach(() => vi.restoreAllMocks())

function fixture() {
  const host = document.createElement('div')
  const shadow = host.attachShadow({ mode: 'open' })
  const body = document.createElement('article')
  body.textContent = 'Snapshot paragraph'
  shadow.append(body)
  const range = document.createRange()
  range.setStart(body.firstChild!, 0)
  range.setEnd(body.firstChild!, 8)
  return { body, host, range, shadow }
}

it('reads a local shadow selection when the browser exposes it', () => {
  const { body, range, shadow } = fixture()
  Object.defineProperty(shadow, 'getSelection', {
    value: () => ({ rangeCount: 1, getRangeAt: () => range }),
  })
  expect(documentSelectionRange(body, shadow)?.toString()).toBe('Snapshot')
})

it('reconstructs a composed range from its original shadow endpoints', () => {
  const { body, range, shadow } = fixture()
  const getComposedRanges = vi.fn(() => [range])
  vi.spyOn(document, 'getSelection').mockReturnValue({ getComposedRanges } as unknown as Selection)
  expect(documentSelectionRange(body, shadow)?.toString()).toBe('Snapshot')
  expect(getComposedRanges).toHaveBeenCalledWith({ shadowRoots: [shadow] })
})

it('rejects a selection retargeted to the shadow host and a collapsed selection', () => {
  const { body, host, range, shadow } = fixture()
  const external = document.createRange()
  external.selectNodeContents(host)
  vi.spyOn(document, 'getSelection').mockReturnValue({
    rangeCount: 1,
    getRangeAt: () => external,
  } as unknown as Selection)
  expect(documentSelectionRange(body, shadow)).toBeUndefined()
  range.collapse()
  vi.mocked(document.getSelection).mockReturnValue({
    rangeCount: 1,
    getRangeAt: () => range,
  } as unknown as Selection)
  expect(documentSelectionRange(body, shadow)).toBeUndefined()
})
