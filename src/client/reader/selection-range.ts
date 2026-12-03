export function documentSelectionRange(root: HTMLElement, shadowRoot?: ShadowRoot) {
  const owner = root.ownerDocument
  const selection =
    (
      shadowRoot as (ShadowRoot & { getSelection?(): Selection | null }) | undefined
    )?.getSelection?.() ?? owner.getSelection()
  if (!selection) return

  const composed = shadowRoot && selection.getComposedRanges?.({ shadowRoots: [shadowRoot] })[0]
  let range: Range | undefined
  if (composed && root.contains(composed.startContainer) && root.contains(composed.endContainer)) {
    range = owner.createRange()
    range.setStart(composed.startContainer, composed.startOffset)
    range.setEnd(composed.endContainer, composed.endOffset)
  } else if (selection.rangeCount) {
    range = selection.getRangeAt(0)
  }
  if (range && !range.collapsed && root.contains(range.commonAncestorContainer)) return range
}
