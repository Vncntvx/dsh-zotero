import type { TextRange } from '../../reader/evidence.ts'

export function renderedOffset(root: HTMLElement, node: Node, offset: number): number | undefined {
  if (!root.contains(node)) return
  const prefix = root.ownerDocument.createRange()
  prefix.selectNodeContents(root)
  prefix.setEnd(node, offset)
  return prefix.toString().length
}

/** Projects a range from a comparison pane onto the full rendered source. */
export function canonicalTextRange(source: string, pane: string, range: TextRange) {
  const text = pane.slice(range.start, range.end)
  if (!text) return
  let start = source.indexOf(text)
  if (start < 0) return
  if (source.indexOf(text, start + 1) === -1) return { start, end: start + text.length }
  for (const context of [32, 128, 512, 2048]) {
    const before = Math.max(0, range.start - context)
    const after = Math.min(pane.length, range.end + context)
    const anchor = pane.slice(before, after)
    const match = source.indexOf(anchor)
    if (match !== -1 && source.indexOf(anchor, match + 1) === -1) {
      start = match + range.start - before
      return { start, end: start + text.length }
    }
  }
}

export function renderedRange(root: HTMLElement, { start, end }: TextRange) {
  if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start < 0 || start >= end)
    return
  const walker = root.ownerDocument.createTreeWalker(root, NodeFilter.SHOW_TEXT)
  let offset = 0
  let range: Range | undefined
  for (let next = walker.nextNode(); next; next = walker.nextNode()) {
    const node = next as Text
    const after = offset + node.length
    if (!range && start >= offset && start < after) {
      range = root.ownerDocument.createRange()
      range.setStart(node, start - offset)
    }
    if (range && end <= after) {
      range.setEnd(node, end - offset)
      return range
    }
    offset = after
  }
}

export function scrollToRenderedRange(range: Range, viewport: HTMLElement | null) {
  const box = range.getBoundingClientRect?.()
  if (viewport && box && (box.width > 0 || box.height > 0)) {
    const bounds = viewport.getBoundingClientRect()
    viewport.scrollTop += box.top - bounds.top + (box.height - viewport.clientHeight) / 2
    return
  }
  range.startContainer.parentElement?.scrollIntoView?.({ block: 'center', inline: 'nearest' })
}
