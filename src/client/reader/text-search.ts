const BLOCK_TAGS: ReadonlySet<string> = new Set([
  'ADDRESS',
  'ARTICLE',
  'ASIDE',
  'BLOCKQUOTE',
  'DD',
  'DIV',
  'DL',
  'DT',
  'FIGCAPTION',
  'FIGURE',
  'H1',
  'H2',
  'H3',
  'H4',
  'H5',
  'H6',
  'LI',
  'OL',
  'P',
  'PRE',
  'SECTION',
  'TD',
  'TH',
  'TR',
  'UL',
])

interface TextNodeRange {
  readonly node: Text
  readonly start: number
  readonly end: number
}

function blockOf(node: Text, root: HTMLElement): Element {
  for (
    let element = node.parentElement;
    element && element !== root;
    element = element.parentElement
  ) {
    if (BLOCK_TAGS.has(element.tagName)) return element
  }
  return root
}

/** Indexes text nodes so matches can be resolved into browser ranges. */
export function indexTextNodes(root: HTMLElement) {
  const nodes: TextNodeRange[] = []
  const chunks: string[] = []
  let length = 0
  let previousBlock: Element | undefined
  const walker = root.ownerDocument.createTreeWalker(root, NodeFilter.SHOW_TEXT)
  for (let next = walker.nextNode(); next; next = walker.nextNode()) {
    const node = next as Text
    if (!node.data || node.parentElement?.closest('button,[hidden],[aria-hidden="true"]')) {
      previousBlock = undefined
      continue
    }
    const block = blockOf(node, root)
    const previousSibling = node.previousSibling
    const lineBreak = previousSibling instanceof HTMLBRElement
    if (previousBlock && (block !== previousBlock || lineBreak)) {
      chunks.push('\n')
      length += 1
    }
    const start = length
    chunks.push(node.data)
    length += node.length
    nodes.push({ node, start, end: length })
    previousBlock = block
  }
  return { nodes, text: chunks.join('') }
}

/** Resolve only the matches being displayed or navigated to into browser ranges. */
export function textMatchRange(
  index: ReturnType<typeof indexTextNodes>,
  start: number,
  length: number,
) {
  const nodeAt = (offset: number) => {
    let first = 0
    let last = index.nodes.length
    while (first < last) {
      const middle = Math.floor((first + last) / 2)
      if (index.nodes[middle]!.end <= offset) first = middle + 1
      else last = middle
    }
    const entry = index.nodes[first]
    return entry && entry.start <= offset ? entry : undefined
  }
  const startNode = nodeAt(start)
  const endNode = nodeAt(start + length - 1)
  if (!startNode || !endNode) return
  const range = startNode.node.ownerDocument.createRange()
  range.setStart(startNode.node, start - startNode.start)
  range.setEnd(endNode.node, start + length - endNode.start)
  return range
}
