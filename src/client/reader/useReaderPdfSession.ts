import { useEffect } from 'react'
import type { Dispatch, RefObject, SetStateAction } from 'react'
import type { ReaderTabFace } from './reader-face.ts'
import type {
  mountPdf,
  PdfFindStatus,
  PdfOutline,
  PdfPasswordRequest,
  PdfSelection,
  PdfView,
} from './pdf-runtime.ts'
import type { ReadingState } from '../../reader/reading-state.ts'
import { READING_POSITION_SAVE_MS, type createReadingHistory } from './reading-history.ts'
import { messageOf } from '../error-text.ts'

type PdfControls = Awaited<ReturnType<typeof mountPdf>>
type ReaderLocation = Awaited<ReturnType<ReaderTabFace['resolve']>>

type ReaderPdfState = {
  setView: Dispatch<SetStateAction<PdfView | undefined>>
  setFindStatus: Dispatch<SetStateAction<PdfFindStatus | undefined>>
  setQuoteTarget: Dispatch<
    SetStateAction<{ anchor: HTMLButtonElement; annotationRef?: string } | undefined>
  >
  setLocation: Dispatch<SetStateAction<ReaderLocation | undefined>>
  setError: Dispatch<
    SetStateAction<{ key: 'unavailable' | 'passwordCanceled' } | { message: string } | undefined>
  >
  setPasswordRequest: Dispatch<
    SetStateAction<(PdfPasswordRequest & { cancel: () => void }) | undefined>
  >
  setOutline: Dispatch<SetStateAction<readonly PdfOutline[]>>
  setOutlineError: Dispatch<SetStateAction<boolean>>
  setOutlineReady: Dispatch<SetStateAction<boolean>>
  setSelection: Dispatch<SetStateAction<PdfSelection | undefined>>
  setCaptureOpen: Dispatch<SetStateAction<boolean>>
  setTranslation: Dispatch<SetStateAction<PdfSelection | undefined>>
  clearTranslationCache: () => void
  setPageFailures: Dispatch<SetStateAction<ReadonlyMap<number, string>>>
  setPageInput: Dispatch<SetStateAction<string>>
  setZoomFactor: Dispatch<SetStateAction<number>>
  setFitMode: Dispatch<SetStateAction<'width' | 'page' | 'free'>>
}

export function useReaderPdfSession({
  runtime,
  refs,
  state,
  annotations,
  updatePanels,
  attempt,
}: {
  readonly runtime: {
    readonly documentRef: string
    readonly sessionId: Parameters<ReaderTabFace['read']>[0]
    readonly tabSignal: AbortSignal
    readonly resolve: ReaderTabFace['resolve']
    readonly read: ReaderTabFace['read']
    readonly load: ReaderTabFace['load']
    readonly history: ReturnType<typeof createReadingHistory>
    readonly readerDefaults?: ReaderTabFace['readerDefaults']
  }
  readonly refs: {
    readonly host: RefObject<HTMLDivElement | null>
    readonly controls: RefObject<PdfControls | null>
    readonly documentTitle: RefObject<string | undefined>
    readonly panels: RefObject<ReadingState['panels']>
    readonly readingVisible: RefObject<boolean>
    readonly saveReadingState: RefObject<() => void>
    readonly updateReadingVisibility: RefObject<() => void>
    readonly query: RefObject<string>
  }
  readonly state: ReaderPdfState
  readonly annotations: {
    readonly setDraft: Dispatch<
      SetStateAction<{ type: 'highlight' | 'underline'; selection: PdfSelection } | undefined>
    >
    readonly clearCreationResult: () => void
    readonly setChoices: Dispatch<SetStateAction<readonly string[]>>
    readonly setSelected: Dispatch<SetStateAction<string | undefined>>
  }
  readonly updatePanels: (value: ReadingState['panels']) => void
  readonly attempt: number
}) {
  const { documentRef, sessionId, tabSignal, resolve, read, load, history, readerDefaults } =
    runtime
  const {
    host,
    controls,
    documentTitle,
    panels,
    readingVisible,
    saveReadingState,
    updateReadingVisibility,
    query: queryRef,
  } = refs
  const {
    setDraft: setAnnotationDraft,
    clearCreationResult,
    setChoices: setAnnotationChoices,
    setSelected: setSelectedAnnotation,
  } = annotations
  const {
    setView,
    setFindStatus,
    setQuoteTarget,
    setLocation,
    setError,
    setPasswordRequest,
    setOutline,
    setOutlineError,
    setOutlineReady,
    setSelection,
    setCaptureOpen,
    setTranslation,
    clearTranslationCache,
    setPageFailures,
    setPageInput,
    setZoomFactor,
    setFitMode,
  } = state

  useEffect(() => {
    const node = host.current
    if (!node || tabSignal.aborted) return
    const controller = new AbortController()
    const signal = AbortSignal.any([controller.signal, tabSignal])
    setView(undefined)
    setFindStatus(undefined)
    setQuoteTarget(undefined)
    setLocation(undefined)
    setError(undefined)
    setPasswordRequest(undefined)
    setOutline([])
    setOutlineError(false)
    setOutlineReady(false)
    setSelection(undefined)
    setCaptureOpen(false)
    setTranslation(undefined)
    clearTranslationCache()
    setAnnotationDraft(undefined)
    clearCreationResult()
    setAnnotationChoices([])
    let position:
      | Omit<ReadingState, 'attachmentRef' | 'panels' | 'readingSeconds' | 'lastVisitedAt'>
      | undefined
    let saved: ReadingState | undefined
    let fingerprint = ''
    let attachmentRef = documentRef
    let itemRef: string | undefined
    let sectionTitle: string | undefined
    let saveTimer: ReturnType<typeof setTimeout> | undefined
    let startedAt: number | undefined
    let elapsed = 0
    let lastVisitedAt: number | undefined
    const flush = () => {
      clearTimeout(saveTimer)
      saveTimer = undefined
      if (!position) return
      if (startedAt !== undefined) lastVisitedAt = Date.now()
      if (lastVisitedAt === undefined) return
      history.save({
        ...position,
        attachmentRef,
        fingerprint,
        format: 'pdf',
        itemRef,
        title: documentTitle.current?.slice(0, 500),
        itemTitle: history.visits
          .getSnapshot()
          .find((entry) => entry.attachmentRef === attachmentRef)?.itemTitle,
        sectionPath: sectionTitle === undefined ? undefined : [sectionTitle],
        panels: panels.current,
        readingSeconds:
          (saved?.readingSeconds ?? 0) +
          (elapsed + (startedAt === undefined ? 0 : performance.now() - startedAt)) / 1000,
        lastVisitedAt,
      })
    }
    const updateVisibility = () => {
      if (readingVisible.current && position && startedAt === undefined) {
        startedAt = performance.now()
        flush()
      } else if (!readingVisible.current && startedAt !== undefined) {
        elapsed += performance.now() - startedAt
        startedAt = undefined
        lastVisitedAt = Date.now()
        flush()
      }
    }
    saveReadingState.current = flush
    updateReadingVisibility.current = updateVisibility
    void (async () => {
      const file = await resolve(documentRef, signal, sessionId)
      signal.throwIfAborted()
      setPageFailures(new Map())
      setLocation(file)
      attachmentRef = file.ref
      itemRef = file.parentRef
      const pdfRuntime = await load()
      signal.throwIfAborted()
      if (!pdfRuntime) {
        setError({ key: 'unavailable' })
        return
      }
      const bytes = await read(sessionId, file.path, signal)
      signal.throwIfAborted()
      let pendingView: PdfView | undefined
      const reportPage = (next: PdfView) => {
        if (signal.aborted) return
        sectionTitle = next.sectionTitle
        if (!controls.current) {
          pendingView = next
          return
        }
        setView(next)
        setPageInput(String(next.page))
      }
      const mounted = await pdfRuntime.mountPdf(
        node,
        bytes,
        signal,
        reportPage,
        {
          restore(currentFingerprint, userNavigated) {
            fingerprint = currentFingerprint
            saved = history.restore(attachmentRef, fingerprint)
            if (!userNavigated)
              updatePanels(
                saved?.panels ??
                  (readerDefaults?.().panel === 'outline'
                    ? { outline: true, info: false }
                    : readerDefaults?.().panel === 'annotations'
                      ? { outline: false, info: true, infoTab: 'annotations' }
                      : { outline: false, info: false }),
              )
            return saved
          },
          defaultFitMode: readerDefaults?.().fitMode,
          onPosition(next) {
            if (signal.aborted) return
            position = next
            updateVisibility()
            setZoomFactor((current) => (current === next.zoom ? current : next.zoom))
            setFitMode((current) => (current === next.fitMode ? current : next.fitMode))
            if (startedAt !== undefined) saveTimer ??= setTimeout(flush, READING_POSITION_SAVE_MS)
          },
        },
        {
          onPassword(request) {
            if (signal.aborted) return
            setPasswordRequest({
              ...request,
              cancel() {
                controller.abort()
                setPasswordRequest(undefined)
                setError({ key: 'passwordCanceled' })
              },
            })
          },
          onSelection(next) {
            if (!signal.aborted) setSelection(next)
          },
          onAnnotationPick(refs) {
            if (signal.aborted) return
            updatePanels({ ...panels.current, info: true, infoTab: 'annotations' })
            saveReadingState.current()
            setAnnotationChoices(refs.length > 1 ? refs : [])
            setSelectedAnnotation(refs.length === 1 ? refs[0] : undefined)
          },
          onFindStatus(status) {
            if (!signal.aborted && queryRef.current.trim())
              setFindStatus((current) => ({ ...current, ...status }))
          },
          onPageFailure(pageNumber, cause) {
            if (!signal.aborted)
              setPageFailures((current) => new Map(current).set(pageNumber, messageOf(cause)))
          },
          onFailure(cause) {
            if (signal.aborted) return
            controls.current = null
            controller.abort()
            setView(undefined)
            setSelection(undefined)
            setPasswordRequest(undefined)
            setError({ message: messageOf(cause) })
          },
        },
      )
      if (signal.aborted) mounted.dispose()
      else {
        controls.current = mounted
        if (pendingView) reportPage(pendingView)
        void mounted
          .getOutline()
          .then((items) => {
            if (!signal.aborted) {
              setOutline(items)
              setOutlineReady(items.length > 0)
            }
          })
          .catch(() => {
            if (!signal.aborted) setOutlineError(true)
          })
      }
    })().catch((cause: unknown) => {
      if (signal.aborted) return
      setPasswordRequest(undefined)
      setError({ message: messageOf(cause) })
    })
    window.addEventListener('pagehide', flush, { signal })
    return () => {
      flush()
      saveReadingState.current = () => undefined
      updateReadingVisibility.current = () => undefined
      controller.abort()
      controls.current = null
    }
  }, [
    attempt,
    clearCreationResult,
    clearTranslationCache,
    controls,
    documentTitle,
    documentRef,
    history,
    host,
    load,
    panels,
    queryRef,
    readingVisible,
    read,
    readerDefaults,
    resolve,
    saveReadingState,
    setAnnotationChoices,
    setAnnotationDraft,
    setCaptureOpen,
    setError,
    setFindStatus,
    setFitMode,
    setLocation,
    setOutline,
    setOutlineError,
    setOutlineReady,
    setPageFailures,
    setPageInput,
    setPasswordRequest,
    setQuoteTarget,
    setSelectedAnnotation,
    setSelection,
    setTranslation,
    setView,
    setZoomFactor,
    sessionId,
    tabSignal,
    updateReadingVisibility,
    updatePanels,
  ])
}
