/**
 * Display remote figures as explicit links instead of `<img>` elements.
 *
 * This is the last remote-image gate before the host renderer sees Markdown.
 * It parses with the host's pinned math grammar, not a local approximation:
 * `$...$`/`$$...$$` only becomes a math node when KaTeX parses it, exactly as
 * the host decides. An invalid formula therefore leaves its image syntax to
 * GFM, where this walk rewrites it. Any new Markdown rendering surface must
 * pass through this function, or the host must grow `remoteImages: 'block'`.
 */
import { fromMarkdown } from 'mdast-util-from-markdown'
import { gfmFromMarkdown } from 'mdast-util-gfm'
import { gfm } from 'micromark-extension-gfm'
import type { Nodes } from 'mdast'
import {
  math as hostMath,
  mathFromMarkdown as hostMathFromMarkdown,
} from '../sources/vendor/host-math.js'
import { webUrlOf } from './actions/web-url.ts'

export function remoteImageLinks(markdown: string, imagePlaceholder?: string): string {
  if (!markdown.includes('![')) return markdown
  const root = fromMarkdown(markdown, {
    extensions: [gfm({ singleTilde: false }), hostMath(markdown)],
    mdastExtensions: [gfmFromMarkdown(), hostMathFromMarkdown()],
  })
  const definitions = new Map<string, string>()
  const images: Extract<Nodes, { type: 'image' | 'imageReference' }>[] = []
  const pending: Nodes[] = [root]
  for (let node = pending.pop(); node; node = pending.pop()) {
    if ('children' in node) {
      for (let index = node.children.length - 1; index >= 0; index--)
        pending.push(node.children[index]!)
    } else if (node.type === 'definition') {
      const label = node.identifier.toUpperCase()
      if (!definitions.has(label)) definitions.set(label, node.url)
    } else if (node.type === 'image' || node.type === 'imageReference') images.push(node)
  }
  const parts: string[] = []
  let cursor = 0
  for (const node of images) {
    const destination =
      node.type === 'image' ? node.url : definitions.get(node.identifier.toUpperCase())
    if (imagePlaceholder === undefined && (!destination || !/^https?:/i.test(destination))) continue
    // fromMarkdown always attaches source offsets; the tree is never transformed.
    const start = node.position!.start.offset!
    const end = node.position!.end.offset!
    const label = (node.alt || imagePlaceholder || destination || '').replace(
      imagePlaceholder === undefined ? /[\\\[\]]/g : /[!-\/:-@\[-`{-~]/g,
      '\\$&',
    )
    const url = imagePlaceholder === undefined ? webUrlOf(destination!) : undefined
    parts.push(
      markdown.slice(cursor, start),
      url === undefined ? label : `[${label}](<${url.replaceAll('>', '%3E')}>)`,
    )
    cursor = end
  }
  if (parts.length === 0) return markdown
  parts.push(markdown.slice(cursor))
  return parts.join('')
}
