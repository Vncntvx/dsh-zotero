import type { PDFPageView } from 'pdfjs-dist/types/web/pdf_page_view.d.ts'
import type { PdfRect } from '../../reader/evidence.ts'
import { readPdfExcerpt } from './pdf-excerpt.ts'

const MAX_SEARCH_PAGES = 256
export const MAX_PDF_EVIDENCE_QUOTE_CHARS = 2_000
const SCAN_CONCURRENCY = 4
const SEARCH_TIMEOUT_MS = 5_000
const ligatures = ['ff', 'fi', 'fl', 'ffi', 'ffl', 'st', 'st']

function normalize(text: string, offsets?: number[]): string {
  let normalized = ''
  for (let index = 0; index < text.length; index++) {
    const char = text[index]!
    if (/\s/u.test(char)) {
      if (!normalized || normalized.endsWith(' ')) continue
      normalized += ' '
      offsets?.push(index)
    } else {
      const part = ligatures[char.charCodeAt(0) - 0xfb00] ?? char
      normalized += part
      for (let i = 0; offsets && i < part.length; i++) offsets.push(index)
    }
  }
  return normalized
}

export interface PdfQuoteOccurrence {
  readonly pageIndex: number
  readonly endPageIndex: number
  readonly offset: number
  readonly segments?: readonly PdfQuoteSegment[]
}

export interface PdfQuoteSegment {
  readonly pageIndex: number
  readonly offset: number
  readonly text: string
}

export type PdfEvidenceMatch =
  | ({ readonly kind: 'unique' } & PdfQuoteOccurrence)
  | { readonly kind: 'ambiguous'; readonly occurrences: readonly PdfQuoteOccurrence[] }
  | { readonly kind: 'missing' | 'incomplete' }

/** Only a complete text scan can establish that a quote occurs once. */
export async function locatePdfQuote(
  pdf: Parameters<typeof readPdfExcerpt>[0],
  quote: string,
  signal: AbortSignal,
): Promise<PdfEvidenceMatch> {
  signal.throwIfAborted()
  if (quote.length > MAX_PDF_EVIDENCE_QUOTE_CHARS || pdf.numPages > MAX_SEARCH_PAGES)
    return { kind: 'incomplete' }
  const needle = normalize(quote).trimEnd()
  if (!needle) return { kind: 'missing' }
  const timeout = new AbortController()
  const finished = new AbortController()
  const timer = setTimeout(() => timeout.abort(), SEARCH_TIMEOUT_MS)
  const scan = AbortSignal.any([signal, timeout.signal, finished.signal])
  const pending = new Map<
    number,
    Promise<PromiseSettledResult<Awaited<ReturnType<typeof readPdfExcerpt>>>>
  >()
  const enqueue = (number: number) => {
    if (number > pdf.numPages) return
    pending.set(
      number,
      readPdfExcerpt(pdf, null, number, number, scan).then(
        (value) => ({ status: 'fulfilled', value }),
        (reason: unknown) => ({ status: 'rejected', reason }),
      ),
    )
  }
  const occurrences: PdfQuoteOccurrence[] = []
  let tail = ''
  let tailPages: number[] = []
  let tailOffsets: number[] = []
  try {
    for (let number = 1; number <= SCAN_CONCURRENCY; number++) enqueue(number)
    for (let number = 1; number <= pdf.numPages; number++) {
      const result = await pending.get(number)!
      pending.delete(number)
      if (result.status === 'rejected') throw result.reason
      const page = result.value
      if (page.truncated) return { kind: 'incomplete' }
      const currentPage = number - 1
      const pageText = normalize(page.text)
      if (!pageText) {
        tail = ''
        tailPages = []
        tailOffsets = []
        enqueue(number + SCAN_CONCURRENCY)
        continue
      }
      const text = tail + pageText
      for (
        let start = text.indexOf(needle);
        start !== -1;
        start = text.indexOf(needle, start + 1)
      ) {
        const pageIndex = tailPages[start] ?? currentPage
        const segments: PdfQuoteSegment[] = []
        if (pageIndex !== currentPage) {
          const end = start + needle.length
          let from = start
          while (from < end) {
            const segmentPage = tailPages[from] ?? currentPage
            let next = from + 1
            while (next < end && (tailPages[next] ?? currentPage) === segmentPage) next++
            segments.push({
              pageIndex: segmentPage,
              offset: tailOffsets[from] ?? from - tail.length,
              text: text.slice(from, next).trimEnd(),
            })
            from = next
          }
        }
        occurrences.push({
          pageIndex,
          endPageIndex: currentPage,
          offset: tailOffsets[start] ?? start - tail.length,
          ...(segments.length && { segments }),
        })
      }
      // Retain only enough text to match a passage crossing a physical page
      // break. This suffix is shorter than the quote so hits cannot repeat.
      const offset = Math.max(0, text.length + 2 - needle.length)
      const previousTailLength = tail.length
      tail = `${text} `.slice(offset)
      tailPages = Array.from(
        { length: tail.length },
        (_, index) => tailPages[index + offset] ?? currentPage,
      )
      tailOffsets = Array.from(
        { length: tail.length },
        (_, index) => tailOffsets[index + offset] ?? index + offset - previousTailLength,
      )
      enqueue(number + SCAN_CONCURRENCY)
    }
    if (occurrences.length > 1) return { kind: 'ambiguous', occurrences }
    if (occurrences[0]) return { kind: 'unique', ...occurrences[0] }
    return { kind: 'missing' }
  } catch (cause) {
    signal.throwIfAborted()
    if (timeout.signal.aborted) return { kind: 'incomplete' }
    throw cause
  } finally {
    clearTimeout(timer)
    finished.abort()
    await Promise.all(pending.values())
  }
}

export function pdfTextRect(
  rect: DOMRect,
  frame: DOMRect,
  viewport: PDFPageView['viewport'],
): PdfRect | undefined {
  const left = Math.max(rect.left, frame.left) - frame.left
  const right = Math.min(rect.right, frame.right) - frame.left
  const top = Math.max(rect.top, frame.top) - frame.top
  const bottom = Math.min(rect.bottom, frame.bottom) - frame.top
  if (right <= left || bottom <= top) return
  const scaleX = viewport.width / frame.width
  const scaleY = viewport.height / frame.height
  const [x1, y1] = viewport.convertToPdfPoint(left * scaleX, top * scaleY) as [number, number]
  const [x2, y2] = viewport.convertToPdfPoint(right * scaleX, bottom * scaleY) as [number, number]
  return {
    x: Math.min(x1, x2),
    y: Math.min(y1, y2),
    width: Math.abs(x2 - x1),
    height: Math.abs(y2 - y1),
  }
}

/** Map the matching text spans of a rendered page into physical PDF space. */
export function pdfQuoteRects(
  layer: HTMLElement,
  viewport: PDFPageView['viewport'],
  quote: string,
  offset?: number,
): PdfRect[] {
  const nodes: { node: Text; start: number }[] = []
  let raw = ''
  const walker = document.createTreeWalker(layer, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT)
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    if (node instanceof Text) {
      nodes.push({ node, start: raw.length })
      raw += node.data
    } else if (node instanceof HTMLBRElement) raw += '\n'
    if (raw.length > 32_000) return []
  }
  const offsets: number[] = []
  const text = normalize(raw, offsets)
  const needle = normalize(quote).trimEnd()
  const match = offset ?? text.indexOf(needle)
  if (!needle || match < 0 || !text.startsWith(needle, match)) return []
  if (offset === undefined && text.includes(needle, match + 1)) return []
  const from = offsets[match]!
  const to = offsets[match + needle.length - 1]! + 1
  const frame = layer.getBoundingClientRect()
  const range = document.createRange()
  const rects: PdfRect[] = []
  for (const { node, start } of nodes) {
    const lo = Math.max(0, from - start)
    const hi = Math.min(node.length, to - start)
    if (hi <= lo || !node.data.slice(lo, hi).trim()) continue
    range.setStart(node, lo)
    range.setEnd(node, hi)
    let placed = false
    for (const rect of range.getClientRects()) {
      const mapped = pdfTextRect(rect, frame, viewport)
      if (!mapped) continue
      rects.push(mapped)
      if (rects.length > 128) return []
      placed = true
    }
    if (!placed) return []
  }
  return rects
}
