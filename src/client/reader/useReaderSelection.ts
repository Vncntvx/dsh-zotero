import { useEffect, useMemo, useRef, useState } from 'react'
import type { InputActions } from '@deepseek-ai/dsh-client-ui-conversation/client'
import type { TranslateNS } from '@deepseek-ai/dsh-client-ui-slots/client'
import type { ZoteroArtifactTextRegion } from '../../contract.ts'
import { writeClipboard } from '@deepseek-ai/dsh-client-ui-primitives/client'
import { MAX_EXCERPT_PAGES, MAX_EXCERPT_RECTS } from './pdf-excerpt.ts'
import { MAX_PDF_EVIDENCE_QUOTE_CHARS } from './pdf-evidence.ts'
import { composeQuote, insertReaderQuote } from './compose-quote.ts'
import type { PdfQuoteSource, PdfPageRegion } from '../../reader/evidence.ts'
import type { ReaderTabFace } from './reader-face.ts'
import type { PdfSelection, mountPdf } from './pdf-runtime.ts'
import type { ReaderTranslationResult } from './ReaderTranslation.tsx'

type PdfControls = Awaited<ReturnType<typeof mountPdf>>

export function useReaderSelection({
  selection,
  documentRef,
  sessionId,
  tabSignal,
  controls,
  source,
  openParsedPassage,
  readParsedText,
  enabled,
  inputActions,
  title,
  t,
  notify,
}: {
  readonly selection?: PdfSelection
  readonly documentRef: string
  readonly sessionId: Parameters<ReaderTabFace['read']>[0]
  readonly tabSignal: AbortSignal
  readonly controls: { readonly current: PdfControls | null }
  readonly source?: PdfQuoteSource
  readonly openParsedPassage?: ReaderTabFace['openParsedPassage']
  readonly readParsedText?: ReaderTabFace['readParsedText']
  readonly enabled: boolean
  readonly inputActions?: InputActions
  readonly title: string
  readonly t: TranslateNS<'zoteroReader'>
  readonly notify?: ReaderTabFace['notify']
}) {
  const [locating, setLocating] = useState(false)
  const pendingRequest = useRef<AbortController | null>(null)
  const selectionRange = useMemo(
    () =>
      selection &&
      JSON.stringify([
        selection.text,
        selection.pages.map(({ pageIndex, textOffset }) => [pageIndex, textOffset]),
      ]),
    [selection],
  )
  useEffect(() => {
    setLocating(false)
    return () => {
      pendingRequest.current?.abort()
      pendingRequest.current = null
    }
  }, [enabled, openParsedPassage, selectionRange, tabSignal])

  const locateInParsed = async (
    pages: readonly PdfPageRegion[],
    quote?: string,
    signal = tabSignal,
  ) => {
    if (!enabled || !source || !openParsedPassage || signal.aborted) return false
    const text = quote && quote.length <= MAX_PDF_EVIDENCE_QUOTE_CHARS ? quote : undefined
    const region =
      pages.length === 1 ? await controls.current?.artifactSelection(pages[0]!, signal) : undefined
    if (signal.aborted || (!text && !region)) return false
    return await openParsedPassage(sessionId, source, { quote: text, region }, signal)
  }

  const locateSelection = async () => {
    if (!enabled || !selection || pendingRequest.current || tabSignal.aborted) return
    const controller = new AbortController()
    pendingRequest.current = controller
    const signal = AbortSignal.any([tabSignal, controller.signal])
    setLocating(true)
    try {
      const opened = await locateInParsed(selection.pages, selection.text, signal)
      if (!signal.aborted && !opened) notify?.(t('parsedMissing'))
    } catch {
      if (!signal.aborted) notify?.(t('parsedOpenFailed'))
    } finally {
      if (pendingRequest.current === controller) pendingRequest.current = null
      if (!signal.aborted) setLocating(false)
    }
  }

  const readCaptureText = async (pages: readonly PdfPageRegion[], signal: AbortSignal) => {
    const pdf = controls.current
    if (!pdf || !source || !readParsedText) return undefined
    const regions: ZoteroArtifactTextRegion[] = []
    for (const page of pages) {
      const region = await pdf.artifactSelection(page, signal)
      signal.throwIfAborted()
      if (!region?.box) continue
      const [left, top, right, bottom] = region.box
      const box = [Math.ceil(left), Math.ceil(top), Math.floor(right), Math.floor(bottom)] as const
      if (box[0] < box[2] && box[1] < box[3]) regions.push({ pageIndex: page.pageIndex, box })
    }
    if (!regions.length) return undefined
    const result = await readParsedText(sessionId, source, regions, signal)
    return result && { ...result, incomplete: result.incomplete || regions.length !== pages.length }
  }

  const insertSelection = (
    excerpt: PdfSelection,
    action: 'quote' | 'ask' | 'translationQuote',
    options?: { translation?: ReaderTranslationResult },
  ) => {
    if (!inputActions || tabSignal.aborted) return false
    const pages = excerpt.pages.slice(0, MAX_EXCERPT_PAGES)
    const pageListTruncated = pages.length < excerpt.pages.length
    const pageList = `${pages.map(({ pageIndex }) => pageIndex + 1).join(', ')}${pageListTruncated ? ', …' : ''}`
    const withGeometry =
      excerpt.canAnnotate &&
      pages.length > 0 &&
      !pageListTruncated &&
      pages.reduce((count, page) => count + page.rects.length, 0) <= MAX_EXCERPT_RECTS
    const sourceText = pageList
      ? t('quoteSource', { ref: documentRef, pages: pageList })
      : t('quoteDocumentSource', { ref: documentRef })
    const translation = options?.translation
    const provenance = source && {
      ...source,
      sourceType: 'selection',
      precision: withGeometry ? 'region' : pages.length > 0 ? 'page' : 'document',
      ...(pageListTruncated ? { pageListTruncated } : {}),
      ...(excerpt.textTruncated ? { textTruncated: true } : {}),
      ...(translation && {
        translation: { target: translation.target, engine: translation.engine },
      }),
      pages: pages.map(({ pageIndex, pageLabel, rects }) => ({
        pageIndex,
        pageLabel,
        ...(withGeometry ? { rects } : {}),
      })),
    }
    const intent = action === 'ask' ? t('askPrompt') : undefined
    const body =
      translation === undefined
        ? excerpt.text
        : `${excerpt.text}\n\n${t('translationResult')}\n${translation.text}`
    const draft = composeQuote(
      [intent, sourceText, body, excerpt.textTruncated && t('selectionTextTruncated')],
      provenance,
    )
    if (
      !insertReaderQuote(inputActions, draft, {
        label: t(action),
        title: source?.title ?? title,
        ...(pageList ? { detail: t('selectionPages', { pages: pageList }) } : {}),
        body,
      })
    ) {
      notify?.(t('quoteFailed'))
      return false
    }
    notify?.(t('quoteBatchAdded'), 'success')
    return true
  }

  const copySelection = async (excerpt: PdfSelection) => {
    try {
      const copied = await writeClipboard(excerpt.text)
      if (tabSignal.aborted) return
      if (copied) notify?.(t('copied'), 'success')
      else notify?.(t('copyFailed'))
    } catch {
      if (!tabSignal.aborted) notify?.(t('copyFailed'))
    }
  }

  return {
    locating,
    locateInParsed,
    locateSelection,
    readCaptureText,
    insertSelection,
    copySelection,
  }
}
