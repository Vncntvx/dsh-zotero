import { bytesToHex } from '../../sha256-hex.ts'
import { remoteImageLinks } from '../remote-image-links.ts'

export async function decodeTextDocument(
  data: Uint8Array<ArrayBuffer>,
  eof: boolean,
  markdownImageLabel?: string,
  markdown = markdownImageLabel !== undefined,
) {
  const text = new TextDecoder('utf-8', { fatal: true }).decode(data, { stream: !eof })
  if (text.includes('\0')) throw new Error('Invalid text document')
  const digest =
    eof && globalThis.crypto?.subtle && (await globalThis.crypto.subtle.digest('SHA-256', data))
  const fingerprint = digest ? `sha256:${bytesToHex(new Uint8Array(digest))}` : undefined
  return {
    text: markdown ? remoteImageLinks(text, markdownImageLabel) : text,
    fingerprint,
  }
}

const WORDS_PER_BLOCK = 256

export type TextMatches = {
  readonly count: number
  readonly offsets: Uint32Array<ArrayBuffer>
  readonly blocks?: Uint32Array<ArrayBuffer>
}

export function matchTextOffsets(text: string, query: string): TextMatches {
  const needle = query.trim()
  if (!needle) return { count: 0, offsets: new Uint32Array(0) }
  const matcher = new RegExp(needle.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'giu')
  const wordCount = Math.ceil(text.length / 32)
  let offsets = new Uint32Array(Math.min(128, wordCount))
  let count = 0
  let blocks: Uint32Array<ArrayBuffer> | undefined
  let block = 0
  const mark = (index: number) => {
    const word = index >>> 5
    const next = Math.floor(word / WORDS_PER_BLOCK)
    while (block < next) blocks![++block] = count
    offsets[word] |= 1 << (index % 32)
    count++
  }
  for (let match = matcher.exec(text); match; match = matcher.exec(text)) {
    if (blocks) {
      mark(match.index)
      continue
    }
    if (count === offsets.length) {
      if (count === wordCount) {
        const previous = offsets
        offsets = new Uint32Array(wordCount)
        blocks = new Uint32Array(Math.ceil(wordCount / WORDS_PER_BLOCK))
        count = 0
        for (const index of previous) mark(index)
        mark(match.index)
        continue
      }
      const larger = new Uint32Array(Math.min(count * 2, wordCount))
      larger.set(offsets)
      offsets = larger
    }
    offsets[count++] = match.index
  }
  if (blocks) {
    blocks.fill(count, block + 1)
    return { count, offsets, blocks }
  }
  return { count, offsets: offsets.slice(0, count) }
}

/** Dense matches use one bit per input character and cumulative counts per block. */
export function* textMatchWindow(matches: TextMatches, first: number, limit: number) {
  const { blocks, count, offsets } = matches
  const end = Math.min(count, first + limit)
  if (!blocks) {
    yield* offsets.subarray(first, end)
    return
  }
  if (first >= end) return
  let low = 0
  let high = blocks.length
  while (low + 1 < high) {
    const middle = (low + high) >>> 1
    if (blocks[middle]! <= first) low = middle
    else high = middle
  }
  let rank = blocks[low]!
  for (let word = low * WORDS_PER_BLOCK; rank < end; word++) {
    for (let bits = offsets[word]!; bits !== 0; bits &= bits - 1) {
      if (rank >= first) yield word * 32 + 31 - Math.clz32(bits & -bits)
      if (++rank >= end) return
    }
  }
}

export type TextDocumentWorkerRequest =
  | {
      kind: 'decode'
      data: Uint8Array<ArrayBuffer>
      eof: boolean
      markdown?: boolean
      markdownImageLabel?: string
    }
  | { kind: 'load'; text: string }
  | { kind: 'search'; query: string }

/** Create one worker-message handler with state owned by that worker instance. */
export function createTextDocumentWorker() {
  let searchText = ''
  return async function textDocumentWorker(event: MessageEvent<TextDocumentWorkerRequest>) {
    try {
      const request = event.data
      if (request.kind === 'load') {
        searchText = request.text
      } else if (request.kind === 'search') {
        const result = matchTextOffsets(searchText, request.query)
        const transfer = [result.offsets.buffer]
        if (result.blocks) transfer.push(result.blocks.buffer)
        postMessage({ ok: true, result }, { transfer })
      } else {
        const result = await decodeTextDocument(
          request.data,
          request.eof,
          request.markdownImageLabel,
          request.markdown,
        )
        postMessage({ ok: true, result })
      }
    } catch {
      postMessage({ ok: false })
    }
  }
}
