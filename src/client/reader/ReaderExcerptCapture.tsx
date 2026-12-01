import { useEffect, useRef, useState } from 'react'
import {
  Button,
  IconCloseOutlineRegular,
  Tooltip,
} from '@deepseek-ai/dsh-client-ui-primitives/client'
import type { PropsLocale } from '@deepseek-ai/dsh-client-ui-slots/client'
import { downloadBlob } from '../download.ts'
import { IconButton } from '../components/IconButton.tsx'
import type { excerptRegion } from './excerpt-region.ts'
import css from './reader.module.css'

const WIDTH = 960
const MARGIN = 28
const TITLE_FONT = 'bold 23px system-ui'
const TITLE_LINE = 30
const AUTHOR_FONT = '16px system-ui'
const AUTHOR_LINE = 23
const BODY_FONT = '20px system-ui'
const LINE_HEIGHT = 29
const HEADER_GAP = 10
const MAX_LINES = 100

/** Break a paragraph at word boundaries; an overlong word falls back to graphemes. */
function wrapParagraph(
  context: CanvasRenderingContext2D,
  paragraph: string,
  fit: number,
): string[] {
  const lines: string[] = []
  const words = new Intl.Segmenter(undefined, { granularity: 'word' })
  const graphemes = new Intl.Segmenter(undefined, { granularity: 'grapheme' })
  let line = ''
  const flush = () => {
    if (line !== '') {
      lines.push(line.trimEnd())
      line = ''
    }
  }
  for (const { segment } of paragraph === '' ? [] : words.segment(paragraph)) {
    if (context.measureText(line + segment).width <= fit) {
      line += segment
      continue
    }
    flush()
    const trimmed = segment.trimStart()
    if (trimmed === '') continue
    if (context.measureText(trimmed).width <= fit) {
      line = trimmed
      continue
    }
    for (const { segment: glyph } of graphemes.segment(trimmed)) {
      if (context.measureText(line + glyph).width > fit) flush()
      line += glyph
    }
  }
  flush()
  if (paragraph === '') lines.push('')
  return lines
}

interface HeaderLines {
  readonly title: readonly string[]
  readonly authors: readonly string[]
  readonly height: number
}

/** Measure the excerpt's title/authors block for a given content width. */
function headerLines(
  context: CanvasRenderingContext2D,
  title: string,
  authors: string | undefined,
  fit: number,
): HeaderLines {
  context.font = TITLE_FONT
  const titleLines = wrapParagraph(context, title, fit)
  context.font = AUTHOR_FONT
  const authorLines = authors ? wrapParagraph(context, authors, fit) : []
  return {
    title: titleLines,
    authors: authorLines,
    height:
      titleLines.length * TITLE_LINE +
      authorLines.length * AUTHOR_LINE +
      (authorLines.length ? 6 : 0),
  }
}

/** Draw the measured header block and return the body's top edge. */
function drawHeader(
  context: CanvasRenderingContext2D,
  header: HeaderLines,
  x: number,
  y: number,
): number {
  context.fillStyle = '#161616'
  context.font = TITLE_FONT
  let top = y
  for (const line of header.title) {
    context.fillText(line, x, top, WIDTH)
    top += TITLE_LINE
  }
  if (header.authors.length) {
    top += 6
    context.fillStyle = '#4b5158'
    context.font = AUTHOR_FONT
    for (const line of header.authors) {
      context.fillText(line, x, top, WIDTH)
      top += AUTHOR_LINE
    }
  }
  return top
}

function makeExcerptPng(text: string, title: string, omitted: string, authors: string | undefined) {
  const canvas = document.createElement('canvas')
  const context = canvas.getContext('2d')
  if (!context) throw new Error('Canvas is unavailable.')
  const fit = WIDTH - 2 * MARGIN
  const header = headerLines(context, title, authors, fit)
  context.font = BODY_FONT
  const lines: string[] = []
  for (const paragraph of text.split(/\r?\n/u)) {
    lines.push(...wrapParagraph(context, paragraph, fit))
    if (lines.length >= MAX_LINES) break
  }
  if (lines.length >= MAX_LINES) lines[MAX_LINES - 1] = omitted
  canvas.width = WIDTH
  canvas.height = 2 * MARGIN + header.height + HEADER_GAP + LINE_HEIGHT * lines.length
  context.fillStyle = '#fff'
  context.fillRect(0, 0, WIDTH, canvas.height)
  context.textBaseline = 'top'
  let top = drawHeader(context, header, MARGIN, MARGIN)
  top += HEADER_GAP
  context.fillStyle = '#161616'
  context.font = BODY_FONT
  for (const line of lines) {
    context.fillText(line, MARGIN, top, fit)
    top += LINE_HEIGHT
  }
  return canvasPng(canvas)
}

function canvasPng(canvas: HTMLCanvasElement) {
  return new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (blob) resolve(blob)
      else reject(new Error('Could not encode the excerpt.'))
    }, 'image/png')
  }).finally(() => {
    canvas.width = canvas.height = 0
  })
}

/** Put the title/authors header above the rendered selection image. */
async function makeRegionPng(
  region: NonNullable<ReturnType<typeof excerptRegion>>,
  signal: AbortSignal,
  title: string,
  authors: string | undefined,
) {
  const src = await region.imageSource()
  signal.throwIfAborted()
  if (!src) return undefined
  const image = new Image()
  image.src = src
  await image.decode()
  signal.throwIfAborted()
  const measure = document.createElement('canvas').getContext('2d')
  if (!measure) throw new Error('Canvas is unavailable.')
  const contentWidth = Math.max(region.width, 320)
  const header = headerLines(measure, title, authors, contentWidth)
  const canvas = document.createElement('canvas')
  canvas.width = contentWidth + 2 * MARGIN
  canvas.height = MARGIN + header.height + HEADER_GAP + region.height + MARGIN
  const context = canvas.getContext('2d')
  if (!context) throw new Error('Canvas is unavailable.')
  context.fillStyle = region.background || '#fff'
  context.fillRect(0, 0, canvas.width, canvas.height)
  context.textBaseline = 'top'
  drawHeader(context, header, MARGIN, MARGIN)
  context.drawImage(
    image,
    MARGIN + Math.max(0, (contentWidth - region.width) / 2),
    MARGIN + header.height + HEADER_GAP,
  )
  return await canvasPng(canvas)
}

interface Props extends PropsLocale<'zoteroReader'> {
  readonly title: string
  readonly readCitation?: (
    signal: AbortSignal,
  ) => Promise<{ title: string; authors: string } | undefined>
  readonly text: string
  readonly region?: ReturnType<typeof excerptRegion>
  readonly tabSignal: AbortSignal
  readonly onQuote?: () => boolean
  readonly onClose: () => void
}

export function ReaderExcerptCapture({
  t,
  title,
  readCitation,
  text,
  region,
  tabSignal,
  onQuote,
  onClose,
}: Props) {
  const surface = useRef<HTMLElement>(null)
  const [preview, setPreview] = useState<{ png: Blob; url: string; layout: boolean }>()
  const [notice, setNotice] = useState<'captureFailed' | 'captureImageCopied' | 'copyFailed'>()
  const omitted = t('quoteBatchTruncated')
  useEffect(() => surface.current?.focus(), [])
  useEffect(() => {
    const owner = new AbortController()
    const signal = AbortSignal.any([tabSignal, owner.signal])
    let url: string | undefined
    void Promise.resolve()
      .then(async () => {
        signal.throwIfAborted()
        const citation = await readCitation?.(signal).catch(() => undefined)
        signal.throwIfAborted()
        const heading = citation?.title || title
        const authors = citation?.authors
        const visual =
          region && (await makeRegionPng(region, signal, heading, authors).catch(() => undefined))
        signal.throwIfAborted()
        return {
          png: visual ?? (await makeExcerptPng(text, heading, omitted, authors)),
          layout: Boolean(visual),
        }
      })
      .then(({ png, layout }) => {
        if (signal.aborted) return
        url = URL.createObjectURL(png)
        setPreview({ png, url, layout })
      })
      .catch(() => {
        if (!signal.aborted) setNotice('captureFailed')
      })
    return () => {
      owner.abort()
      if (url) URL.revokeObjectURL(url)
    }
  }, [readCitation, tabSignal, text, title, omitted, region])
  const clipboard =
    typeof ClipboardItem === 'function' && typeof navigator.clipboard?.write === 'function'
      ? navigator.clipboard
      : undefined
  return (
    <section
      ref={surface}
      className={css.captureExcerpt}
      aria-label={t('documentCapture')}
      tabIndex={-1}
      onKeyDown={(event) => {
        if (event.key !== 'Escape') return
        event.preventDefault()
        onClose()
      }}
    >
      <header className={css.excerptHeader}>
        <h2 className={css.excerptTitle}>{t('documentCapturePreview')}</h2>
        <Tooltip portal label={t('closeCapture')}>
          <IconButton
            icon={<IconCloseOutlineRegular size={14} />}
            aria-label={t('closeCapture')}
            onClick={onClose}
          />
        </Tooltip>
      </header>
      <div className={css.excerptBody}>
        {preview && (
          <>
            <img
              className={css.capturePreview}
              src={preview.url}
              alt={t('documentCapturePreview')}
            />
            {!preview.layout && (
              <p className={css.captureHint}>{t('documentCaptureTextFallback')}</p>
            )}
          </>
        )}
        {!preview && !notice && (
          <p className={css.excerptStatus} role="status">
            {t('capturePending')}
          </p>
        )}
        {notice && (
          <p
            className={notice === 'captureImageCopied' ? css.excerptStatus : css.excerptError}
            role={notice === 'captureImageCopied' ? 'status' : 'alert'}
          >
            {t(notice)}
          </p>
        )}
      </div>
      <footer className={css.excerptFooter}>
        <Button size="sm" variant="outline" onClick={onClose}>
          {t('cancel')}
        </Button>
        {preview && <span className={css.excerptSpacer} aria-hidden="true" />}
        {preview && (
          <Button
            size="sm"
            variant="outline"
            onClick={() => downloadBlob(preview.png, 'zotero-excerpt.png', 'image/png')}
          >
            {t('captureSave')}
          </Button>
        )}
        {preview && clipboard && (
          <Button
            size="sm"
            variant="outline"
            onClick={async () => {
              try {
                await clipboard.write([new ClipboardItem({ 'image/png': preview.png })])
                if (!tabSignal.aborted) setNotice('captureImageCopied')
              } catch {
                if (!tabSignal.aborted) setNotice('copyFailed')
              }
            }}
          >
            {t('captureCopyImage')}
          </Button>
        )}
        {preview && onQuote && (
          <Button size="sm" variant="primary" onClick={onQuote}>
            {t('captureQuote')}
          </Button>
        )}
      </footer>
    </section>
  )
}
