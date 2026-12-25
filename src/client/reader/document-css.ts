import { generate, ident, parse, walk, type WalkOptions } from 'css-tree'

const GROUP_RULES: ReadonlySet<string> = new Set([
  'layer',
  'media',
  'supports',
  'container',
  'font-face',
])
const IMAGE_FUNCTIONS: ReadonlySet<string> = new Set([
  'image',
  'image-set',
  '-webkit-image-set',
  'src',
])
const MAX_INLINE_STYLE_BYTES = 16 * 1024
// Saved pages inline fonts and icons as `data:` URIs with varied mime types
// (`font/woff2`, `application/x-font-woff2`, `image/svg+xml;base64`, …);
// a data URI never reaches the network.
const LOCAL_RESOURCE = /^(?:#|data:)/iu

function withoutExternalResources(css: string, context: 'stylesheet' | 'declarationList') {
  const tree = parse(css, { context, parseCustomProperty: true })
  walk(tree, {
    enter(node, item, list) {
      if (node.type === 'Atrule' && !GROUP_RULES.has(ident.decode(node.name).toLowerCase())) {
        if (item && list) list.remove(item)
        return this.skip
      }
      if (node.type === 'Declaration') {
        let unsafe = node.value.type === 'Raw'
        walk(node.value, {
          enter(value) {
            if (value.type === 'Url' && !LOCAL_RESOURCE.test(value.value))
              value.value = 'about:invalid'
            if (
              value.type === 'Function' &&
              IMAGE_FUNCTIONS.has(ident.decode(value.name).toLowerCase())
            )
              unsafe = true
            if (value.type === 'Raw') unsafe = true
          },
        } satisfies WalkOptions)
        if (unsafe && item && list) list.remove(item)
        return this.skip
      }
      if (node.type === 'Raw' && item && list) list.remove(item)
    },
  } satisfies WalkOptions)
  return tree
}

function boundedCss<T>(css: string, byteLimit: number, empty: T, transform: () => T): T {
  if (css.length > byteLimit || new TextEncoder().encode(css).byteLength > byteLimit) return empty
  try {
    return transform()
  } catch {
    // Deeply nested input can exceed css-tree's limits at any stage.
    return empty
  }
}

export function snapshotInlineStyle(css: string): React.CSSProperties {
  return boundedCss(css, MAX_INLINE_STYLE_BYTES, {}, () => inlineStyleProperties(css))
}

function inlineStyleProperties(css: string): React.CSSProperties {
  const tree = withoutExternalResources(css, 'declarationList')
  if (tree.type !== 'DeclarationList') return {}
  const style: Record<string, string> = {}
  tree.children.forEach((declaration) => {
    if (declaration.type !== 'Declaration') return
    const name = declaration.property
    const property = name.startsWith('--')
      ? name
      : name.toLowerCase().replace(/-([a-z])/gu, (_, letter: string) => letter.toUpperCase())
    style[property] = generate(declaration.value)
  })
  return style
}

export function neutralizeInlineStyle(css: string) {
  return boundedCss(css, MAX_INLINE_STYLE_BYTES, '', () =>
    generate(withoutExternalResources(css, 'declarationList')),
  )
}

/**
 * Rewrites snapshot-level selectors to the page inside the shadow root.
 * Each `<style>` block is rewritten on its own, so a block css-tree cannot
 * parse drops only its own rules.
 */
export function snapshotDocumentCss(css: string | readonly string[]) {
  const rewritten: string[] = []
  for (const block of typeof css === 'string' ? [css] : css) {
    if (!block.trim()) continue
    try {
      rewritten.push(rewriteSnapshotSelectors(block))
    } catch {
      // Deeply nested input can exceed css-tree's limits at any stage.
    }
  }
  return rewritten.filter(Boolean).join('\n')
}

function rewriteSnapshotSelectors(css: string) {
  const tree = withoutExternalResources(css, 'stylesheet')
  const page = parse('[data-zotero-document]', { context: 'selector' })
  const body = parse('[data-zotero-document-body]', { context: 'selector' })
  if (page.type !== 'Selector' || body.type !== 'Selector') return ''
  const rootSelector = page.children.first
  const bodySelector = body.children.first
  if (!rootSelector || !bodySelector) return ''
  walk(tree, {
    enter(node, item, list) {
      if (node.type === 'Rule' && node.prelude.type === 'SelectorList') {
        let targetsHost = false
        walk(node.prelude, (selector) => {
          if (
            selector.type === 'PseudoClassSelector' &&
            ['host', 'host-context'].includes(ident.decode(selector.name).toLowerCase())
          )
            targetsHost = true
        })
        if (targetsHost && item && list) {
          list.remove(item)
          return this.skip
        }
      }
      if (!item || !list || this.selector === null) return
      if (
        (node.type === 'TypeSelector' && ident.decode(node.name).toLowerCase() === 'html') ||
        (node.type === 'PseudoClassSelector' && ident.decode(node.name).toLowerCase() === 'root')
      ) {
        item.data = rootSelector
      } else if (node.type === 'TypeSelector' && ident.decode(node.name).toLowerCase() === 'body') {
        item.data = bodySelector
      }
    },
  } satisfies WalkOptions)
  return generate(tree).replace(/<\//gu, '<\\/')
}
