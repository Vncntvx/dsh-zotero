// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest'
import { loadReaderMathFonts } from '../../../src/client/reader/load-chunks.ts'
import { excerptRegion } from '../../../src/client/reader/excerpt-region.ts'

vi.mock('../../../src/client/reader/load-chunks.ts', () => ({ loadReaderMathFonts: vi.fn() }))

afterEach(() => {
  vi.mocked(loadReaderMathFonts).mockReset()
  document.body.replaceChildren()
  vi.restoreAllMocks()
})

const BLOCK = new DOMRect(20, 40, 300, 210)

function selection(root: HTMLElement, bounds: DOMRect) {
  document.body.append(root)
  vi.spyOn(root.querySelector('table')!, 'getBoundingClientRect').mockReturnValue(BLOCK)
  const range = document.createRange()
  range.selectNodeContents(root.querySelector('td')!)
  Object.defineProperty(range, 'getBoundingClientRect', { value: () => bounds })
  return range
}

it('crops the displayed layout and copies only formatted document content into the image', async () => {
  const root = document.createElement('div')
  root.innerHTML = `<table><tr><td colspan="2"><strong style="font-size: 18px">Finding</strong>
    <a href="https://example.org/private">citation</a><img alt="Figure" src="about:blank">
    <script>skip this</script><button>skip control</button></td></tr></table>`
  const range = selection(root, new DOMRect(50, 105, 75, 25))
  const region = excerptRegion(root, range)
  expect(region).toMatchObject({ width: 83, height: 33 })
  const xml = decodeURIComponent((await region!.imageSource())!.split(',')[1]!)
  expect(loadReaderMathFonts).not.toHaveBeenCalled()
  expect(xml).toContain('left: -26px; top: -61px;')
  expect(xml).toContain('colspan="2"')
  expect(xml).toContain('font-size: 18px')
  expect(xml).toContain('>Finding</strong>')
  expect(xml).toContain('>citation</a>Figure')
  expect(xml).not.toMatch(/href=|src=|about:blank|example.org|script|button|skip /)
})

it('falls back to the text excerpt when the selected region has no layout', () => {
  const root = document.createElement('div')
  root.innerHTML = '<table><tr><td>Finding</td></tr></table>'
  expect(excerptRegion(root, selection(root, new DOMRect()))).toBeUndefined()
})

it('keeps one paragraph of a long artifact, including its rendered formula layout', async () => {
  const root = document.createElement('div')
  root.innerHTML = `<p>${'padding text '.repeat(12_000)}</p>
    <p><strong>Finding</strong>
    <span class="katex"><span class="katex-mathml"><math><annotation>x^2</annotation></math></span>
    <span class="katex-html" style="white-space: nowrap"><span style="position: relative; top: -0.5em">x2</span></span></span>
    formula</p>`
  document.body.append(root)
  const block = root.querySelectorAll('p')[1]!
  vi.spyOn(block, 'getBoundingClientRect').mockReturnValue(BLOCK)
  const range = document.createRange()
  range.selectNodeContents(block)
  Object.defineProperty(range, 'getBoundingClientRect', {
    value: () => new DOMRect(50, 105, 75, 25),
  })
  const region = excerptRegion(root, range)
  expect(region).toMatchObject({ width: 83, height: 33 })
  expect(loadReaderMathFonts).not.toHaveBeenCalled()
  expect(await region!.imageSource()).toBeUndefined()
  vi.mocked(loadReaderMathFonts).mockResolvedValue({
    MATH_FONT_CSS: '@font-face{font-family:KaTeX}',
  })
  const xml = decodeURIComponent((await region!.imageSource())!.split(',')[1]!)
  expect(xml).toContain('<style>@font-face{font-family:KaTeX}</style>')
  expect(xml).toContain('Finding')
  expect(xml).toContain('x2')
  expect(xml).toContain('top: -8px')
  expect(xml).not.toContain('padding text')
  expect(xml).not.toContain('x^2')
})

it('positions both selected blocks without copying adjacent content', async () => {
  const root = document.createElement('div')
  root.innerHTML = '<p>omitted</p><p>alpha</p><p>beta</p>'
  document.body.append(root)
  const [, alpha, beta] = root.querySelectorAll('p')
  vi.spyOn(alpha!, 'getBoundingClientRect').mockReturnValue(new DOMRect(20, 40, 300, 30))
  vi.spyOn(beta!, 'getBoundingClientRect').mockReturnValue(new DOMRect(20, 90, 300, 30))
  const range = document.createRange()
  range.setStart(alpha!.firstChild!, 1)
  range.setEnd(beta!.firstChild!, 3)
  vi.spyOn(range, 'getBoundingClientRect').mockReturnValue(new DOMRect(20, 42, 75, 70))
  const region = excerptRegion(root, range)
  expect(region).toMatchObject({ width: 83, height: 78 })
  const xml = decodeURIComponent((await region!.imageSource())!.split(',')[1]!)
  expect(xml).toContain('>alpha</p>')
  expect(xml).toContain('top: 52px;')
  expect(xml).toContain('>beta</p>')
  expect(xml).not.toContain('omitted')
})
