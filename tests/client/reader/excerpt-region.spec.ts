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

it('returns undefined for foreign, layout-less and oversized selections', () => {
  const root = document.createElement('div')
  root.innerHTML = '<p>alpha</p>'
  document.body.append(root)
  const foreign = document.createRange()
  foreign.selectNodeContents(document.body)
  expect(excerptRegion(root, foreign)).toBeUndefined()
  const fake = { commonAncestorContainer: root.firstChild! } as unknown as Range
  expect(excerptRegion(root, fake)).toBeUndefined()
  const p = root.querySelector('p')!
  vi.spyOn(p, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 3000, 20))
  const wide = document.createRange()
  wide.selectNodeContents(p)
  Object.defineProperty(wide, 'getBoundingClientRect', {
    value: () => new DOMRect(0, 0, 3000, 20),
  })
  expect(excerptRegion(root, wide)).toBeUndefined()
})

it('rejects regions over the node, depth or text budgets', () => {
  const root = document.createElement('div')
  root.innerHTML =
    '<p><span><span><span><span><span><span><span><span><span><span><span><span><span><span><span><span><span><span><span><span><span><span><span><span><span><span><span><span><span><span><span><span><span>deep</span></span></span></span></span></span></span></span></span></span></span></span></span></span></span></span></span></span></span></span></span></span></span></span></span></span></span></span></span></span></span></span></span></p>'
  document.body.append(root)
  const select = (block: Element) => {
    vi.spyOn(block, 'getBoundingClientRect').mockReturnValue(BLOCK)
    const range = document.createRange()
    range.selectNodeContents(block)
    Object.defineProperty(range, 'getBoundingClientRect', {
      value: () => new DOMRect(50, 105, 75, 25),
    })
    return range
  }
  const deep = root.querySelector('p')!
  expect(excerptRegion(root, select(deep))).toBeUndefined()
  const many = document.createElement('p')
  many.append(...Array.from({ length: 4_050 }, () => document.createElement('span')))
  root.replaceChildren(many)
  expect(excerptRegion(root, select(many))).toBeUndefined()
  const huge = document.createElement('p')
  huge.textContent = 'x'.repeat(1_000_002)
  root.replaceChildren(huge)
  expect(excerptRegion(root, select(huge))).toBeUndefined()
  // The 4,050-node arm walks jsdom's per-node getComputedStyle under coverage,
  // which takes seconds on a loaded CI worker; the default 5s budget is tight.
}, 30_000)

it('copies math svg shapes, filters attributes and skips unsafe descendants', async () => {
  const root = document.createElement('div')
  root.innerHTML = `<p><span class="katex"><svg width="10" height="10" viewBox="0 0 10 10" data-x="1">
    <path d="M0 0L10 10" stroke-width="2"></path><line x1="1" y1="1" x2="2" y2="2"></line><rect></rect>
    </svg></span><span class="katex-mathml">hidden</span><svg><rect></rect></svg>
    <img><span colspan="bad" rowspan="2" start="7">cell</span></p>`
  document.body.append(root)
  const p = root.querySelector('p')!
  vi.spyOn(p, 'getBoundingClientRect').mockReturnValue(BLOCK)
  const range = document.createRange()
  range.selectNodeContents(p)
  Object.defineProperty(range, 'getBoundingClientRect', {
    value: () => new DOMRect(50, 105, 75, 25),
  })
  vi.mocked(loadReaderMathFonts).mockResolvedValue({ MATH_FONT_CSS: '/* font */' })
  const region = excerptRegion(root, range)!
  const xml = decodeURIComponent((await region.imageSource())!.split(',')[1]!)
  expect(xml).toContain('<path')
  expect(xml).toContain('<line')
  expect(xml).not.toContain('<rect')
  expect(xml).not.toContain('>hidden<')
  expect(xml).not.toContain('data-x')
  expect(xml).not.toContain('colspan')
  expect(xml).toContain('rowspan="2"')
})

it('derives the background from the nearest ancestor or shadow host and defaults to white', async () => {
  const parent = document.createElement('div')
  parent.style.backgroundColor = 'rgb(1, 2, 3)'
  const root = document.createElement('p')
  root.textContent = 'alpha'
  parent.append(root)
  document.body.append(parent)
  vi.spyOn(root, 'getBoundingClientRect').mockReturnValue(BLOCK)
  const range = document.createRange()
  range.selectNodeContents(root)
  Object.defineProperty(range, 'getBoundingClientRect', {
    value: () => new DOMRect(50, 105, 75, 25),
  })
  expect(excerptRegion(root, range)!.background).toBe('rgb(1, 2, 3)')

  const host = document.createElement('div')
  host.style.backgroundColor = 'rgb(4, 5, 6)'
  const shadow = host.attachShadow({ mode: 'open' })
  const shadowRoot = document.createElement('p')
  shadowRoot.textContent = 'beta'
  shadow.append(shadowRoot)
  document.body.append(host)
  vi.spyOn(shadowRoot, 'getBoundingClientRect').mockReturnValue(BLOCK)
  const shadowRange = document.createRange()
  shadowRange.selectNodeContents(shadowRoot)
  Object.defineProperty(shadowRange, 'getBoundingClientRect', {
    value: () => new DOMRect(50, 105, 75, 25),
  })
  expect(excerptRegion(shadowRoot, shadowRange)!.background).toBe('rgb(4, 5, 6)')

  const plain = document.createElement('p')
  plain.textContent = 'gamma'
  document.body.append(plain)
  vi.spyOn(plain, 'getBoundingClientRect').mockReturnValue(BLOCK)
  const plainRange = document.createRange()
  plainRange.selectNodeContents(plain)
  Object.defineProperty(plainRange, 'getBoundingClientRect', {
    value: () => new DOMRect(50, 105, 75, 25),
  })
  expect(excerptRegion(plain, plainRange)!.background).toBe('#fff')
})
