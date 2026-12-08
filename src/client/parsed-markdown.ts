/**
 * MinerU writes inline HTML into its Markdown — affiliation superscripts,
 * emphasis, and occasionally whole tables — while the host renderer
 * deliberately parses no HTML: raw tags would show as literal text. This
 * projection rewrites the inline subset a paper actually uses into the
 * Markdown/TeX the renderer understands, and drops the tags it cannot express,
 * keeping their text. Code fences pass through untouched.
 * @module dsh-zotero/client/parsed-markdown
 */
import { fromMarkdown } from 'mdast-util-from-markdown'
import { gfmFromMarkdown } from 'mdast-util-gfm'
import { gfm } from 'micromark-extension-gfm'
import type { Nodes } from 'mdast'
import { remoteImageLinks } from './remote-image-links.ts'

/** Escape the characters that would end a KaTeX `\text{}` group early. */
function texText(value: string): string {
  return value.replace(/[\\{}$%&#_]/gu, (character) => `\\${character}`)
}

/** The paired tags worth keeping as formatting; the rest lose only their tags. */
const REWRITES: readonly (readonly [RegExp, (match: string, inner: string) => string])[] = [
  [
    /<sup\b[^>]*>([^<]*)<\/sup\s*>/giu,
    (_match: string, inner: string) => `$^{\\text{${texText(inner)}}}$`,
  ],
  [
    /<sub\b[^>]*>([^<]*)<\/sub\s*>/giu,
    (_match: string, inner: string) => `$_{\\text{${texText(inner)}}}$`,
  ],
  [
    /<(?:b|strong)\b[^>]*>([^<]*)<\/(?:b|strong)\s*>/giu,
    (_match: string, inner: string) => `**${inner}**`,
  ],
  [/<(?:i|em)\b[^>]*>([^<]*)<\/(?:i|em)\s*>/giu, (_match: string, inner: string) => `*${inner}*`],
]

/** One block of prose, without code fences or their contents. */
function rewriteProse(source: string): string {
  const protectedSpans: string[] = []
  const placeholder = (span: string): string => `\u0000${protectedSpans.push(span) - 1}\u0000`
  let text = source
  // Inline code is literal Markdown. Protect its exact source ranges before
  // the HTML pass so `<sub>` or `$x$` inside a code span is never projected.
  for (const range of inlineCodeRanges(source).sort((left, right) => right[1] - left[1])) {
    text =
      text.slice(0, range[0]) + placeholder(source.slice(range[0], range[1])) + text.slice(range[1])
  }
  // Protect TeX spans before the HTML pass: `<b>` inside `$a<b>c$` is formula
  // text, not markup, and stripping it would change the formula.
  text = text.replace(
    /\$\$[\s\S]*?\$\$|\$(?!\$)[^$\n]*\$|\\\([\s\S]*?\\\)|\\\[[\s\S]*?\\\]/gu,
    (span) => placeholder(span),
  )
  text = text.replace(/<!--[\s\S]*?-->/gu, '').replace(/<br\s*\/?>/giu, '  \n')
  // Nested inline tags resolve one level per pass; three passes cover the
  // depth a paper's affiliation markers reach.
  for (let pass = 0; pass < 3; pass++) {
    const next = REWRITES.reduce((value, [pattern, render]) => value.replace(pattern, render), text)
    if (next === text) break
    text = next
  }
  // Artifact figures retain their destination; remote figures become explicit
  // links in the syntax pass after HTML projection.
  text = text.replace(/<\/?[a-z][a-z0-9-]*(?:\s[^<>]*)?\/?>/giu, '')
  return text.replace(
    /\u0000(\d+)\u0000/gu,
    (_match, index: string) => protectedSpans[Number(index)]!,
  )
}

/** Source ranges of inline code spans, using the same GFM grammar as the renderer. */
function inlineCodeRanges(source: string): Array<readonly [number, number]> {
  const root = fromMarkdown(source, {
    extensions: [gfm({ singleTilde: false })],
    mdastExtensions: [gfmFromMarkdown()],
  })
  const ranges: Array<readonly [number, number]> = []
  const visit = (node: Nodes): void => {
    if (node.type === 'inlineCode' && node.position !== undefined) {
      const start = node.position.start.offset
      const end = node.position.end.offset
      if (start !== undefined && end !== undefined) ranges.push([start, end])
    }
    if ('children' in node) for (const child of node.children) visit(child)
  }
  visit(root)
  return ranges
}

/**
 * Project one parsed artifact's Markdown onto what the host renderer draws.
 * @param markdown - the artifact text, as read from the store.
 * @returns the same document with inline HTML resolved and fences preserved.
 */
export function parsedDisplayMarkdown(markdown: string): string {
  const display = markdown
    .split(/(```[\s\S]*?```)/gu)
    .map((chunk, index) => (index % 2 === 1 ? chunk : rewriteProse(chunk)))
    .join('')
  return remoteImageLinks(display)
}
