/**
 * Markdown document translation splits by section and block, not by a fixed
 * character count. Code and display math are kept out of the request entirely;
 * every translated chunk carries the document title, outline and section so a
 * long paper keeps one vocabulary from start to finish.
 */
import { truncateWithoutSplittingSurrogatePair } from '@deepseek-ai/dsh-output-retention'
import {
  ZOTERO_READER_TRANSLATION_CONTEXT_CHARS,
  ZOTERO_READER_TRANSLATION_RESULT_CHARS,
} from '../constants.ts'

/** A chunk never exceeds the Host excerpt ceiling, with room for escaping. */
export const PARSED_TRANSLATION_CHUNK_CHARS = 7000

/** Model requests stop near this size (a little above the normal paragraph). */
export const PARSED_TRANSLATION_TARGET_CHARS = 3500

/** Browser requests use larger chunks to reduce calls without model context. */
export const PARSED_TRANSLATION_BROWSER_TARGET_CHARS = 6000

/** Reference context sent beside each Markdown chunk. */
export interface MarkdownTranslationContext {
  readonly title?: string
  readonly outline?: string
  readonly section?: string
}

/** One planned unit: either one request, or original Markdown kept as-is. */
export interface MarkdownTranslationUnit {
  readonly text: string
  readonly kind: 'translate' | 'preserve'
  readonly context: MarkdownTranslationContext
  /** The structural role the translated unit must keep. */
  readonly shape?: 'heading' | 'prose' | 'list' | 'table'
  /** Present on a standalone heading so its source depth can be restored. */
  readonly headingLevel?: number
}

/** Translate one chunk. The caller owns routing, prompts and timeouts. */
export type MarkdownChunkTranslator = (
  text: string,
  signal: AbortSignal,
  context: MarkdownTranslationContext,
) => Promise<string>

interface TranslateMarkdownOptions {
  readonly signal: AbortSignal
  readonly onProgress?: (done: number, total: number) => void
  /** Hard maximum for one request. */
  readonly limit?: number
  /** Preferred chunk size; the hard maximum still wins. */
  readonly target?: number
  readonly concurrency?: number
  readonly resultChars?: number
  /** Successful chunks survive a failed run and are reused by the next one. */
  readonly cache?: Map<string, string>
  /** Extra attempts for a failed chunk; model calls use one retry. */
  readonly retries?: number
  readonly retryDelayMs?: number
  readonly title?: string
}

type BlockKind = 'heading' | 'prose' | 'list' | 'table' | 'code' | 'math'

interface MarkdownBlock {
  readonly text: string
  readonly kind: BlockKind
  readonly headingLevel?: number
  readonly headingText?: string
  readonly section: string
}

interface Heading {
  readonly level: number
  readonly text: string
}

function headingOf(block: string): Heading | undefined {
  const first = block.split('\n')[0] ?? ''
  const markdown = /^(#{1,6})\s+(.+?)\s*#*\s*$/u.exec(first)
  if (markdown?.[1] !== undefined && markdown[2] !== undefined) {
    return { level: markdown[1].length, text: markdown[2].trim() }
  }
  const lines = block.trim().split('\n')
  const underline = lines.at(-1) ?? ''
  if (lines.length === 2 && /^\s*(=+|-+)\s*$/u.test(underline)) {
    return { level: underline.trim().startsWith('=') ? 1 : 2, text: lines[0]!.trim() }
  }
  return undefined
}

function blockKindOf(text: string): BlockKind {
  const trimmed = text.trim()
  const lines = trimmed.split('\n')
  const first = lines[0]?.trim() ?? ''
  if (
    (/^`{3,}/u.test(first) || /^~{3,}/u.test(first)) &&
    (/^`{3,}\s*$/u.test(lines.at(-1) ?? '') || /^~{3,}\s*$/u.test(lines.at(-1) ?? ''))
  )
    return 'code'
  if (
    (trimmed.startsWith('$$') && trimmed.endsWith('$$')) ||
    (trimmed.startsWith('\\[') && trimmed.endsWith('\\]')) ||
    trimmed.startsWith('\\begin{')
  )
    return 'math'
  if (
    first.includes('|') &&
    /^\|?\s*:?-{3,}/u.test(lines[1] ?? '') &&
    (lines[1] ?? '').includes('|')
  )
    return 'table'
  if (/^\s*(?:[-+*]|\d+[.)])\s+/u.test(first)) return 'list'
  return 'prose'
}

/**
 * Split Markdown into paragraph-sized blocks without cutting a fenced block on
 * a blank line. A block carries the heading path current when it starts.
 */
function markdownBlocks(text: string): MarkdownBlock[] {
  const raw: string[] = []
  let current: string[] = []
  let fence: string | undefined
  for (const line of text.split('\n')) {
    const opener = /^\s*(`{3,}|~{3,})/u.exec(line)?.[1]
    if (opener !== undefined) fence = fence === undefined ? opener : undefined
    if (fence === undefined && line.trim() === '') {
      if (current.length !== 0) {
        raw.push(current.join('\n'))
        current = []
      }
      continue
    }
    current.push(line)
  }
  if (current.length !== 0) raw.push(current.join('\n'))

  const headings: string[] = []
  return raw.flatMap((value) => {
    const textValue = value.trim()
    if (textValue === '') return []
    const heading = headingOf(textValue)
    if (heading !== undefined) {
      headings.splice(heading.level - 1)
      headings[heading.level - 1] = heading.text
    }
    return [
      {
        text: textValue,
        kind: heading !== undefined ? 'heading' : blockKindOf(textValue),
        ...(heading === undefined
          ? {}
          : { headingLevel: heading.level, headingText: heading.text }),
        section: headings.filter(Boolean).join(' > '),
      },
    ]
  })
}

/** Split one overlong paragraph at a sentence or line boundary, then hard cut. */
function splitProse(text: string, limit: number): string[] {
  const pieces: string[] = []
  let rest = text
  while (rest.length > limit) {
    const head = rest.slice(0, limit)
    const boundaries = [
      head.lastIndexOf('\n'),
      head.lastIndexOf('. '),
      head.lastIndexOf('。'),
      head.lastIndexOf('！'),
      head.lastIndexOf('？'),
      head.lastIndexOf('; '),
      head.lastIndexOf(' '),
    ]
    const boundary = Math.max(...boundaries)
    const limitCut = boundary > limit / 2 ? boundary + 1 : limit
    const prefix = truncateWithoutSplittingSurrogatePair(rest, limitCut)
    const piece = prefix.trim()
    if (piece !== '') pieces.push(piece)
    rest = rest.slice(prefix.length).trimStart()
  }
  if (rest.trim() !== '') pieces.push(rest.trim())
  return pieces
}

/** Repeat a table header on each part so a long table stays legible. */
function splitTable(text: string, limit: number): string[] {
  const lines = text.split('\n')
  if (lines.length < 3) return splitProse(text, limit)
  const header = lines.slice(0, 2)
  const rows = lines.slice(2)
  const headerText = header.join('\n')
  if (
    headerText.length + 2 > limit ||
    rows.some((row) => row.length + headerText.length + 1 > limit)
  )
    return splitProse(text, limit)
  const pieces: string[] = []
  let current = header.slice()
  const flush = () => {
    if (current.length > header.length) pieces.push(current.join('\n'))
    current = header.slice()
  }
  for (const row of rows) {
    if (current.length > header.length && current.join('\n').length + 1 + row.length > limit)
      flush()
    current.push(row)
  }
  flush()
  return pieces.length === 0 ? splitProse(text, limit) : pieces
}

/** Split a list only at item boundaries; continuation lines stay with the item. */
function splitList(text: string, limit: number): string[] {
  const lines = text.split('\n')
  const items: string[] = []
  let item: string[] = []
  const flush = () => {
    if (item.length !== 0) items.push(item.join('\n'))
    item = []
  }
  for (const line of lines) {
    if (/^\s*(?:[-+*]|\d+[.)])\s+/u.test(line) && item.length !== 0) flush()
    item.push(line)
  }
  flush()
  if (items.some((value) => value.length > limit)) return splitProse(text, limit)
  const pieces: string[] = []
  let current: string[] = []
  const flushPiece = () => {
    if (current.length !== 0) pieces.push(current.join('\n'))
    current = []
  }
  for (const value of items) {
    if (current.length !== 0 && current.join('\n').length + 1 + value.length > limit) flushPiece()
    current.push(value)
  }
  flushPiece()
  return pieces.length === 0 ? splitProse(text, limit) : pieces
}

function splitOversized(block: MarkdownBlock, limit: number): string[] {
  if (block.kind === 'table') return splitTable(block.text, limit)
  if (block.kind === 'list') return splitList(block.text, limit)
  return splitProse(block.text, limit)
}

function outlineOf(blocks: readonly MarkdownBlock[], title?: string): string | undefined {
  const headings = blocks
    .filter((block) => block.headingText !== undefined)
    .map((block) => `${'#'.repeat(block.headingLevel ?? 1)} ${block.headingText}`)
  const value = headings.join('\n').slice(0, 1600).trim()
  return value === '' ? undefined : value
}

/**
 * Build translation units in document order. A chunk never spans a top-level
 * section, and an oversized paragraph, list or table is split with its structure
 * repeated where needed. Code fences and display math never enter a request.
 */
export function planMarkdownTranslation(
  text: string,
  options: {
    readonly limit?: number
    readonly target?: number
    readonly title?: string
  } = {},
): MarkdownTranslationUnit[] {
  const limit = Math.max(1, options.limit ?? PARSED_TRANSLATION_CHUNK_CHARS)
  const target = Math.max(1, Math.min(options.target ?? PARSED_TRANSLATION_TARGET_CHARS, limit))
  const blocks = markdownBlocks(text)
  const title =
    options.title?.trim() || blocks.find((block) => block.headingLevel === 1)?.headingText
  const outline = outlineOf(blocks, title)
  const units: MarkdownTranslationUnit[] = []
  let current: MarkdownBlock[] = []
  let length = 0

  const contextOf = (block: MarkdownBlock): MarkdownTranslationContext => ({
    ...(title === undefined ? {} : { title }),
    ...(outline === undefined ? {} : { outline }),
    ...(block.section === '' ? {} : { section: block.section }),
  })
  const shapeOf = (block: MarkdownBlock): 'heading' | 'prose' | 'list' | 'table' =>
    block.kind === 'heading'
      ? 'heading'
      : block.kind === 'list'
        ? 'list'
        : block.kind === 'table'
          ? 'table'
          : 'prose'
  const flush = () => {
    if (current.length === 0) return
    const value = current
      .map((block) => block.text)
      .join('\n\n')
      .trim()
    if (value !== '')
      units.push({
        text: value,
        kind: 'translate',
        context: contextOf(current[0]!),
        shape: 'prose',
      })
    current = []
    length = 0
  }
  const pushSplit = (block: MarkdownBlock) => {
    const values = splitOversized(block, limit)
    for (const value of values)
      if (value !== '')
        units.push({
          text: value,
          kind: 'translate',
          context: contextOf(block),
          shape: shapeOf(block),
          ...(block.headingLevel === undefined ? {} : { headingLevel: block.headingLevel }),
        })
  }

  for (const block of blocks) {
    if (block.kind === 'code' || block.kind === 'math') {
      flush()
      units.push({ text: block.text, kind: 'preserve', context: contextOf(block) })
      continue
    }
    // Headings, lists and tables are translated on their own so their Markdown
    // skeleton is decided from the source instead of the model's output style.
    if (block.kind === 'heading' || block.kind === 'list' || block.kind === 'table') {
      flush()
      if (block.text.length > limit) pushSplit(block)
      else
        units.push({
          text: block.text,
          kind: 'translate',
          context: contextOf(block),
          shape: shapeOf(block),
          ...(block.headingLevel === undefined ? {} : { headingLevel: block.headingLevel }),
        })
      continue
    }
    if (block.text.length > limit) {
      flush()
      pushSplit(block)
      continue
    }
    if (current.length !== 0 && length + block.text.length + 2 > limit) flush()
    current.push(block)
    length += block.text.length + (current.length === 1 ? 0 : 2)
    if (length >= target) flush()
  }
  flush()
  return units
}

/** Text view retained for callers that only need the chunk boundaries. */
export function splitMarkdownForTranslation(
  text: string,
  limit = PARSED_TRANSLATION_CHUNK_CHARS,
): string[] {
  return planMarkdownTranslation(text, { limit }).map((unit) => unit.text)
}

/** Build the bounded reference block sent beside a Markdown chunk. */
export function markdownTranslationContextText(
  context: MarkdownTranslationContext,
): string | undefined {
  const parts = [
    ...(context.title === undefined ? [] : [`Document title: ${context.title}`]),
    ...(context.section === undefined ? [] : [`Current section: ${context.section}`]),
    ...(context.outline === undefined ? [] : [`Document outline:\n${context.outline}`]),
  ]
  const value = parts.join('\n\n').trim().slice(0, ZOTERO_READER_TRANSLATION_CONTEXT_CHARS).trim()
  return value === '' ? undefined : value
}

function cacheKeyOf(unit: MarkdownTranslationUnit): string {
  return `${unit.context.section ?? ''}\u0000${unit.text}`
}

function headingBody(value: string): string {
  const line = value
    .split('\n')
    .map((entry) => entry.trim())
    .find((entry) => entry !== '')
  if (line === undefined) return ''
  return line
    .replace(/^#{1,6}\s+/u, '')
    .replace(/\s+#{1,6}\s*$/u, '')
    .replace(/\*\*([^*]+)\*\*/gu, '$1')
    .trim()
}

/**
 * Remove emphasis that wraps a whole block or one whole line. A model often
 * returns `**entire translated paragraph**`; that should not become a bold
 * paragraph even when the source itself contains an inline bold term.
 */
function stripBlockEmphasis(value: string): string {
  const lines = value.split('\n').map((line) => {
    const match = line.match(/^(\s*(?:[-*+]\s+|\d+\.\s+)?)(\*\*|__)([\s\S]+?)\2(\s*)$/u)
    if (!match) return line
    const [, prefix, marker, body, suffix] = match
    if (body.includes(marker)) return line
    return `${prefix}${body}${suffix}`
  })
  const text = lines.join('\n').trim()
  for (const marker of ['**', '__']) {
    if (!text.startsWith(marker) || !text.endsWith(marker) || text.length <= marker.length * 2)
      continue
    const body = text.slice(marker.length, -marker.length)
    if (!body.includes(marker)) return body.trim()
  }
  return text
}

/**
 * Keep the source's block skeleton when the model adds styling that was not
 * there. Headings always take the source depth; prose with no bold gets any
 * model-added bold removed. Without this a model wrapping a chunk in `**` turns
 * every later paragraph bold.
 */
function normalizeTranslatedUnit(unit: MarkdownTranslationUnit, value: string): string {
  if (unit.shape === 'heading' && unit.headingLevel !== undefined) {
    const body = headingBody(value)
    return body === '' ? value : `${'#'.repeat(unit.headingLevel)} ${body}`
  }
  let normalized = stripBlockEmphasis(value)
  if (!/[*_]{2}/u.test(unit.text))
    normalized = normalized.replace(/\*\*([\s\S]*?)\*\*/gu, '$1').replace(/__([\s\S]*?)__/gu, '$1')
  if (unit.shape === 'prose' && !/^#{1,6}\s+/mu.test(unit.text))
    normalized = normalized.replace(/^#{1,6}\s+/gmu, '')
  return normalized.trim()
}

async function delay(ms: number, signal: AbortSignal): Promise<void> {
  if (ms <= 0) return
  signal.throwIfAborted()
  await new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => {
      signal.removeEventListener('abort', abort)
      resolve()
    }, ms)
    const abort = () => {
      clearTimeout(timer)
      reject(signal.reason)
    }
    signal.addEventListener('abort', abort, { once: true })
  })
}

/** A failed chunk with its one-based position, for a useful progress report. */
export class MarkdownTranslationError extends Error {
  readonly chunk: number
  readonly total: number

  constructor(chunk: number, total: number, cause: unknown) {
    super(`Markdown chunk ${chunk}/${total} failed.`, { cause })
    this.name = 'MarkdownTranslationError'
    this.chunk = chunk
    this.total = total
  }
}

/** One source/translation pair, used by the side-by-side and stacked views. */
export interface MarkdownTranslationSegment {
  readonly source: string
  readonly translated: string
}

/** The joined translated Markdown plus the aligned units behind it. */
export interface MarkdownTranslationDocument {
  readonly text: string
  readonly segments: readonly MarkdownTranslationSegment[]
}

/** Translate all units and retain their source/translation pairing. */
export async function translateMarkdownDocumentSegments(
  text: string,
  translateChunk: MarkdownChunkTranslator,
  options: TranslateMarkdownOptions,
): Promise<MarkdownTranslationDocument> {
  const units = planMarkdownTranslation(text, {
    limit: options.limit,
    target: options.target,
    title: options.title,
  })
  if (units.length === 0) return { text, segments: [] }
  const total = units.length
  const controller = new AbortController()
  const signal = AbortSignal.any([options.signal, controller.signal])
  const resultChars = options.resultChars ?? ZOTERO_READER_TRANSLATION_RESULT_CHARS
  const concurrency = Math.max(1, Math.min(options.concurrency ?? 2, total))
  const retries = Math.max(0, options.retries ?? 0)
  const results = new Array<string>(total)
  let next = 0
  let done = 0
  options.onProgress?.(0, total)

  const abort = (index: number, error: unknown): never => {
    controller.abort()
    throw new MarkdownTranslationError(index + 1, total, error)
  }

  const worker = async (): Promise<void> => {
    for (;;) {
      signal.throwIfAborted()
      const index = next++
      if (index >= total) return
      const unit = units[index]!
      if (unit.kind === 'preserve') {
        results[index] = unit.text
        done++
        options.onProgress?.(done, total)
        continue
      }
      const key = cacheKeyOf(unit)
      const cached = options.cache?.get(key)
      if (cached !== undefined) {
        results[index] = cached
        done++
        options.onProgress?.(done, total)
        continue
      }
      let lastError: unknown
      for (let attempt = 0; attempt <= retries; attempt++) {
        try {
          if (attempt !== 0) await delay(options.retryDelayMs ?? 0, signal)
          const translated = await translateChunk(unit.text, signal, unit.context)
          signal.throwIfAborted()
          const value = normalizeTranslatedUnit(unit, translated.trim())
          if (value === '' || value.length > resultChars)
            throw new Error('The translated Markdown chunk is empty or too long.')
          options.cache?.set(key, value)
          results[index] = value
          lastError = undefined
          break
        } catch (error) {
          if (signal.aborted) throw error
          lastError = error
        }
      }
      if (lastError !== undefined) abort(index, lastError)
      done++
      options.onProgress?.(done, total)
    }
  }

  try {
    await Promise.all(Array.from({ length: concurrency }, () => worker()))
  } catch (error) {
    controller.abort()
    throw error
  }
  options.signal.throwIfAborted()
  return {
    text: results.join('\n\n'),
    segments: units.map((unit, index) => ({
      source: unit.text,
      translated: results[index] ?? unit.text,
    })),
  }
}

/**
 * Translate all units in order. Workers keep the configured concurrency while
 * results are stored by index; a failed chunk aborts the rest, while successful
 * chunks stay in `cache` for a retry.
 */
export async function translateMarkdownDocument(
  text: string,
  translateChunk: MarkdownChunkTranslator,
  options: TranslateMarkdownOptions,
): Promise<string> {
  return (await translateMarkdownDocumentSegments(text, translateChunk, options)).text
}
