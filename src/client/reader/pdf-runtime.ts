import {
  AnnotationEditorType,
  AnnotationMode,
  getDocument,
  PasswordResponses,
  PDFDataRangeTransport,
  PDFWorker,
} from 'pdfjs-dist'
import {
  EventBus,
  FindState,
  PDFLinkService,
  PDFViewer,
  PDFFindController,
} from 'pdfjs-dist/web/pdf_viewer.mjs'
import type { ReadingState } from '../../reader/reading-state.ts'
import type { ZoteroAnnotationRowView } from '../../contract.ts'
import type { PDFPageView } from 'pdfjs-dist/types/web/pdf_page_view.d.ts'
import type {
  PdfAnnotationSelectionPage,
  PdfArtifactRegion,
  PdfEvidenceQuote,
  PdfPageRegion,
  PdfRect,
} from '../../reader/evidence.ts'
import { raceWithSignal } from '../../race-signal.ts'
import { bytesToHex } from '../../sha256-hex.ts'
import { binaryAssets, stylesheet, workerSource } from 'reader-pdf-assets'
import { PDF_CHUNK_BYTES, type PdfFile } from './pdf-file.ts'
import { annotationColorOf } from './annotation-color.ts'
import { capturePdfRegion } from './pdf-capture.ts'
import {
  locatePdfQuote,
  pdfQuoteRects,
  pdfTextRect,
  type PdfEvidenceMatch,
  type PdfQuoteOccurrence,
  type PdfQuoteSegment,
} from './pdf-evidence.ts'
import { excerptPrefix, MAX_EXCERPT_TEXT, readPdfExcerpt } from './pdf-excerpt.ts'
import { detectPdfOutline, type PdfOutlineTextPage } from './pdf-outline-detection.ts'
import { renderedOffset } from './rendered-range.ts'

const MAX_SELECTION_RECTS_PER_PAGE = 1_024

type PdfAssetKind = 'cMapUrl' | 'standardFontDataUrl' | 'wasmUrl'
type PdfAssetMap = Readonly<Record<PdfAssetKind, Readonly<Record<string, string>>>>

/** Serve PDF.js cmaps, standard fonts, and wasm from assets inlined into the chunk. */
function createPdfBinaryDataFactory(assets: PdfAssetMap) {
  return class {
    fetch({ kind, filename }: { kind: PdfAssetKind; filename: string }): Promise<Uint8Array> {
      return Promise.resolve().then(() => {
        const encoded = Object.hasOwn(assets[kind], filename) ? assets[kind][filename] : undefined
        if (encoded === undefined)
          throw new Error(`PDF.js asset is not bundled: ${kind}/${filename}`)
        return Uint8Array.from(atob(encoded), (character) => character.charCodeAt(0))
      })
    }
  }
}

type PdfPosition = Pick<ReadingState, 'pageIndex' | 'pageOffset' | 'zoom' | 'fitMode' | 'rotation'>

export interface PdfOutline {
  readonly id: string
  readonly title: string
  readonly destination: string | unknown[] | null
  readonly pageIndex?: number
  readonly generated?: boolean
  readonly children: readonly PdfOutline[]
}

const MAX_OUTLINE_SCAN_PAGES = 120
const MAX_OUTLINE_TEXT_ITEMS_PER_PAGE = 3_000

async function detectedOutline(
  pdf: Awaited<ReturnType<typeof getDocument>['promise']>,
  signal: AbortSignal,
): Promise<readonly PdfOutline[]> {
  const pages: PdfOutlineTextPage[] = []
  const pageCount = Math.min(pdf.numPages, MAX_OUTLINE_SCAN_PAGES)
  for (let number = 1; number <= pageCount; number++) {
    signal.throwIfAborted()
    const page = await raceWithSignal(pdf.getPage(number), signal)
    const content = await raceWithSignal(page.getTextContent(), signal)
    const lines: { text: string; fontSize: number; fontName: string }[] = []
    let line = ''
    let baseline: number | undefined
    let fontSize = 0
    let fontName = ''
    const finishLine = () => {
      if (line.trim()) lines.push({ text: line.trim(), fontSize, fontName })
      line = ''
      baseline = undefined
      fontSize = 0
      fontName = ''
    }
    for (const item of content.items.slice(0, MAX_OUTLINE_TEXT_ITEMS_PER_PAGE)) {
      if (!('str' in item)) continue
      const y = item.transform[5]!
      const size = Math.abs(item.transform[3]!)
      if (baseline !== undefined && Math.abs(y - baseline) > Math.max(2, size * 0.22)) finishLine()
      if (line && !line.endsWith(' ') && item.str && !/^[,.;:!?)]/.test(item.str)) line += ' '
      line += item.str
      baseline ??= y
      fontSize = Math.max(fontSize, size)
      if (item.fontName) fontName = item.fontName
      if (item.hasEOL) finishLine()
    }
    finishLine()
    pages.push({ pageIndex: number - 1, lines })
  }
  const detected = detectPdfOutline(pages)
  const roots: {
    id: string
    title: string
    destination: null
    pageIndex: number
    generated: true
    children: PdfOutline[]
    number?: string
  }[] = []
  const parents: { level: number; number?: string; entry: (typeof roots)[number] }[] = []
  for (const item of detected) {
    const entry = {
      id: item.id,
      title: item.title,
      destination: null,
      pageIndex: item.pageIndex,
      generated: true as const,
      children: [] as PdfOutline[],
      ...(item.number ? { number: item.number } : {}),
    }
    while (parents.length) {
      const parent = parents.at(-1)!
      if (
        parent.level < item.level &&
        item.number !== undefined &&
        parent.number !== undefined &&
        item.number.startsWith(`${parent.number}.`)
      )
        break
      parents.pop()
    }
    const parent = parents.at(-1)
    if (parent) parent.entry.children.push(entry)
    else roots.push(entry)
    parents.push({ level: item.level, number: item.number, entry })
  }
  return roots
}

async function outlinePageIndex(
  destination: PdfOutline['destination'],
  pdf: Awaited<ReturnType<typeof getDocument>['promise']>,
) {
  if (!destination) return undefined
  try {
    const explicit =
      typeof destination === 'string' ? await pdf.getDestination(destination) : destination
    if (!Array.isArray(explicit)) return undefined
    const page = explicit[0]
    if (typeof page === 'number') return Number.isInteger(page) && page >= 0 ? page : undefined
    return await pdf.getPageIndex(page as Parameters<typeof pdf.getPageIndex>[0])
  } catch {
    return undefined
  }
}

async function outlineTree(
  items: readonly { title: string; dest: string | unknown[] | null; items?: unknown }[],
  pdf: Awaited<ReturnType<typeof getDocument>['promise']>,
  path: readonly number[] = [],
  depth = 0,
): Promise<readonly PdfOutline[]> {
  if (depth >= 20) return []
  return await Promise.all(
    items.map(async ({ title, dest, items: children }, index) => ({
      id: [...path, index].join('.'),
      title,
      destination: dest,
      pageIndex: await outlinePageIndex(dest, pdf),
      children: Array.isArray(children)
        ? await outlineTree(
            children as Parameters<typeof outlineTree>[0],
            pdf,
            [...path, index],
            depth + 1,
          )
        : [],
    })),
  )
}

function outlineAtPage(items: readonly PdfOutline[], pageIndex: number): PdfOutline | undefined {
  let active: PdfOutline | undefined
  for (const item of items) {
    if (
      item.pageIndex !== undefined &&
      item.pageIndex <= pageIndex &&
      (active?.pageIndex === undefined || item.pageIndex >= active.pageIndex)
    )
      active = item
    const child = outlineAtPage(item.children, pageIndex)
    if (
      child?.pageIndex !== undefined &&
      (active?.pageIndex === undefined || child.pageIndex >= active.pageIndex)
    )
      active = child
  }
  return active
}

interface PdfPreferences {
  restore: (fingerprint: string, userNavigated: boolean) => PdfPosition | undefined
  /** Fit mode for a document without a saved position; defaults to fit-width. */
  defaultFitMode?: 'width' | 'page'
  onPosition: (position: PdfPosition) => void
}

export interface PdfView {
  readonly page: number
  readonly count: number
  readonly label?: string
  readonly fingerprint?: string
  readonly sectionId?: string
  readonly sectionTitle?: string
}

export interface PdfFindStatus {
  readonly state?: 'pending' | 'found' | 'not-found' | 'wrapped'
  readonly current: number
  readonly total: number
}

export interface PdfSelection {
  readonly text: string
  readonly pages: readonly PdfAnnotationSelectionPage[]
  readonly canAnnotate: boolean
  readonly textTruncated?: boolean
  /**
   * The selection starts in the lower part of the pane, where a bar pinned to
   * the bottom edge would sit on top of what was just selected.
   */
  readonly nearBottom?: boolean
  readonly sourceIdentity?: {
    readonly absolutePath: string
    readonly version: string
    readonly length: number
  }
}

export interface PdfPasswordRequest {
  readonly incorrect: boolean
  readonly submit: (password: string) => void
}

type PdfVerifiedLocation = {
  readonly kind: 'region' | 'page'
  readonly pageIndex: number
  readonly endPageIndex?: number
}

export type PdfEvidenceLocation =
  | Extract<PdfEvidenceMatch, { kind: 'missing' | 'incomplete' }>
  | PdfVerifiedLocation
  | {
      readonly kind: 'ambiguous'
      readonly occurrences: readonly PdfQuoteOccurrence[]
      readonly select: (
        occurrence: PdfQuoteOccurrence,
        selection: AbortSignal,
      ) => Promise<PdfVerifiedLocation>
    }

interface PdfInteractions {
  readonly onPassword?: (request: PdfPasswordRequest) => void
  readonly onSelection?: (selection: PdfSelection | undefined) => void
  readonly onAnnotationPick?: (refs: readonly string[]) => void
  readonly onFindStatus?: (status: PdfFindStatus) => void
  readonly onPageFailure?: (pageNumber: number, error: unknown) => void
  readonly onFailure?: (reason: unknown) => void
}

export async function mountPdf(
  host: HTMLElement,
  data: Uint8Array<ArrayBuffer> | PdfFile,
  signal: AbortSignal,
  onPage: (view: PdfView) => void,
  preferences?: PdfPreferences,
  {
    onPassword,
    onSelection,
    onAnnotationPick,
    onFindStatus,
    onPageFailure,
    onFailure,
  }: PdfInteractions = {},
) {
  signal.throwIfAborted()
  const root = host.shadowRoot ?? host.attachShadow({ mode: 'open' })
  const style = document.createElement('style')
  style.textContent = stylesheet
  const container = document.createElement('div')
  container.style.cssText = 'position:absolute;inset:0;overflow:auto'
  container.tabIndex = 0
  const pages = document.createElement('div')
  pages.className = 'pdfViewer'
  container.append(pages)
  root.replaceChildren(style, container)

  const workerUrl = URL.createObjectURL(new Blob([workerSource], { type: 'text/javascript' }))
  const lifetime = new AbortController()
  let worker: Worker | undefined
  let bridge: PDFWorker | undefined
  let task: ReturnType<typeof getDocument> | undefined
  let detachViewer: (() => void) | undefined
  let stopRefit: (() => void) | undefined
  let rejectFailure!: (reason: unknown) => void
  const failed = new Promise<never>((_, reject) => {
    rejectFailure = reject
  })
  let mounted = false
  const reportFailure = (error: unknown) => {
    if (lifetime.signal.aborted) return
    rejectFailure(error)
    if (mounted) {
      void dispose()
      onFailure?.(error)
    }
  }
  const workerFailed = () => reportFailure(new Error('PDF.js worker failed'))
  let disposal: Promise<void> | undefined
  const dispose = () => {
    if (disposal) return disposal
    lifetime.abort()
    signal.removeEventListener('abort', dispose)
    rejectFailure(signal.reason)
    try {
      stopRefit?.()
      detachViewer?.()
    } finally {
      container.remove()
      style.remove()
      const destroy = task?.destroy()
      disposal = new Promise<void>((resolve) => {
        const timeout = setTimeout(resolve, 1000)
        void (destroy ?? Promise.resolve())
          .then(resolve, resolve)
          .finally(() => clearTimeout(timeout))
      }).finally(() => {
        bridge?.destroy()
        worker?.terminate()
        URL.revokeObjectURL(workerUrl)
      })
    }
    return disposal
  }
  signal.addEventListener('abort', dispose, { once: true })
  // Observe cancellation even if the native Worker constructor fails first.
  void failed.catch(() => undefined)
  try {
    const ranged = !(data instanceof Uint8Array)
    const sourceIdentity =
      data instanceof Uint8Array ? undefined : { ...data.identity, length: data.length }
    // Byte injection is used by the standalone PDF.js smoke fixture.
    const digest = ranged
      ? data.digest(lifetime.signal).then((fingerprint) => {
          if (!/^sha256:[a-f0-9]{64}$/.test(fingerprint))
            throw new Error('The PDF fingerprint is invalid')
          return fingerprint
        })
      : globalThis.crypto?.subtle?.digest('SHA-256', data).then(
          (bytes) => `sha256:${bytesToHex(new Uint8Array(bytes))}`,
          () => undefined,
        )
    void digest?.catch((error: unknown) => {
      if (lifetime.signal.aborted) return
      const code =
        typeof error === 'object' && error !== null && 'code' in error
          ? String(error.code)
          : undefined
      if (
        !ranged ||
        code === 'zotero/file-unreadable' ||
        code === 'remote-access/denied' ||
        (error instanceof Error && error.message === 'The PDF fingerprint is invalid')
      )
        reportFailure(error)
    })
    const range = ranged ? new PDFDataRangeTransport(data.length, data.initialData) : undefined
    if (range !== undefined) {
      const file = data as PdfFile
      const cancelled = new AbortController()
      const rangeSignal = AbortSignal.any([cancelled.signal, lifetime.signal])
      range.requestDataRange = (begin, end) => {
        void file
          .read(begin, end, rangeSignal)
          .then((bytes) => {
            if (!rangeSignal.aborted) range.onDataRange(begin, bytes)
          })
          .catch((error: unknown) => {
            if (!rangeSignal.aborted) reportFailure(error)
          })
      }
      range.abort = () => cancelled.abort()
    }
    worker = new Worker(workerUrl, { type: 'module', name: 'zotero-reader' })
    worker.addEventListener('error', workerFailed, { signal: lifetime.signal })
    worker.addEventListener('messageerror', workerFailed, { signal: lifetime.signal })
    bridge = PDFWorker.create({ port: worker })
    task = getDocument({
      ...(range === undefined
        ? { data: data as Uint8Array<ArrayBuffer> }
        : {
            range,
            rangeChunkSize: PDF_CHUNK_BYTES,
            disableAutoFetch: true,
            disableStream: true,
          }),
      worker: bridge,
      cMapPacked: true,
      BinaryDataFactory: createPdfBinaryDataFactory(binaryAssets as PdfAssetMap),
      enableXfa: false,
      useWorkerFetch: false,
      stopAtErrors: true,
    })
    if (onPassword) {
      task.onPassword = (update: (password: string) => void, reason: number) => {
        if (lifetime.signal.aborted) return
        let submitted = false
        onPassword({
          incorrect: reason === PasswordResponses.INCORRECT_PASSWORD,
          submit(password) {
            if (submitted || lifetime.signal.aborted) return
            submitted = true
            update(password)
          },
        })
      }
    }
    const pdf = await Promise.race([task.promise, failed])
    const labels = await Promise.race([pdf.getPageLabels(), failed])
    signal.throwIfAborted()
    let outline: readonly PdfOutline[] = []
    const outlineReady = pdf.getOutline().then(async (items) => {
      outline = await outlineTree(items ?? [], pdf)
      return outline
    })
    void outlineReady.catch(() => undefined)
    let generatedOutline: Promise<readonly PdfOutline[]> | undefined
    const eventBus = new EventBus()
    const linkService = new PDFLinkService({ eventBus, ignoreDestinationZoom: true })
    linkService.externalLinkEnabled = false
    let searchDocument: object | undefined
    const findController = new (class extends PDFFindController {
      override setDocument(document: typeof pdf | null) {
        // Keep the current find controller when the viewer rebinds the PDF after
        // its first render, preserving any search started before that render.
        if (document === pdf && searchDocument) return
        // The declaration omits `null`, which PDF.js uses to clear the document.
        super.setDocument(document!)
      }
    })({ eventBus, linkService })
    const startSearch = () => {
      if (searchDocument) return
      searchDocument = { getPage: pdf.getPage.bind(pdf) }
      findController.setDocument(searchDocument as typeof pdf)
    }
    const reportFindStatus = (event: {
      readonly matchesCount: { readonly current: number; readonly total: number }
      readonly state?: number
    }) => {
      onFindStatus?.({
        ...(event.state === undefined
          ? {}
          : {
              state:
                event.state === FindState.PENDING
                  ? 'pending'
                  : event.state === FindState.NOT_FOUND
                    ? 'not-found'
                    : event.state === FindState.WRAPPED
                      ? 'wrapped'
                      : 'found',
            }),
        current: event.matchesCount.current,
        total: event.matchesCount.total,
      })
    }
    eventBus.on('updatefindcontrolstate', reportFindStatus, { signal: lifetime.signal })
    eventBus.on('updatefindmatchescount', reportFindStatus, { signal: lifetime.signal })
    // The pinned viewer implements abortSignal even though its declaration omits it.
    const options = {
      container,
      viewer: pages,
      eventBus,
      linkService,
      findController,
      abortSignal: lifetime.signal,
      annotationEditorMode: AnnotationEditorType.DISABLE,
      annotationMode: AnnotationMode.ENABLE,
      enableAutoLinking: false,
      maxCanvasPixels: 16_777_216,
      // The viewer's canvas selection renderer reads `document.getSelection()`,
      // which retargets to the shadow host: it paints nothing, while its
      // `selectionRendering` class turns the native highlight transparent, so the
      // reader showed no selection at all. Native `::selection` works here.
      enableSelectionRendering: false,
    }
    const viewer = new PDFViewer(options)
    let fingerprint = ranged
      ? undefined
      : ((await Promise.race([digest, failed])) ??
        `pdfjs:${pdf.fingerprints.filter(Boolean).join(':')}`)
    let userNavigated = false
    let navigationRevision = 0
    const markNavigation = () => {
      navigationRevision += 1
      if (fingerprint === undefined) userNavigated = true
    }
    for (const event of ['pointerdown', 'wheel', 'keydown', 'touchstart'])
      container.addEventListener(event, markNavigation, { signal: lifetime.signal, passive: true })
    let zoomMode: 'fit-width' | 'fit-page' | 'manual' =
      preferences?.defaultFitMode === 'page' ? 'fit-page' : 'fit-width'
    let widestPage = 0
    let tallestPage = 0
    const measurePage = (index: number) => {
      const page = viewer.getPageView(index) as PDFPageView | undefined
      if (!page?.pdfPage) return
      const sideways = viewer.pagesRotation % 180 !== 0
      const width = (sideways ? page.height : page.width) / page.scale
      const height = (sideways ? page.width : page.height) / page.scale
      widestPage = Math.max(widestPage, width)
      tallestPage = Math.max(tallestPage, height)
    }
    const applyFit = () => {
      if (zoomMode === 'manual' || !widestPage || !tallestPage) return
      const { clientWidth, clientHeight } = container
      if (clientWidth <= 40 || clientHeight <= 5) return
      const sideways = viewer.pagesRotation % 180 !== 0
      // PDF.js uses one zoom for all pages. Fit the largest dimensions so
      // a wider page elsewhere in the scroll area cannot overflow the pane.
      const widthScale = (clientWidth - 40) / (sideways ? tallestPage : widestPage)
      const heightScale = (clientHeight - 5) / (sideways ? widestPage : tallestPage)
      const scale = zoomMode === 'fit-page' ? Math.min(widthScale, heightScale) : widthScale
      if (Math.abs(viewer.currentScale - scale) > 0.0001) {
        const page = (viewer.getPageView(viewer.currentPageNumber - 1) as PDFPageView | undefined)
          ?.div
        const viewportTop = container.getBoundingClientRect().top
        const before = page?.getBoundingClientRect()
        viewer.currentScaleValue = String(scale)
        if (page && before && before.height > 0) {
          const after = page.getBoundingClientRect()
          const fraction = (viewportTop - before.top) / before.height
          container.scrollTop += after.top - viewportTop + fraction * after.height
        }
      }
      if (container.scrollLeft) container.scrollLeft = 0
    }
    let refitFrame = 0
    const refit = () => {
      cancelAnimationFrame(refitFrame)
      refitFrame = requestAnimationFrame(applyFit)
    }
    const resized = typeof ResizeObserver === 'function' ? new ResizeObserver(refit) : undefined
    resized?.observe(container)
    stopRefit = () => {
      resized?.disconnect()
      cancelAnimationFrame(refitFrame)
    }
    // PDFViewer uses null to cancel every page task and reset the view.
    detachViewer = () => viewer.setDocument(null!)
    const updatePage = () => {
      const section = outlineAtPage(outline, viewer.currentPageNumber - 1)
      onPage({
        page: viewer.currentPageNumber,
        count: pdf.numPages,
        fingerprint,
        label: labels?.[viewer.currentPageNumber - 1],
        ...(section ? { sectionId: section.id, sectionTitle: section.title } : {}),
      })
    }
    let initialize!: () => void
    const initialized = new Promise<void>((resolve) => {
      initialize = resolve
    })
    const goTo = (page: number) => {
      if (Number.isInteger(page) && page >= 1 && page <= pdf.numPages)
        viewer.currentPageNumber = page
    }
    const zoom = (factor: number, origin?: number[]) => {
      markNavigation()
      zoomMode = 'manual'
      const scale = Math.min(4, Math.max(0.25, viewer.currentScale * factor))
      viewer.updateScale({ scaleFactor: scale / viewer.currentScale, origin })
    }
    container.addEventListener(
      'wheel',
      (event) => {
        if (!event.ctrlKey && !event.metaKey) return
        event.preventDefault()
        const factor = Math.exp(Math.max(-0.35, Math.min(0.35, -event.deltaY / 400)))
        zoom(factor, [event.clientX, event.clientY])
      },
      { passive: false, signal: lifetime.signal },
    )
    container.addEventListener(
      'keydown',
      (event) => {
        if (
          event.ctrlKey ||
          event.metaKey ||
          event.altKey ||
          event.defaultPrevented ||
          (event.target instanceof HTMLInputElement && event.target.type !== 'range') ||
          event.target instanceof HTMLTextAreaElement ||
          (event.target instanceof HTMLElement && event.target.isContentEditable)
        )
          return
        if (event.key === '+' || event.key === '-') zoom(event.key === '+' ? 1.2 : 1 / 1.2)
        else if (event.key === 'Home' || event.key === 'End')
          goTo(event.key === 'Home' ? 1 : pdf.numPages)
        else return
        event.preventDefault()
      },
      { signal: lifetime.signal },
    )
    const pageElement = (page: number) =>
      pages.querySelector<HTMLElement>(`.page[data-page-number="${page}"]`)
    const selectedEndpoints = () => {
      const selection =
        (root as ShadowRoot & { getSelection?: () => Selection | null }).getSelection?.() ??
        document.getSelection()
      if (!selection?.rangeCount) return undefined
      // WebKit can report a collapsed document selection when its endpoints
      // have been retargeted to the same shadow host.
      const endpoints =
        selection.getComposedRanges?.({ shadowRoots: [root] })[0] ?? selection.getRangeAt(0)
      if (
        (endpoints.startContainer === endpoints.endContainer &&
          endpoints.startOffset === endpoints.endOffset) ||
        !root.contains(endpoints.startContainer) ||
        !root.contains(endpoints.endContainer)
      )
        return undefined
      return endpoints
    }
    let lastSelection: string | undefined
    function reportSelection() {
      const endpoints = selectedEndpoints()
      if (!onSelection) return
      if (!endpoints) {
        if (lastSelection) onSelection(undefined)
        lastSelection = undefined
        return
      }
      const range = document.createRange()
      range.setStart(endpoints.startContainer, endpoints.startOffset)
      range.setEnd(endpoints.endContainer, endpoints.endOffset)
      const textPageOf = (node: Node) => {
        const element = node instanceof Element ? node : node.parentElement
        return Number(
          element?.closest('.textLayer')?.closest<HTMLElement>('.page')?.dataset.pageNumber,
        )
      }
      const firstPage = textPageOf(range.startContainer)
      const lastPage = textPageOf(range.endContainer)
      let complete = Number.isInteger(firstPage) && Number.isInteger(lastPage)
      let textTruncated = false
      const selectedPages: PdfAnnotationSelectionPage[] = []
      // Where the first selected line sits in the pane, so the caller can move
      // the selection's actions to the other edge instead of covering it.
      let anchorTop: number | undefined
      for (const layer of pages.querySelectorAll<HTMLElement>('.page[data-loaded] .textLayer')) {
        if (!range.intersectsNode(layer)) continue
        const parent = layer.closest<HTMLElement>('.page[data-page-number]')
        const pageIndex = Number(parent?.dataset.pageNumber) - 1
        const page = viewer.getPageView(pageIndex) as PDFPageView | undefined
        if (!page?.pdfPage) continue
        const segment = range.cloneRange()
        if (!layer.contains(segment.startContainer)) segment.setStart(layer, 0)
        if (!layer.contains(segment.endContainer)) segment.setEnd(layer, layer.childNodes.length)
        const frame = layer.getBoundingClientRect()
        const { viewport } = page
        const rects: PdfRect[] = []
        const textParts: string[] = []
        const walker = document.createTreeWalker(
          layer,
          NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT,
          {
            acceptNode: (node) =>
              node instanceof Text || node instanceof HTMLBRElement
                ? NodeFilter.FILTER_ACCEPT
                : NodeFilter.FILTER_SKIP,
          },
        )
        const fragment = document.createRange()
        for (let node = walker.nextNode(); node; node = walker.nextNode()) {
          if (!segment.intersectsNode(node)) continue
          if (!(node instanceof Text)) {
            textParts.push('\n')
            continue
          }
          const start = node === segment.startContainer ? segment.startOffset : 0
          const end = node === segment.endContainer ? segment.endOffset : node.length
          if (end <= start) continue
          const text = node.data.slice(start, end)
          textParts.push(text)
          if (!text.trim()) continue
          fragment.setStart(node, start)
          fragment.setEnd(node, end)
          let placed = false
          for (const rect of fragment.getClientRects()) {
            if (rects.length >= MAX_SELECTION_RECTS_PER_PAGE) break
            const mapped = pdfTextRect(rect, frame, viewport)
            if (!mapped) continue
            anchorTop ??= rect.top
            rects.push(mapped)
            placed = true
          }
          if (!placed) complete = false
        }
        const text = textParts.join('').trim()
        if (!text) continue
        if (text.length > MAX_EXCERPT_TEXT) textTruncated = true
        if (textTruncated || !rects.length || rects.length === MAX_SELECTION_RECTS_PER_PAGE)
          complete = false
        const textOffset = renderedOffset(layer, segment.startContainer, segment.startOffset)
        if (textOffset === undefined) continue
        selectedPages.push({
          pageIndex,
          rects,
          text: excerptPrefix(text, MAX_EXCERPT_TEXT),
          pageLabel: labels?.[pageIndex] || String(pageIndex + 1),
          textOffset: Math.min(textOffset, 999999),
          top:
            rects.length === 0
              ? 0
              : Math.min(
                  99999,
                  Math.max(
                    0,
                    Math.floor(
                      page.pdfPage.view[3]! -
                        Math.max(...rects.map((rect) => rect.y + rect.height)),
                    ),
                  ),
                ),
        })
      }
      const text = selectedPages.map((page) => page.text).join('\n')
      // jsdom reports a zero-height pane, so the flip only ever engages on a
      // real pane; the browser smoke covers it.
      const pane = container.getBoundingClientRect()
      const nearBottom =
        anchorTop !== undefined && pane.height > 0 && anchorTop - pane.top > pane.height * 0.6
      textTruncated ||= text.length > MAX_EXCERPT_TEXT
      const selected: PdfSelection | undefined = text
        ? {
            text: excerptPrefix(text, MAX_EXCERPT_TEXT),
            pages: selectedPages,
            ...(textTruncated ? { textTruncated: true } : {}),
            canAnnotate:
              complete && selectedPages.length === lastPage - firstPage + 1 && !textTruncated,
            nearBottom,
            ...(sourceIdentity ? { sourceIdentity } : {}),
          }
        : undefined
      const signature = selected && JSON.stringify(selected)
      if (lastSelection === signature) return
      lastSelection = signature
      onSelection(selected)
    }
    if (onSelection) {
      const options = { signal: lifetime.signal }
      let frame: number | undefined
      const schedule = () => {
        if (frame !== undefined) return
        frame = requestAnimationFrame(() => {
          frame = undefined
          reportSelection()
        })
      }
      document.addEventListener('selectionchange', schedule, options)
      container.addEventListener('pointerup', schedule, options)
      container.addEventListener('keyup', schedule, options)
      lifetime.signal.addEventListener(
        'abort',
        () => {
          if (frame !== undefined) cancelAnimationFrame(frame)
        },
        { once: true },
      )
    }
    if (onAnnotationPick) {
      container.addEventListener(
        'click',
        (event) => {
          const { target, clientX, clientY } = event
          if (!(target instanceof Element) || target.closest('a, button, input, textarea, select'))
            return
          if (selectedEndpoints()) return
          const page = target.closest('.page')
          if (!page) return
          const refs = new Set<string>()
          for (const mark of page.querySelectorAll<HTMLElement>(
            '.zoteroAnnotations [data-annotation]',
          )) {
            const { left, top, right, bottom } = mark.getBoundingClientRect()
            if (clientX >= left && clientX < right && clientY >= top && clientY < bottom)
              refs.add(mark.dataset.annotation!)
          }
          if (refs.size) onAnnotationPick([...refs])
        },
        { signal: lifetime.signal },
      )
    }
    let annotations = new Map<number, ZoteroAnnotationRowView[]>()
    let annotationPages = new Map<string, number>()
    let selectedAnnotation: string | undefined
    let evidence: PdfPageRegion | undefined
    let quoteEvidence: ReadonlyMap<number, PdfQuoteSegment> | undefined
    // Both layers take their chrome from the shadow theme block that the PDF
    // chunk build appends, so only geometry is set here.
    const paintAnnotations = (pageNumber: number) => {
      const view = viewer.getPageView(pageNumber - 1) as PDFPageView | undefined
      if (!view?.pdfPage) return
      view.div.querySelector('.zoteroAnnotations')?.remove()
      const layer = document.createElement('div')
      layer.className = 'zoteroAnnotations'
      layer.setAttribute('aria-hidden', 'true')
      const { viewport } = view
      for (const annotation of annotations.get(pageNumber - 1) ?? []) {
        if (!annotation.position) continue
        const { type } = annotation
        if (type !== 'highlight' && type !== 'underline') continue
        let showComment = Boolean(annotation.comment?.trim())
        for (const { x, y, width, height } of annotation.position.rects) {
          const [x1, y1] = viewport.convertToViewportPoint(x, y) as [number, number]
          const [x2, y2] = viewport.convertToViewportPoint(x + width, y + height) as [
            number,
            number,
          ]
          const left = Math.max(0, Math.min(x1, x2))
          const top = Math.max(0, Math.min(y1, y2))
          const right = Math.min(viewport.width, Math.max(x1, x2))
          const bottom = Math.min(viewport.height, Math.max(y1, y2))
          if (right <= left || bottom <= top) continue
          const mark = document.createElement('span')
          mark.dataset.annotation = annotation.ref
          if (annotation.ref === selectedAnnotation) mark.className = 'zoteroAnnotationSelected'
          Object.assign(mark.style, {
            position: 'absolute',
            left: `${(100 * left) / viewport.width}%`,
            top: `${(100 * top) / viewport.height}%`,
            width: `${(100 * (right - left)) / viewport.width}%`,
            height: `${(100 * (bottom - top)) / viewport.height}%`,
          })
          const paint = annotationColorOf(annotation.color)
          if (type === 'highlight') {
            mark.style.backgroundColor = paint
            mark.style.opacity = '.35'
          } else {
            const onSide = viewport.rotation % 180 === 90
            const border = `2px solid ${paint}`
            if (onSide && viewport.rotation === 90) mark.style.borderLeft = border
            else if (onSide) mark.style.borderRight = border
            else if (viewport.rotation === 180) mark.style.borderTop = border
            else mark.style.borderBottom = border
          }
          layer.append(mark)
          if (showComment) {
            const indicator = document.createElement('span')
            indicator.className = 'zoteroAnnotationComment'
            indicator.dataset.annotation = annotation.ref
            indicator.style.left = `${(100 * right) / viewport.width}%`
            indicator.style.top = mark.style.top
            layer.append(indicator)
            showComment = false
          }
        }
      }
      if (layer.hasChildNodes()) view.div.append(layer)
    }
    const repaintOverlays = () => {
      for (const page of pages.querySelectorAll<HTMLElement>('.page[data-loaded]'))
        paintOverlays(Number(page.dataset.pageNumber))
    }
    function paintEvidence(pageNumber: number) {
      const view = viewer.getPageView(pageNumber - 1) as PDFPageView | undefined
      if (!view?.pdfPage) return
      view.div.querySelector('.zoteroEvidence')?.remove()
      const segment = quoteEvidence?.get(pageNumber - 1)
      const textLayer = segment && evidenceTextLayer(pageNumber)
      const rects =
        segment && textLayer
          ? pdfQuoteRects(textLayer, view.viewport, segment.text, segment.offset)
          : evidence?.pageIndex === pageNumber - 1
            ? evidence.rects
            : undefined
      if (!rects?.length) return
      const layer = document.createElement('div')
      layer.className = 'zoteroEvidence'
      layer.setAttribute('aria-hidden', 'true')
      const { viewport } = view
      for (const { x, y, width, height } of rects) {
        const [x1, y1] = viewport.convertToViewportPoint(x, y) as [number, number]
        const [x2, y2] = viewport.convertToViewportPoint(x + width, y + height) as [number, number]
        const left = Math.max(0, Math.min(x1, x2))
        const top = Math.max(0, Math.min(y1, y2))
        const right = Math.min(viewport.width, Math.max(x1, x2))
        const bottom = Math.min(viewport.height, Math.max(y1, y2))
        if (right <= left || bottom <= top) continue
        const mark = document.createElement('span')
        mark.className = 'zoteroEvidenceRegion'
        Object.assign(mark.style, {
          position: 'absolute',
          left: `${(100 * left) / viewport.width}%`,
          top: `${(100 * top) / viewport.height}%`,
          width: `${(100 * (right - left)) / viewport.width}%`,
          height: `${(100 * (bottom - top)) / viewport.height}%`,
        })
        layer.append(mark)
      }
      if (layer.hasChildNodes()) view.div.append(layer)
    }
    function paintOverlays(pageNumber: number) {
      paintAnnotations(pageNumber)
      paintEvidence(pageNumber)
    }
    const evidenceTextLayer = (pageNumber: number) =>
      pageElement(pageNumber)?.querySelector<HTMLElement>('.textLayer:not([hidden])')
    eventBus.on(
      'textlayerrendered',
      ({ pageNumber }: { pageNumber: number }) => paintEvidence(pageNumber),
      { signal: lifetime.signal },
    )
    async function locateEvidence(
      { quote }: PdfEvidenceQuote,
      request: AbortSignal,
    ): Promise<PdfEvidenceLocation> {
      const signal = AbortSignal.any([request, lifetime.signal])
      const navigationAtStart = navigationRevision
      const match = await locatePdfQuote(pdf, quote, signal)
      signal.throwIfAborted()
      if (match.kind === 'ambiguous')
        return {
          ...match,
          select: (occurrence, selection) =>
            showOccurrence(
              occurrence,
              quote,
              AbortSignal.any([signal, selection]),
              navigationRevision,
            ),
        }
      if (match.kind === 'unique') return showOccurrence(match, quote, signal, navigationAtStart)
      return match
    }
    async function showOccurrence(
      { pageIndex, endPageIndex, offset, segments }: PdfQuoteOccurrence,
      quote: string,
      signal: AbortSignal,
      navigationAtStart: number,
    ): Promise<PdfVerifiedLocation> {
      signal.throwIfAborted()
      if (navigationRevision !== navigationAtStart) return { kind: 'page', pageIndex, endPageIndex }
      const pageNumber = pageIndex + 1
      goTo(pageNumber)
      if (!evidenceTextLayer(pageNumber)) {
        const listener = new AbortController()
        let timer: number | undefined
        try {
          await raceWithSignal(
            new Promise<void>((resolve) => {
              eventBus.on(
                'textlayerrendered',
                (event: { pageNumber: number }) => {
                  if (event.pageNumber === pageNumber) resolve()
                },
                { signal: listener.signal },
              )
              timer = window.setTimeout(resolve, 2_000)
            }),
            signal,
          )
        } finally {
          window.clearTimeout(timer)
          listener.abort()
        }
      }
      signal.throwIfAborted()
      if (navigationRevision !== navigationAtStart) return { kind: 'page', pageIndex, endPageIndex }
      const view = viewer.getPageView(pageIndex) as PDFPageView | undefined
      evidence = undefined
      quoteEvidence = new Map(
        (segments ?? [{ pageIndex, offset, text: quote }]).map((segment) => [
          segment.pageIndex,
          segment,
        ]),
      )
      repaintOverlays()
      const mark = view?.div.querySelector('.zoteroEvidenceRegion')
      if (view && mark && viewer.currentPageNumber === pageNumber) {
        const pane = container.getBoundingClientRect()
        const pageTop = view.div.getBoundingClientRect().top
        const markTop = mark.getBoundingClientRect().top
        container.scrollTop += Math.max(pageTop, markTop - pane.height / 3) - pane.top
      }
      return { kind: mark ? 'region' : 'page', pageIndex, ...(segments && { endPageIndex }) }
    }
    async function artifactViewport(pageIndex: number, request: AbortSignal) {
      if (!Number.isInteger(pageIndex) || pageIndex < 0 || pageIndex >= pdf.numPages) return
      const signal = AbortSignal.any([request, lifetime.signal])
      const page = await raceWithSignal(pdf.getPage(pageIndex + 1), signal)
      signal.throwIfAborted()
      // The stored layout convention is verified for upright source pages.
      if (page.rotate === 0) return page.getViewport({ scale: 1 })
    }
    eventBus.on(
      'pagerendered',
      (event: { pageNumber: number; error?: unknown }) => {
        paintOverlays(event.pageNumber)
        measurePage(event.pageNumber - 1)
        if (zoomMode !== 'manual') refit()
        if (event.error) onPageFailure?.(event.pageNumber, event.error)
      },
      { signal: lifetime.signal },
    )
    eventBus.on('rotationchanging', repaintOverlays, { signal: lifetime.signal })
    eventBus.on('rotationchanging', refit, { signal: lifetime.signal })
    eventBus.on(
      'pagesloaded',
      () => {
        for (let index = 0; index < pdf.numPages; index++) measurePage(index)
        refit()
      },
      { signal: lifetime.signal },
    )
    const restorePosition = async (verified: string) => {
      const position = preferences?.restore(verified, userNavigated)
      if (!userNavigated && position && position.pageIndex > 0) {
        const target = viewer.getPageView(position.pageIndex) as PDFPageView | undefined
        if (target && !target.pdfPage) {
          // An unloaded page inherits page one's dimensions. Materialize
          // the saved page before scrolling so that offset can be reached.
          const page = await pdf.getPage(position.pageIndex + 1).catch(() => undefined)
          lifetime.signal.throwIfAborted()
          if (page && !target.pdfPage && !userNavigated) target.setPdfPage(page)
        }
        measurePage(position.pageIndex)
      }
      if (!userNavigated) {
        if (position) viewer.pagesRotation = position.rotation
        zoomMode =
          position?.fitMode === 'free'
            ? 'manual'
            : (position?.fitMode ?? preferences?.defaultFitMode) === 'page'
              ? 'fit-page'
              : 'fit-width'
        measurePage(0)
        if (zoomMode === 'manual' && position) viewer.currentScaleValue = String(position.zoom)
        else applyFit()
        if (position) {
          goTo(position.pageIndex + 1)
          const page = pageElement(viewer.currentPageNumber)
          if (page) container.scrollTop += page.clientHeight * position.pageOffset
        }
      }
      fingerprint = verified
      const reportPosition = () => {
        const pageIndex = viewer.currentPageNumber - 1
        const page = pageElement(pageIndex + 1)
        const offset =
          page && page.clientHeight > 0
            ? (container.getBoundingClientRect().top - page.getBoundingClientRect().top) /
              page.clientHeight
            : 0
        preferences?.onPosition({
          pageIndex,
          pageOffset: Math.min(1, Math.max(0, offset)),
          zoom: viewer.currentScale,
          fitMode: zoomMode === 'fit-width' ? 'width' : zoomMode === 'fit-page' ? 'page' : 'free',
          rotation: viewer.pagesRotation as PdfPosition['rotation'],
        })
      }
      eventBus.on('updateviewarea', reportPosition, { signal: lifetime.signal })
      updatePage()
      reportPosition()
    }
    eventBus.on(
      'pagesinit',
      () => {
        if (fingerprint !== undefined) {
          void restorePosition(fingerprint).then(initialize, reportFailure)
        } else {
          measurePage(0)
          applyFit()
          updatePage()
          initialize()
          void digest!
            .then((verified) => {
              lifetime.signal.throwIfAborted()
              if (verified === undefined)
                throw new Error('PDF fingerprint verification did not finish')
              return restorePosition(verified)
            })
            .catch(reportFailure)
        }
      },
      {
        once: true,
        signal: lifetime.signal,
      },
    )
    eventBus.on('pagechanging', updatePage, { signal: lifetime.signal })
    linkService.setDocument(pdf)
    linkService.setViewer(viewer)
    viewer.setDocument(pdf)
    if (labels) viewer.setPageLabels(labels)
    const viewerReady = Promise.resolve(viewer.firstPagePromise).then(() => initialized)
    await Promise.race([viewerReady, failed])
    signal.throwIfAborted()
    mounted = true

    return {
      sourceIdentity,
      goTo(page: number) {
        markNavigation()
        goTo(page)
      },
      pageLabel: (pageIndex: number) => labels?.[pageIndex] || String(pageIndex + 1),
      readExcerpt: (start: number, end: number, excerptSignal: AbortSignal) =>
        readPdfExcerpt(pdf, labels, start, end, AbortSignal.any([excerptSignal, lifetime.signal])),
      capture(
        region: PdfRect,
        captureSignal: AbortSignal,
        sourceTitle?: string,
        captureScale?: number,
      ) {
        const frames = [...pages.querySelectorAll<HTMLElement>('.page[data-page-number]')]
          .filter((node) => {
            const box = node.getBoundingClientRect()
            return (
              box.left < region.x + region.width &&
              box.right > region.x &&
              box.top < region.y + region.height &&
              box.bottom > region.y
            )
          })
          .map((node) => {
            const pageIndex = Number(node.dataset.pageNumber) - 1
            const view = viewer.getPageView(pageIndex) as PDFPageView | undefined
            if (!view?.pdfPage) throw new Error('A selected PDF page is still loading.')
            const box = node.getBoundingClientRect()
            return {
              pageIndex,
              pageLabel: labels?.[pageIndex] || String(pageIndex + 1),
              rotation: view.viewport.rotation,
              section: outlineAtPage(outline, pageIndex)?.title,
              textLayer: node.querySelector('.textLayer:not([hidden])'),
              frame: {
                x: box.left + node.clientLeft,
                y: box.top + node.clientTop,
                width: node.clientWidth,
                height: node.clientHeight,
              },
            }
          })
        return capturePdfRegion(
          pdf,
          frames,
          region,
          AbortSignal.any([captureSignal, lifetime.signal]),
          sourceTitle,
          captureScale,
        )
      },
      setAnnotations: (rows: readonly ZoteroAnnotationRowView[]) => {
        annotations = new Map()
        annotationPages = new Map()
        for (const row of rows) {
          const index = row.position?.pageIndex
          if (index === undefined) continue
          const group = annotations.get(index)
          if (group) group.push(row)
          else annotations.set(index, [row])
          annotationPages.set(row.ref, index + 1)
        }
        for (const page of pages.querySelectorAll<HTMLElement>('.page[data-loaded]'))
          paintAnnotations(Number(page.dataset.pageNumber))
      },
      /** Select one persisted annotation in the page overlay. */
      setSelectedAnnotation: (ref?: string) => {
        if (selectedAnnotation === ref) return
        for (const target of [selectedAnnotation, ref]) {
          if (target === undefined) continue
          const number = annotationPages.get(target)
          if (number === undefined) continue
          for (const mark of pageElement(number)?.querySelectorAll<HTMLElement>(
            '.zoteroAnnotations [data-annotation]:not(.zoteroAnnotationComment)',
          ) ?? []) {
            if (mark.dataset.annotation === target)
              mark.classList.toggle('zoteroAnnotationSelected', target === ref)
          }
        }
        selectedAnnotation = ref
      },
      /** Reveal a native annotation within the PDF scroll container. */
      async revealAnnotation(ref: string) {
        const pageNumber = annotationPages.get(ref)
        if (pageNumber === undefined || pageNumber < 1 || pageNumber > pdf.numPages) return
        markNavigation()
        const revision = navigationRevision
        const view = viewer.getPageView(pageNumber - 1) as PDFPageView | undefined
        if (view && !view.pdfPage) {
          const page = await pdf.getPage(pageNumber).catch(() => undefined)
          if (lifetime.signal.aborted || revision !== navigationRevision) return
          if (page && !view.pdfPage) {
            view.setPdfPage(page)
            measurePage(pageNumber - 1)
            applyFit()
          }
        }
        if (annotationPages.get(ref) !== pageNumber) return
        if (viewer.currentPageNumber !== pageNumber) goTo(pageNumber)
        paintAnnotations(pageNumber)
        const marks = view?.div.querySelectorAll<HTMLElement>(
          '.zoteroAnnotations [data-annotation]:not(.zoteroAnnotationComment)',
        )
        const mark = Array.from(marks ?? []).find((element) => element.dataset.annotation === ref)
        if (!mark) return
        const pane = container.getBoundingClientRect()
        const rect = mark.getBoundingClientRect()
        if (rect.top < pane.top || rect.bottom > pane.bottom)
          container.scrollTop += rect.top - pane.top - pane.height / 3
        if (rect.left < pane.left || rect.right > pane.right)
          container.scrollLeft += rect.left - pane.left - pane.width / 3
      },
      setEvidence: (position?: PdfPageRegion) => {
        evidence = position
        quoteEvidence = undefined
        if (position) goTo(position.pageIndex + 1)
        repaintOverlays()
      },
      locateEvidence,
      async artifactPosition({ pageIndex, box }: PdfArtifactRegion, request: AbortSignal) {
        const pageOnly = { pageIndex, rects: [] }
        if (!box || box.some((edge) => !Number.isInteger(edge) || edge < 0 || edge > 1000))
          return pageOnly
        const viewport = await artifactViewport(pageIndex, request)
        if (!viewport) return pageOnly
        const [left, top, right, bottom] = box
        if (left >= right || top >= bottom) return pageOnly
        const [x1, y1] = viewport.convertToPdfPoint(
          (left * viewport.width) / 1000,
          (top * viewport.height) / 1000,
        ) as [number, number]
        const [x2, y2] = viewport.convertToPdfPoint(
          (right * viewport.width) / 1000,
          (bottom * viewport.height) / 1000,
        ) as [number, number]
        return {
          pageIndex,
          rects: [
            {
              x: Math.min(x1, x2),
              y: Math.min(y1, y2),
              width: Math.abs(x2 - x1),
              height: Math.abs(y2 - y1),
            },
          ],
        }
      },
      async artifactSelection(
        { pageIndex, rects }: PdfPageRegion,
        request: AbortSignal,
      ): Promise<PdfArtifactRegion | undefined> {
        if (!rects.length) return undefined
        const viewport = await artifactViewport(pageIndex, request)
        if (!viewport) return undefined
        let left = 1000
        let top = 1000
        let right = 0
        let bottom = 0
        for (const { x, y, width, height } of rects) {
          const [x1, y1] = viewport.convertToViewportPoint(x, y) as [number, number]
          const [x2, y2] = viewport.convertToViewportPoint(x + width, y + height) as [
            number,
            number,
          ]
          left = Math.min(left, (1000 * Math.min(x1, x2)) / viewport.width)
          right = Math.max(right, (1000 * Math.max(x1, x2)) / viewport.width)
          top = Math.min(top, (1000 * Math.min(y1, y2)) / viewport.height)
          bottom = Math.max(bottom, (1000 * Math.max(y1, y2)) / viewport.height)
        }
        const box = [
          Math.max(0, left),
          Math.max(0, top),
          Math.min(1000, right),
          Math.min(1000, bottom),
        ] as const
        if (box[0] < box[2] && box[1] < box[3]) return { pageIndex, box }
      },
      getOutline: async () => {
        const items = await outlineReady
        updatePage()
        return items
      },
      detectOutline: async () => {
        let items = await outlineReady
        if (items.length === 0) {
          generatedOutline ??= detectedOutline(pdf, lifetime.signal)
          items = await generatedOutline
          outline = items
        }
        updatePage()
        return items
      },
      goToOutline: async (destination: NonNullable<PdfOutline['destination']>) => (
        markNavigation(),
        await linkService.goToDestination(destination)
      ),
      fit: (mode: 'page-width' | 'page-fit') => {
        markNavigation()
        zoomMode = mode === 'page-width' ? 'fit-width' : 'fit-page'
        applyFit()
        viewer.update()
      },
      zoom,
      rotate: (step: 1 | -1 = 1) => {
        markNavigation()
        viewer.pagesRotation = (((viewer.pagesRotation + 90 * step) % 360) + 360) % 360
      },
      closeFind: () => {
        eventBus.dispatch('findbarclose', { source: viewer })
        const closedSearchDocument = searchDocument
        queueMicrotask(() => {
          if (searchDocument !== closedSearchDocument) return
          findController.setDocument(null)
          eventBus.dispatch('updatetextlayermatches', {
            source: findController,
            pageIndex: -1,
          })
          for (const match of pages.querySelectorAll('.textLayer .highlight'))
            match.replaceWith(document.createTextNode(match.textContent ?? ''))
          searchDocument = undefined
        })
      },
      retryPage: async (pageNumber: number) => {
        if (!Number.isInteger(pageNumber) || pageNumber < 1 || pageNumber > pdf.numPages) return
        const page = viewer.getPageView(pageNumber - 1) as PDFPageView | undefined
        if (!page) return
        page.reset()
        await page.draw()
        viewer.update()
      },
      find: (query: string, backwards: boolean) => {
        markNavigation()
        startSearch()
        eventBus.dispatch('find', {
          source: viewer,
          type: 'again',
          query,
          highlightAll: true,
          findPrevious: backwards,
        })
      },
      dispose,
    }
  } catch (error) {
    await dispose()
    throw error
  }
}
