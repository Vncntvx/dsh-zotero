import { DOCUMENT_CONTENT_TAGS } from './inert-document-html.tsx'
import { loadReaderMathFonts } from './load-chunks.ts'

const XHTML = 'http://www.w3.org/1999/xhtml'
const SVG = 'http://www.w3.org/2000/svg'
const MAX_CONTENT = 1_000_000
const MAX_NODES = 4_000
const MAX_SIDE = 2_048
const LAYOUT_STYLE = [
  'background-color',
  'border',
  'border-bottom',
  'border-collapse',
  'border-spacing',
  'box-sizing',
  'display',
  'height',
  'left',
  'margin',
  'overflow',
  'padding',
  'position',
  'text-decoration',
  'top',
  'transform',
  'vertical-align',
  'width',
] as const
const INHERITED_STYLE = [
  'color',
  'direction',
  'font-family',
  'font-feature-settings',
  'font-size',
  'font-style',
  'font-variant',
  'font-weight',
  'letter-spacing',
  'line-height',
  'list-style-type',
  'overflow-wrap',
  'tab-size',
  'text-align',
  'text-indent',
  'white-space',
  'word-break',
] as const
const BLOCKS = 'p,li,table,h1,h2,h3,h4,h5,h6,blockquote,pre,dl,.katex-display'
const MATH_SVG_ATTRIBUTES = [
  'width',
  'height',
  'viewBox',
  'preserveAspectRatio',
  'd',
  'x1',
  'x2',
  'y1',
  'y2',
  'stroke-width',
] as const

function elementOf(node: Node) {
  return node instanceof Element ? node : node.parentElement
}

/** Capture only selected blocks while preserving their line wrapping. */
function blocksOf(root: HTMLElement, range: Range) {
  const start = elementOf(range.startContainer)?.closest(BLOCKS)
  const end = elementOf(range.endContainer)?.closest(BLOCKS)
  if (start instanceof HTMLElement && start === end && root.contains(start)) return [start]
  const scope = elementOf(range.commonAncestorContainer) ?? root
  const table = scope.closest('table')
  if (table && root.contains(table)) return [table]
  const children = [...scope.childNodes].filter((node) => range.intersectsNode(node))
  if (children.some((node) => node.nodeType === Node.TEXT_NODE && node.textContent?.trim()))
    return scope instanceof HTMLElement ? [scope] : []
  const blocks = children.filter((node): node is HTMLElement => node instanceof HTMLElement)
  return blocks.length ? blocks : scope instanceof HTMLElement ? [scope] : []
}

export function excerptRegion(root: HTMLElement, range: Range) {
  if (
    typeof range.getBoundingClientRect !== 'function' ||
    !root.contains(range.commonAncestorContainer)
  )
    return undefined
  const selection = range.getBoundingClientRect()
  if (!selection.width || !selection.height) return undefined
  const left = Math.floor(selection.left) - 4
  const top = Math.floor(selection.top) - 4
  const width = Math.ceil(selection.right) + 4 - left
  const height = Math.ceil(selection.bottom) + 4 - top
  if (width > MAX_SIDE || height > MAX_SIDE) return undefined

  const owner = root.ownerDocument
  let remaining = MAX_NODES
  let textBudget = MAX_CONTENT
  let hasMath = false
  const copy = (
    node: Node,
    depth: number,
    parent?: CSSStyleDeclaration,
    math = false,
  ): Node | undefined => {
    if (depth > 32) remaining = 0
    if (--remaining < 0 || textBudget < 0) return
    if (node instanceof Text) {
      textBudget -= node.length
      return textBudget >= 0 ? owner.createTextNode(node.data) : undefined
    }
    if (!(node instanceof Element) || node.classList.contains('katex-mathml')) return
    math ||= node.classList.contains('katex') || node.classList.contains('katex-display')
    hasMath ||= math
    const tag = node.localName
    if (tag === 'img') return owner.createTextNode(node.getAttribute('alt') ?? '')
    const svg = math && node.namespaceURI === SVG && ['svg', 'path', 'line'].includes(tag)
    if (!svg && !(node.namespaceURI === XHTML && DOCUMENT_CONTENT_TAGS.has(tag))) return
    const element = owner.createElementNS(svg ? SVG : XHTML, tag) as HTMLElement | SVGElement
    const computed = getComputedStyle(node)
    for (const property of LAYOUT_STYLE) {
      const value = computed.getPropertyValue(property)
      if (value) element.style.setProperty(property, value)
    }
    for (const property of INHERITED_STYLE) {
      const value = computed.getPropertyValue(property)
      if (value && value !== parent?.getPropertyValue(property))
        element.style.setProperty(property, value)
    }
    if (svg) {
      for (const attribute of MATH_SVG_ATTRIBUTES) {
        const value = node.getAttribute(attribute)
        if (value && /^[\w.%+ ,\n-]+$/u.test(value)) element.setAttribute(attribute, value)
      }
      if (tag === 'path') element.style.fill = 'currentColor'
      if (tag === 'line') element.style.stroke = 'currentColor'
    }
    for (const attribute of ['colspan', 'rowspan', 'start']) {
      const value = node.getAttribute(attribute)
      if (value && /^\d{1,4}$/u.test(value)) element.setAttribute(attribute, value)
    }
    for (const child of node.childNodes) {
      if (remaining < 0 || textBudget < 0) break
      const next = copy(child, depth + 1, computed, math)
      if (next) element.append(next)
    }
    return element
  }
  const crop = owner.createElementNS(XHTML, 'div')
  for (const block of blocksOf(root, range)) {
    const bounds = block.getBoundingClientRect()
    if (bounds.width > MAX_SIDE) return undefined
    const content = copy(block, 0) as HTMLElement | undefined
    if (!content || remaining < 0 || textBudget < 0) return undefined
    const layer = owner.createElementNS(XHTML, 'div')
    layer.style.position = 'absolute'
    layer.style.left = `${bounds.left - left}px`
    layer.style.top = `${bounds.top - top}px`
    layer.style.width = `${bounds.width}px`
    content.style.margin = '0'
    layer.append(content)
    crop.append(layer)
  }
  if (!crop.childNodes.length) return undefined
  const markup = new XMLSerializer().serializeToString(crop)
  if (markup.length > MAX_CONTENT) return undefined
  let background = getComputedStyle(root).backgroundColor
  for (let ancestor: Element | null = root; ancestor && background === 'rgba(0, 0, 0, 0)';) {
    const containingRoot = ancestor.getRootNode()
    ancestor =
      ancestor.parentElement ?? (containingRoot instanceof ShadowRoot ? containingRoot.host : null)
    if (ancestor) background = getComputedStyle(ancestor).backgroundColor
  }
  return {
    async imageSource() {
      const css = hasMath ? (await loadReaderMathFonts())?.MATH_FONT_CSS : undefined
      if (hasMath && !css) return undefined
      const fonts = css ? `<style>${css}</style>` : ''
      const svg = `<svg xmlns="${SVG}" width="${width}" height="${height}">${fonts}<foreignObject width="100%" height="100%">${markup}</foreignObject></svg>`
      return `data:image/svg+xml,${encodeURIComponent(svg)}`
    },
    width,
    height,
    background: background === 'rgba(0, 0, 0, 0)' ? '#fff' : background,
    foreground: getComputedStyle(root).color,
  }
}
