import { createElement, Fragment, type ReactNode } from 'react'
import { neutralizeInlineStyle, snapshotInlineStyle } from './document-css.ts'

const XHTML = 'http://www.w3.org/1999/xhtml'
const VOID_CONTENT_TAGS: ReadonlySet<string> = new Set(['br', 'col', 'hr', 'wbr'])

/** Tags preserved in the reader snapshot; other elements contribute only their children. */
export const DOCUMENT_CONTENT_TAGS: ReadonlySet<string> = new Set([
  'a',
  'abbr',
  'address',
  'article',
  'aside',
  'b',
  'blockquote',
  'br',
  'caption',
  'center',
  'cite',
  'code',
  'col',
  'colgroup',
  'dd',
  'del',
  'details',
  'dfn',
  'div',
  'dl',
  'dt',
  'em',
  'figcaption',
  'figure',
  'footer',
  'h1',
  'h2',
  'h3',
  'h4',
  'h5',
  'h6',
  'header',
  'hr',
  'i',
  'ins',
  'kbd',
  'li',
  'main',
  'mark',
  'nav',
  'ol',
  'p',
  'pre',
  'q',
  's',
  'samp',
  'section',
  'small',
  'span',
  'strong',
  'sub',
  'summary',
  'sup',
  'table',
  'tbody',
  'td',
  'tfoot',
  'th',
  'thead',
  'time',
  'tr',
  'u',
  'ul',
  'var',
  'wbr',
])

/** Elements removed with their contents: active, embedded, or form controls. */
const SKIP_TAGS: ReadonlySet<string> = new Set([
  'area',
  'audio',
  'base',
  'button',
  'canvas',
  'embed',
  'form',
  'frame',
  'frameset',
  'iframe',
  'input',
  'keygen',
  'link',
  'map',
  'math',
  'meta',
  'noscript',
  'object',
  'optgroup',
  'option',
  'script',
  'select',
  'source',
  'style',
  'svg',
  'template',
  'textarea',
  'title',
  'track',
  'video',
])

/** Attributes preserved when rebuilding the snapshot. */
const DOCUMENT_ATTRIBUTES: ReadonlySet<string> = new Set([
  'align',
  'class',
  'dir',
  'height',
  'lang',
  'role',
  'start',
  'style',
  'title',
  'valign',
  'width',
])

/** Maximum nodes rebuilt per document before the snapshot is marked truncated. */
const DOCUMENT_NODE_BUDGET = 20_000
/** Maximum element nesting rebuilt before the snapshot is marked truncated. */
const DOCUMENT_DEPTH_BUDGET = 32

function tableSpan(node: HTMLElement, name: 'colspan' | 'rowspan') {
  const span = Number(node.getAttribute(name))
  return Number.isInteger(span) && span >= 1 && span <= 100 ? span : undefined
}

function documentAttribute(name: string) {
  return DOCUMENT_ATTRIBUTES.has(name) || name.startsWith('aria-') || name.startsWith('data-')
}

export async function buildAttachmentHtml(html: string, imageLabel: string, signal: AbortSignal) {
  signal.throwIfAborted()
  const template = document.createElement('template')
  template.innerHTML = html
  const stylesheets = Array.from(
    template.content.querySelectorAll('style'),
    (style) => style.textContent ?? '',
  )
  const content = document.createDocumentFragment()
  const parents: Array<{ source: Node | null; target: Node }> = [
    { source: template.content.firstChild, target: content },
  ]
  let processed = 0
  let batchStarted = performance.now()
  while (parents.length !== 0) {
    const level = parents.at(-1)!
    const node = level.source
    if (!node) {
      parents.pop()
      continue
    }
    if (++processed % 256 === 0 && performance.now() - batchStarted >= 8) {
      await new Promise<void>((resume) => setTimeout(resume, 0))
      signal.throwIfAborted()
      batchStarted = performance.now()
    }
    level.source = node.nextSibling
    // Release the processed prefix of the inert tree as the replacement grows.
    node.parentNode!.removeChild(node)
    if (node.nodeType === Node.TEXT_NODE) {
      level.target.appendChild(document.createTextNode(node.textContent ?? ''))
      continue
    }
    if (node.nodeType !== Node.ELEMENT_NODE) continue
    const source = node as HTMLElement
    const tag = source.localName
    if (source.namespaceURI !== XHTML || SKIP_TAGS.has(tag)) continue
    if (tag === 'img') {
      const description = document.createElement('span')
      const alt = source.getAttribute('alt')?.trim()
      description.textContent = alt ? `${alt} · ${imageLabel}` : imageLabel
      level.target.appendChild(description)
      continue
    }
    let target = level.target
    if (DOCUMENT_CONTENT_TAGS.has(tag)) {
      const element = document.createElement(tag)
      for (const { name, value } of source.attributes) {
        if ((name !== 'id' && !documentAttribute(name)) || name.startsWith('data-zotero-document'))
          continue
        element.setAttribute(name, name === 'style' ? neutralizeInlineStyle(value) : value)
      }
      if (tag === 'td' || tag === 'th') {
        for (const name of ['colspan', 'rowspan'] as const) {
          const value = tableSpan(source, name)
          if (value !== undefined) element.setAttribute(name, String(value))
        }
      }
      target.appendChild(element)
      target = element
    }
    if (!VOID_CONTENT_TAGS.has(tag) && node.firstChild)
      parents.push({ source: node.firstChild, target })
  }
  signal.throwIfAborted()
  return { content, stylesheets }
}

/** Preserve inert attributes and sanitize inline styles before applying them. */
function documentAttributes(node: HTMLElement, key: string | number) {
  const attrs: Record<string, string | number | React.CSSProperties | undefined> = { key }
  for (const { name, value } of Array.from(node.attributes)) {
    if (!documentAttribute(name)) continue
    if (name === 'style') {
      const style = snapshotInlineStyle(value)
      if (Object.keys(style).length) attrs.style = style
    } else if (name === 'class') attrs.className = value
    else attrs[name] = value
  }
  if (node.localName === 'td' || node.localName === 'th') {
    attrs.colSpan = tableSpan(node, 'colspan')
    attrs.rowSpan = tableSpan(node, 'rowspan')
  }
  return attrs
}

/** Rebuilds a note as inert React nodes without active URLs or embedded controls. */
export function inertDocumentHtml(
  html: string,
  imageLabel: string,
  renderImage?: (key: string, alt: string | undefined) => ReactNode,
) {
  const template = document.createElement('template')
  template.innerHTML = html
  let remaining = DOCUMENT_NODE_BUDGET
  let truncated = false
  function children(parent: Node, depth: number): ReactNode[] {
    const rendered: ReactNode[] = []
    for (const node of parent.childNodes) {
      if (depth > DOCUMENT_DEPTH_BUDGET || --remaining < 0) {
        truncated = true
        break
      }
      if (node instanceof Text) {
        rendered.push(node.data)
        continue
      }
      if (node.nodeType !== Node.ELEMENT_NODE) continue
      const element = node as HTMLElement
      const tag = element.localName
      if (element.namespaceURI !== XHTML || SKIP_TAGS.has(tag)) continue
      const key = rendered.length
      if (tag === 'img') {
        const alt = element.getAttribute('alt')?.trim()
        const attachment = element.getAttribute('data-attachment-key')
        rendered.push(
          <Fragment key={key}>
            {(attachment && renderImage?.(attachment, alt)) || (
              <span>{alt ? `${alt} · ${imageLabel}` : imageLabel}</span>
            )}
          </Fragment>,
        )
        continue
      }
      const attrs = documentAttributes(element, key)
      if (VOID_CONTENT_TAGS.has(tag)) rendered.push(createElement(tag, attrs))
      else
        rendered.push(
          createElement(
            DOCUMENT_CONTENT_TAGS.has(tag) ? tag : Fragment,
            attrs,
            children(node, depth + 1),
          ),
        )
    }
    return rendered
  }
  return { nodes: children(template.content, 0), truncated }
}
