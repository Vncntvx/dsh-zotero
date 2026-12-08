import {
  useCallback,
  useContext,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react'
import {
  Button,
  IconRefreshOutlineRegular,
  isBehindModal,
  Modal,
  Pill,
  StateDot,
  Tag,
  Tooltip,
  writeClipboard,
} from '@deepseek-ai/dsh-client-ui-primitives/client'
import type { InjectFace, PropsLocale, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots/client'
import type { MenuAction } from '@deepseek-ai/dsh-client-ui-context-menu/client'
import { remoteErrorOf } from '@deepseek-ai/dsh-typert-protocol'
import type {
  ZoteroAnnotationRowView,
  ZoteroLibraryWriteResultView,
  ZoteroReaderCreateAnnotationsRequest,
  ZoteroReaderCreateAnnotationsView,
  ZoteroReaderUpdateAnnotationRequest,
} from '../../contract.ts'
import { ZOTERO_CHILD_PAGE_ROWS, ZOTERO_WRITE_OBJECT_BATCH } from '../../constants.ts'
import { refFieldsOf } from '../../ref-grammar.ts'
import { asRecord } from '../../json.ts'
import { fileAddressFor } from '@deepseek-ai/dsh-util-workspace-path'
import { messageOf } from '../error-text.ts'
import { composeQuote, insertReaderQuote } from './compose-quote.ts'
import { mergeReaderPage } from './page-rows.ts'
import { canUseSessionActions } from '../session-actions.ts'
import { pdfUrlOf } from '../actions/open-zotero.ts'
import { IconButton } from '../components/IconButton.tsx'
import { readerAttachmentAddress, readerTarget } from './address.ts'
import { readerTabTitle, rememberReaderTabTitle } from './tab-title.ts'
import { annotationColorOf, DEFAULT_ANNOTATION_COLOR } from './annotation-color.ts'
import { AnnotationEditor } from './AnnotationEditor.tsx'
import { AnnotationColors } from './AnnotationColors.tsx'
import { AnnotationComment } from './AnnotationComment.tsx'
import { ReaderDetails } from './ReaderDetails.tsx'
import { ReaderRecent } from './ReaderRecent.tsx'
import { ReaderCapture } from './ReaderCapture.tsx'
import { ReaderQuote } from './ReaderQuote.tsx'
import { ReaderBatchQuote } from './ReaderBatchQuote.tsx'
import { ReaderNote } from './ReaderNote.tsx'
import { ReaderPanel } from './ReaderPanel.tsx'
import { ReaderTextDocument } from './ReaderTextDocument.tsx'
import type { ReaderIssue } from './ReaderIssues.tsx'
import { ReaderTranslation, type ReaderTranslationResult } from './ReaderTranslation.tsx'
import { ReaderTranslationPreferencesContext } from './translation-preferences.ts'
import { DEFAULT_READER_TRANSLATION_PREFERENCES } from '../../contract.ts'
import { browserTranslationProvider } from './browser-translation.ts'
import { usesPanelDrawers } from './layout.ts'
import { ReaderFloatBar, ReaderToolbar } from './ReaderToolbar.tsx'
import noticeCss from '../components/notice.module.css'
import { MAX_EXCERPT_PAGES, MAX_EXCERPT_RECTS } from './pdf-excerpt.ts'
import { MAX_PDF_EVIDENCE_QUOTE_CHARS } from './pdf-evidence.ts'
import type {
  mountPdf,
  PdfEvidenceLocation,
  PdfFindStatus,
  PdfOutline,
  PdfPasswordRequest,
  PdfSelection,
  PdfView,
} from './pdf-runtime.ts'
import { READING_POSITION_SAVE_MS } from './reading-history.ts'
import type { ReadingState } from '../../reader/reading-state.ts'
import type { PdfPageRegion } from '../../reader/evidence.ts'
import type {} from './locales.ts'
import css from './reader.module.css'
import type { ReaderTabFace } from './reader-face.ts'

export type { ReaderTabFace } from './reader-face.ts'

export { readerEn, readerZh } from './locales.ts'
export { ReaderNoteMutation } from './ReaderNote.tsx'
export { ReaderTurnCitations } from './ReaderTurnCitations.tsx'

type PdfControls = Awaited<ReturnType<typeof mountPdf>>
const evidenceStatusKey = {
  locating: 'evidenceLocating',
  ambiguous: 'evidenceAmbiguous',
  page: 'evidencePage',
  missing: 'evidenceMissing',
  incomplete: 'evidenceIncomplete',
  failed: 'evidenceFailed',
} as const

function annotationLabel(type: string) {
  switch (type) {
    case 'highlight':
      return 'highlight'
    case 'underline':
      return 'underline'
    case 'note':
      return 'annotationNoteType'
    case 'image':
      return 'annotationImageType'
    case 'text':
      return 'annotationTextType'
    case 'ink':
      return 'annotationInkType'
    default:
      return 'annotationOtherType'
  }
}

type ReaderTabProps = PropsRuntime<'sidebar.right.pane.tab'> &
  PropsLocale<'zoteroReader'> &
  InjectFace<ReaderTabFace>

const NO_TRANSLATION_PREFERENCES_SUBSCRIPTION = () => () => undefined
const DEFAULT_TRANSLATION_PREFERENCES = () => DEFAULT_READER_TRANSLATION_PREFERENCES

export function ReaderTab(props: ReaderTabProps) {
  const { tab } = props.useTabInfo()
  const bindRefresh = useCallback(
    (refresh: () => void) => tab.actions.bindCommands?.({ refresh }),
    [tab.actions],
  )
  const address = tab.navigation.address
  const target = readerTarget(address)
  const translationPreferences = useSyncExternalStore(
    props.translationPreferences?.subscribe ?? NO_TRANSLATION_PREFERENCES_SUBSCRIPTION,
    props.translationPreferences?.getSnapshot ?? DEFAULT_TRANSLATION_PREFERENCES,
  )
  const canResolve = props.useRemoteAccess('zotero/resolveAttachment')
  const canRead = props.useAccess('workspaceFiles/readBytes')
  const canReadNote = props.useAccess('zotero/readerNote')
  const canTranslate = props.useRemoteAccess('zotero/readerTranslate')
  const canReadDetails = props.useAccess('zotero/readerDetails')
  const canReadTitle = props.useAccess('zotero/readerTitle')
  const canExport = props.useRemoteAccess('zotero/export')
  const session = props.useSession((snapshot) =>
    snapshot.removed ? 'removed' : canUseSessionActions(snapshot) ? 'open' : 'closed',
  )
  if (
    !target ||
    target.sessionId !== props.sessionId ||
    session === 'removed' ||
    (target.kind === 'note' ? !canReadNote : !canResolve || !canRead)
  )
    return (
      <p role="status" className={css.statusCenter}>
        {props.t('unavailable')}
      </p>
    )
  if (target.kind === 'note')
    return (
      <ReaderTranslationPreferencesContext.Provider value={translationPreferences}>
        <div className={`${css.reader} ${css.standaloneNote}`}>
          <ReaderNote
            key={`${address}:${tab.navigation.revision}`}
            t={props.t}
            refString={target.ref}
            sessionId={props.sessionId}
            tabSignal={tab.signal}
            read={props.readNote}
            readImage={canResolve && canRead ? props.readNoteImage : undefined}
            expectedVersion={tab.navigation.params?.noteVersion}
            locatedQuote={tab.navigation.params?.noteQuote}
            locatedRange={tab.navigation.params?.noteRange}
            write={props.writeNote}
            translate={
              canTranslate && (session === 'open' || translationPreferences.route !== undefined)
                ? props.translate
                : undefined
            }
            inputActions={props.inputActions}
            contextMenus={props.contextMenus}
            notify={props.notify}
            bindRefresh={bindRefresh}
            onDeleted={() => tab.actions.close()}
          />
        </div>
      </ReaderTranslationPreferencesContext.Provider>
    )
  if (target.kind === 'text')
    return (
      <ReaderTranslationPreferencesContext.Provider value={translationPreferences}>
        <ReaderTextDocument
          key={`${address}:${tab.navigation.revision}`}
          t={props.t}
          refString={target.ref}
          title={
            tab.navigation.params?.title ?? readerTabTitle(address) ?? tab.title ?? props.t('title')
          }
          sessionId={props.sessionId}
          tabSignal={tab.signal}
          citation={tab.navigation.params?.textCitation}
          read={props.readTextAttachment}
          history={props.history}
          visible={tab.visible}
          details={canReadDetails ? props.details : undefined}
          readTitle={canReadTitle ? props.readTitle : undefined}
          readNote={canReadNote ? props.readNote : undefined}
          readNoteImage={props.readNoteImage}
          writeNote={props.writeNote}
          citationCopy={props.citationCopy}
          canExport={canExport}
          resolve={props.resolve}
          onSwitch={({ ref, title, contentType }) => {
            const next = readerAttachmentAddress(props.sessionId, ref, contentType)
            rememberReaderTabTitle(next, title)
            tab.actions.openResource(next, { params: { title } })
          }}
          translate={
            canTranslate && (session === 'open' || translationPreferences.route !== undefined)
              ? props.translate
              : undefined
          }
          inputActions={props.inputActions}
          contextMenus={props.contextMenus}
          notify={props.notify}
          bindRefresh={bindRefresh}
        />
      </ReaderTranslationPreferencesContext.Provider>
    )
  // History links and retrieved text are checked against the current file even
  // when the same sidebar tab already holds an older version of it.
  const navigation = tab.navigation.params
  const checkSource =
    navigation?.expectedFingerprint ||
    navigation?.evidenceQuote ||
    navigation?.artifactEvidence ||
    navigation?.position
  const key = checkSource ? `${address}:${tab.navigation.revision}` : address
  return (
    <ReaderTranslationPreferencesContext.Provider value={translationPreferences}>
      <ReaderDocument key={key} {...props} documentRef={target.ref} />
    </ReaderTranslationPreferencesContext.Provider>
  )
}

function ReaderDocument({
  useTabInfo,
  t,
  documentRef,
  load,
  resolve,
  read,
  history,
  reviews,
  openParsedPassage,
  readParsedText,
  details,
  readTitle,
  readNote,
  readNoteImage,
  translate,
  writeNote,
  citationCopy,
  annotations,
  updateAnnotation,
  createAnnotations,
  deleteAnnotation,
  openProtocol,
  defaultCaptureWatermark,
  readerDefaults,
  notify,
  useRemoteAccess,
  useAccess,
  useSession,
  inputActions,
  sessionId,
  contextMenus,
}: ReaderTabProps & { readonly documentRef: string }) {
  const { tab } = useTabInfo()
  const { signal: tabSignal } = tab
  const targetPosition = tab.navigation.params?.position
  const targetQuote = tab.navigation.params?.evidenceQuote
  const targetArtifact = tab.navigation.params?.artifactEvidence
  const expectedFingerprint =
    tab.navigation.params?.expectedFingerprint ??
    targetArtifact?.contentFingerprint ??
    targetQuote?.contentFingerprint
  // A restored tab loses its opener params; the remembered title and the
  // host's persisted `tab.title` name captures, citations, and saved visits.
  const rememberedTitle = readerTabTitle(tab.navigation.address) ?? tab.title
  const documentTitle = useRef(tab.navigation.params?.title ?? rememberedTitle)
  const fallbackTitle = useRef(t('title'))
  fallbackTitle.current = t('title')
  useEffect(() => {
    documentTitle.current = tab.navigation.params?.title ?? rememberedTitle
  }, [tab.navigation.params?.title, rememberedTitle])
  const host = useRef<HTMLDivElement>(null)
  const readerNode = useRef<HTMLElement>(null)
  const selectedAnnotationRow = useRef<HTMLLIElement>(null)
  const controls = useRef<PdfControls | null>(null)
  const [view, setView] = useState<PdfView>()
  const [pageInput, setPageInput] = useState('')
  const [query, setQuery] = useState('')
  const queryRef = useRef('')
  const [findStatus, setFindStatus] = useState<PdfFindStatus>()
  const [zoomFactor, setZoomFactor] = useState(1)
  const [fitMode, setFitMode] = useState<'width' | 'page' | 'free'>('width')
  const [selection, setSelection] = useState<PdfSelection>()
  // Each menu action uses the selection captured when the menu opened.
  const selectionMenuOwner = useId()
  const selectionMenu = useRef<() => readonly MenuAction[]>(() => [])
  const parsedSelectionRequest = useRef<AbortController | null>(null)
  const [locatingSelection, setLocatingSelection] = useState(false)
  const [captureOpen, setCaptureOpen] = useState(false)
  const captureTrigger = useRef<HTMLButtonElement>(null)
  const [quoteTarget, setQuoteTarget] = useState<{
    anchor: HTMLButtonElement
    annotationRef?: string
  }>()
  const panelTrigger = useRef<HTMLButtonElement>(null)
  const lastPanel = useRef<'left' | 'right'>('right')
  const [drawers, setDrawers] = useState(false)
  const [translation, setTranslation] = useState<PdfSelection>()
  const translationCache = useRef(new Map<string, string>())
  const [annotationDraft, setAnnotationDraft] = useState<{
    type: ZoteroReaderCreateAnnotationsRequest['type']
    selection: PdfSelection
  }>()
  const [creationResult, setCreationResult] = useState<ZoteroReaderCreateAnnotationsView>()
  const [evidenceLocation, setEvidenceLocation] = useState<
    PdfEvidenceLocation | { kind: 'locating'; cancel: () => void } | { kind: 'failed' }
  >()
  const [error, setError] = useState<
    { key: 'unavailable' | 'passwordCanceled' } | { message: string }
  >()
  const [pageFailures, setPageFailures] = useState<ReadonlyMap<number, string>>(() => new Map())
  const [passwordRequest, setPasswordRequest] = useState<
    PdfPasswordRequest & { cancel: () => void }
  >()
  const [location, setLocation] = useState<Awaited<ReturnType<ReaderTabFace['resolve']>>>()
  const [outline, setOutline] = useState<readonly PdfOutline[]>([])
  const [outlineError, setOutlineError] = useState(false)
  const [outlineReady, setOutlineReady] = useState(false)
  const panels = useRef<ReadingState['panels']>({ outline: false, info: false })
  const [panelState, setPanelState] = useState(panels.current)
  const outlineOpen = panelState.outline
  const rightPanel = panelState.info ? (panelState.infoTab ?? 'annotations') : undefined
  const annotationsOpen = rightPanel === 'annotations'
  const [annotationRows, setAnnotationRows] = useState<readonly ZoteroAnnotationRowView[]>([])
  const [annotationError, setAnnotationError] = useState(false)
  const [annotationOffset, setAnnotationOffset] = useState<number>()
  const [requestedOffset, setRequestedOffset] = useState(0)
  const [annotationRevision, setAnnotationRevision] = useState(0)
  const [annotationFilter, setAnnotationFilter] = useState('')
  const [annotationColorFilter, setAnnotationColorFilter] = useState('')
  const [selectedAnnotation, setSelectedAnnotation] = useState<string>()
  const [annotationChoices, setAnnotationChoices] = useState<readonly string[]>([])
  const [userWriteEnabled, setUserWriteEnabled] = useState(false)
  const [annotationEdit, setAnnotationEdit] = useState<ZoteroAnnotationRowView>()
  const [annotationDelete, setAnnotationDelete] = useState<ZoteroAnnotationRowView>()
  const deleteCancel = useRef<HTMLButtonElement>(null)
  const [annotationBusy, setAnnotationBusy] = useState(false)
  const annotationWrite = useRef<AbortController | null>(null)
  useEffect(() => {
    if (!annotationDelete) return
    deleteCancel.current?.focus()
  }, [annotationDelete])
  const saveReadingState = useRef<() => void>(() => undefined)
  const updatePanels = useCallback((value: ReadingState['panels']) => {
    const next =
      value.outline && value.info && usesPanelDrawers(readerNode.current)
        ? lastPanel.current === 'left'
          ? { ...value, info: false, infoTab: undefined }
          : { ...value, outline: false }
        : value
    panels.current = next
    setPanelState(next)
  }, [])
  useEffect(() => {
    const node = readerNode.current
    if (!node || typeof ResizeObserver !== 'function') return
    const measure = () => {
      if (!node.clientWidth) return
      const overlay = usesPanelDrawers(node)
      setDrawers(overlay)
      if (panels.current.outline && panels.current.info && overlay) {
        updatePanels(panels.current)
        saveReadingState.current()
      }
    }
    const observer = new ResizeObserver(measure)
    measure()
    observer.observe(node)
    return () => observer.disconnect()
  }, [updatePanels])
  const readingVisible = useRef(tab.visible && !document.hidden)
  const updateReadingVisibility = useRef<() => void>(() => undefined)
  const [attempt, setAttempt] = useState(0)
  useEffect(
    () => tab.actions.bindCommands?.({ refresh: () => setAttempt((previous) => previous + 1) }),
    [tab.actions],
  )
  const canOpenZotero = useRemoteAccess('zotero/openProtocol')
  const canReadAnnotations = useRemoteAccess('zotero/readerAnnotations')
  const canReadParsed = useAccess('zotero/documentArtifact')
  // PDF.js can report the same range on selectionchange, pointerup, and keyup.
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
    setLocatingSelection(false)
    return () => {
      parsedSelectionRequest.current?.abort()
      parsedSelectionRequest.current = null
    }
  }, [canReadParsed, openParsedPassage, selectionRange, tabSignal])
  const canReadDetails = useAccess('zotero/readerDetails')
  const canReadTitle = useAccess('zotero/readerTitle')
  const canReadNotes = useAccess('zotero/readerNote')
  const canTranslate = useRemoteAccess('zotero/readerTranslate')
  const canExport = useRemoteAccess('zotero/export')
  const canUseSession = useSession(canUseSessionActions)
  const translationPreferences = useContext(ReaderTranslationPreferencesContext)
  // Fixed routes resolve through the composition LLM; the default route uses
  // the Session Agent to resolve its selected model.
  const canModelTranslate =
    canTranslate &&
    (canUseSession ||
      translationPreferences.route !== undefined ||
      translationPreferences.invalidRoute === true)
  const annotationMutationsAllowed = userWriteEnabled && Boolean(view?.fingerprint)
  const canEditAnnotations = annotationMutationsAllowed
  const canRemoveAnnotations = annotationMutationsAllowed
  const attachment = refFieldsOf(documentRef)
  const pdfSource =
    attachment && view?.fingerprint !== undefined
      ? {
          attachmentRef: documentRef,
          itemRef: location?.parentRef,
          instanceId: attachment.serverId,
          libraryRef: `zotero://${attachment.libraryType}/${attachment.libraryId}/`,
          title: tab.navigation.params?.title ?? rememberedTitle ?? fallbackTitle.current,
          fingerprint: view.fingerprint,
        }
      : undefined
  const canAnnotateSelection =
    annotationMutationsAllowed &&
    attachment?.libraryType === 'user' &&
    Number(attachment.libraryId) === 0
  useEffect(() => () => annotationWrite.current?.abort(), [])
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
    translationCache.current.clear()
    setAnnotationDraft(undefined)
    setCreationResult(undefined)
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
      const runtime = await load()
      signal.throwIfAborted()
      if (!runtime) {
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
      const mounted = await runtime.mountPdf(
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
    documentRef,
    history,
    load,
    read,
    readerDefaults,
    resolve,
    sessionId,
    tabSignal,
    updatePanels,
  ])

  useEffect(() => {
    const update = () => {
      readingVisible.current = tab.visible && !document.hidden
      updateReadingVisibility.current()
    }
    update()
    document.addEventListener('visibilitychange', update)
    return () => document.removeEventListener('visibilitychange', update)
  }, [tab.visible])

  const citationChanged = Boolean(
    view?.fingerprint && expectedFingerprint && view.fingerprint !== expectedFingerprint,
  )
  const citationUnverified = Boolean(
    view?.fingerprint &&
    expectedFingerprint &&
    (!view.fingerprint.startsWith('sha256:') || !expectedFingerprint.startsWith('sha256:')),
  )
  const targetPageIndex = targetArtifact?.artifactRegion.pageIndex ?? targetPosition?.pageIndex
  const citationMissingPage = Boolean(
    view?.fingerprint &&
    expectedFingerprint &&
    targetPageIndex !== undefined &&
    (!Number.isInteger(targetPageIndex) || targetPageIndex < 0 || targetPageIndex >= view.count),
  )
  useEffect(() => {
    setEvidenceLocation(undefined)
    const pdf = controls.current
    if (!view?.fingerprint || !pdf || tabSignal.aborted) return
    const stale = citationChanged || citationUnverified || citationMissingPage
    pdf.setEvidence(stale ? undefined : targetPosition)
    if ((!targetQuote && !targetArtifact) || targetPosition || stale) return
    const request = new AbortController()
    const signal = AbortSignal.any([request.signal, tabSignal])
    setEvidenceLocation({
      kind: 'locating',
      cancel() {
        request.abort()
        setEvidenceLocation(undefined)
      },
    })
    const locate = targetArtifact
      ? pdf.artifactPosition(targetArtifact.artifactRegion, signal).then((position) => {
          if (!signal.aborted) pdf.setEvidence(position)
          return position.rects.length
            ? { kind: 'region' as const, pageIndex: position.pageIndex }
            : { kind: 'page' as const, pageIndex: position.pageIndex }
        })
      : pdf.locateEvidence(targetQuote!, signal)
    void locate.then(
      (location) => {
        if (!signal.aborted) setEvidenceLocation(location)
      },
      () => {
        if (!signal.aborted) setEvidenceLocation({ kind: 'failed' })
      },
    )
    return () => request.abort()
  }, [
    citationChanged,
    citationUnverified,
    citationMissingPage,
    targetPosition,
    targetQuote,
    targetArtifact,
    tab.navigation.revision,
    tabSignal,
    view?.fingerprint,
  ])
  // Verified pages and regions appear as transient toasts; actionable states
  // remain in the toolbar strip.
  const notifiedEvidence = useRef<string | undefined>(undefined)
  useEffect(() => {
    const location = evidenceLocation
    const text =
      (location?.kind === 'region' || location?.kind === 'page') &&
      location.endPageIndex !== undefined &&
      location.endPageIndex > location.pageIndex
        ? t('evidencePageSpan', {
            first: location.pageIndex + 1,
            last: location.endPageIndex + 1,
          })
        : location?.kind === 'region'
          ? targetArtifact
            ? t('evidenceArtifactRegion')
            : undefined
          : location?.kind === 'page'
            ? targetArtifact
              ? t('evidenceArtifactPage')
              : t('evidencePage')
            : undefined
    if (!text) {
      notifiedEvidence.current = undefined
      return
    }
    if (notifiedEvidence.current === text) return
    notifiedEvidence.current = text
    notify?.(text)
  }, [evidenceLocation, notify, t, targetArtifact])

  const retryPageFailure = useCallback((pageNumber: number) => {
    setPageFailures((current) => {
      const next = new Map(current)
      next.delete(pageNumber)
      return next
    })
    void controls.current?.retryPage(pageNumber).catch((cause: unknown) => {
      setPageFailures((current) => new Map(current).set(pageNumber, messageOf(cause)))
    })
  }, [])

  // Everything the reader cannot resolve silently becomes a toolbar issue; the
  // document pane keeps no notice text of its own.
  const issues = useMemo<readonly ReaderIssue[]>(() => {
    const next: ReaderIssue[] = []
    if (evidenceLocation) {
      if (evidenceLocation.kind === 'locating') {
        next.push({
          text: t('evidenceLocating'),
          tone: 'warning',
          action: { label: t('cancel'), onSelect: evidenceLocation.cancel },
        })
      } else if (
        evidenceLocation.kind === 'missing' ||
        evidenceLocation.kind === 'incomplete' ||
        evidenceLocation.kind === 'failed'
      ) {
        next.push({ text: t(evidenceStatusKey[evidenceLocation.kind]), tone: 'warning' })
      }
    }
    if (citationUnverified) next.push({ text: t('quoteFingerprintUnverified'), tone: 'warning' })
    else if (citationChanged) next.push({ text: t('quoteAttachmentChanged'), tone: 'warning' })
    else if (citationMissingPage) next.push({ text: t('quotePageUnavailable'), tone: 'warning' })
    if (creationResult?.kind === 'settled') {
      for (const entry of creationResult.pages) {
        if (entry.status === 'failed') {
          next.push({
            text: t('annotationCreateFailed', {
              page: entry.pageIndex + 1,
              message: entry.message,
            }),
            tone: 'error',
          })
        } else if (entry.status === 'committed-unverified') {
          next.push({
            text:
              t('annotationCreateUnverified', { page: entry.pageIndex + 1 }) +
              ` ${t('annotationCreateReceiptIdentity', {
                attachment: creationResult.attachmentRef,
                serverId: creationResult.serverId,
              })}` +
              (entry.ref === undefined
                ? ''
                : ` ${t('annotationUnverifiedRef', { ref: entry.ref })}`),
            tone: 'warning',
          })
        }
      }
    }
    for (const [pageNumber, message] of pageFailures) {
      next.push({
        text: t('pageRenderFailed', { page: pageNumber, message }),
        tone: 'error',
        action: { label: t('retry'), onSelect: () => retryPageFailure(pageNumber) },
      })
    }
    return next
  }, [
    citationChanged,
    citationMissingPage,
    citationUnverified,
    creationResult,
    evidenceLocation,
    pageFailures,
    retryPageFailure,
    t,
  ])

  const locateInParsed = async (
    pages: readonly PdfPageRegion[],
    quote?: string,
    signal = tabSignal,
  ) => {
    if (!pdfSource || !openParsedPassage || signal.aborted) return false
    const text = quote && quote.length <= MAX_PDF_EVIDENCE_QUOTE_CHARS ? quote : undefined
    const region =
      pages.length === 1 ? await controls.current?.artifactSelection(pages[0], signal) : undefined
    if (signal.aborted || (!text && !region)) return false
    return await openParsedPassage(sessionId, pdfSource, { quote: text, region }, signal)
  }

  const locateSelectionInParsed = async () => {
    if (!selection || parsedSelectionRequest.current || tabSignal.aborted) return
    const controller = new AbortController()
    parsedSelectionRequest.current = controller
    const signal = AbortSignal.any([tabSignal, controller.signal])
    setLocatingSelection(true)
    try {
      const opened = await locateInParsed(selection.pages, selection.text, signal)
      if (!signal.aborted && !opened) notify?.(t('parsedMissing'))
    } catch {
      if (!signal.aborted) notify?.(t('parsedOpenFailed'))
    } finally {
      if (parsedSelectionRequest.current === controller) parsedSelectionRequest.current = null
      if (!signal.aborted) setLocatingSelection(false)
    }
  }

  const readCaptureText = async (pages: readonly PdfPageRegion[], signal: AbortSignal) => {
    const pdf = controls.current
    if (!pdf || !pdfSource || !readParsedText) return undefined
    const regions = []
    for (const page of pages) {
      const region = await pdf.artifactSelection(page, signal)
      signal.throwIfAborted()
      if (!region?.box) continue
      const [left, top, right, bottom] = region.box
      const box = [Math.ceil(left), Math.ceil(top), Math.floor(right), Math.floor(bottom)] as const
      if (box[0] < box[2] && box[1] < box[3]) regions.push({ pageIndex: page.pageIndex, box })
    }
    if (!regions.length) return undefined
    const result = await readParsedText(sessionId, pdfSource, regions, signal)
    return result && { ...result, incomplete: result.incomplete || regions.length !== pages.length }
  }

  const documentReady = Boolean(view?.fingerprint)
  useEffect(() => {
    if (!documentReady || !canReadAnnotations || tabSignal.aborted) {
      setAnnotationRows([])
      setAnnotationOffset(undefined)
      setUserWriteEnabled(false)
      return
    }
    const controller = new AbortController()
    const signal = AbortSignal.any([controller.signal, tabSignal])
    setAnnotationError(false)
    setAnnotationOffset(undefined)
    void annotations(
      { sessionId, ref: documentRef, offset: requestedOffset, limit: ZOTERO_CHILD_PAGE_ROWS },
      signal,
    ).then(
      (page) => {
        if (signal.aborted) return
        setAnnotationRows((rows) =>
          requestedOffset === 0 ? page.items : mergeReaderPage(rows, page.items, requestedOffset),
        )
        setAnnotationOffset(page.nextOffset)
        setUserWriteEnabled(page.userWriteEnabled)
      },
      () => {
        if (signal.aborted) return
        setAnnotationError(true)
        setUserWriteEnabled(false)
      },
    )
    return () => controller.abort()
  }, [
    annotationRevision,
    annotations,
    canReadAnnotations,
    documentReady,
    documentRef,
    requestedOffset,
    sessionId,
    tabSignal,
  ])

  const visibleAnnotations = useMemo(
    () =>
      annotationRows.filter(
        (row) =>
          (!annotationFilter || row.type === annotationFilter) &&
          (!annotationColorFilter || annotationColorOf(row.color) === annotationColorFilter),
      ),
    [annotationRows, annotationFilter, annotationColorFilter],
  )
  const chosenAnnotations = visibleAnnotations.filter(({ ref }) => annotationChoices.includes(ref))
  useEffect(() => {
    if (documentReady)
      controls.current?.setAnnotations(canReadAnnotations ? visibleAnnotations : [])
  }, [visibleAnnotations, canReadAnnotations, documentReady])

  useEffect(() => {
    controls.current?.setSelectedAnnotation(selectedAnnotation)
  }, [selectedAnnotation, view?.fingerprint])
  useEffect(() => {
    if (annotationsOpen) selectedAnnotationRow.current?.scrollIntoView?.({ block: 'nearest' })
  }, [annotationsOpen, selectedAnnotation])

  const refreshAnnotations = () => {
    setRequestedOffset(0)
    setAnnotationRevision((revision) => revision + 1)
  }

  const runAnnotationWrite = async (
    operation: (signal: AbortSignal) => Promise<void>,
    onError: (cause: unknown) => void,
  ) => {
    if (tabSignal.aborted || annotationWrite.current) return
    const controller = new AbortController()
    const signal = AbortSignal.any([controller.signal, tabSignal])
    annotationWrite.current = controller
    setAnnotationBusy(true)
    try {
      await operation(signal)
    } catch (cause) {
      if (!signal.aborted) onError(cause)
    } finally {
      annotationWrite.current = null
      if (!signal.aborted) setAnnotationBusy(false)
    }
  }

  const changeAnnotation = async (
    submit: (signal: AbortSignal) => Promise<ZoteroLibraryWriteResultView>,
    close: () => void,
    failure: 'annotationSaveFailed' | 'annotationDeleteFailed',
  ) => {
    await runAnnotationWrite(
      async (signal) => {
        const result = await submit(signal)
        if (signal.aborted) return
        const conflict = result.code === 'ZOTERO_WRITE_CONFLICT'
        notify?.(
          conflict ? t('annotationConflict') : result.message,
          !conflict && result.kind === 'applied' ? 'success' : undefined,
        )
        if (
          result.kind === 'applied' ||
          result.kind === 'committed-unverified' ||
          conflict ||
          result.code === 'ZOTERO_NOT_FOUND'
        ) {
          close()
          refreshAnnotations()
        }
      },
      (cause) => {
        const approvalUnavailable =
          asRecord(remoteErrorOf(cause)?.details)?.code === 'ZOTERO_WRITE_APPROVAL_UNAVAILABLE'
        notify?.(
          approvalUnavailable
            ? t('writeApprovalUnavailable')
            : t(failure, { message: messageOf(cause) }),
        )
        if (approvalUnavailable) return
        close()
        refreshAnnotations()
      },
    )
  }

  const saveAnnotation = async (
    changes: Pick<ZoteroReaderUpdateAnnotationRequest, 'set' | 'tagChanges'>,
  ) => {
    const row = annotationEdit
    const expectedVersion = row?.version
    if (!canEditAnnotations || !row || expectedVersion === undefined) return
    await changeAnnotation(
      (signal) =>
        updateAnnotation({ sessionId, ref: row.ref, expectedVersion, ...changes }, signal),
      () => closeAnnotationEdit(row.ref),
      'annotationSaveFailed',
    )
  }

  const restoreAnnotationFocus = (action: 'editRef' | 'deleteRef', ref: string) => {
    const selector = action === 'editRef' ? '[data-edit-ref]' : '[data-delete-ref]'
    requestAnimationFrame(() => {
      if (!readingVisible.current || tabSignal.aborted) return
      const buttons = readerNode.current?.querySelectorAll<HTMLButtonElement>(selector)
      if (!buttons) return
      for (const button of buttons) {
        if (button.dataset[action] !== ref) continue
        button.focus()
        break
      }
    })
  }

  const closeAnnotationEdit = (ref: string) => {
    setAnnotationEdit(undefined)
    restoreAnnotationFocus('editRef', ref)
  }

  const removeAnnotation = async () => {
    const row = annotationDelete
    const expectedVersion = row?.version
    if (!canRemoveAnnotations || !row || expectedVersion === undefined) return
    await changeAnnotation(
      (signal) => deleteAnnotation({ sessionId, ref: row.ref, expectedVersion }, signal),
      () => setAnnotationDelete(undefined),
      'annotationDeleteFailed',
    )
  }

  const saveSelection = async (form: FormData) => {
    if (!canAnnotateSelection || !annotationDraft) return
    await runAnnotationWrite(
      async (signal) => {
        setCreationResult(undefined)
        const sourceIdentity = controls.current?.sourceIdentity
        if (
          !sourceIdentity ||
          !location?.path ||
          !view?.fingerprint ||
          annotationDraft.selection.sourceIdentity?.absolutePath !== sourceIdentity.absolutePath ||
          annotationDraft.selection.sourceIdentity?.version !== sourceIdentity.version ||
          annotationDraft.selection.sourceIdentity?.length !== sourceIdentity.length
        ) {
          throw new Error(t('quoteAttachmentChanged'))
        }
        const result = await createAnnotations(
          {
            type: annotationDraft.type,
            pages: annotationDraft.selection.pages,
            sessionId,
            ref: documentRef,
            file: { ...sourceIdentity, path: location.path, fingerprint: view.fingerprint },
            color: String(form.get('color') ?? DEFAULT_ANNOTATION_COLOR),
            comment: String(form.get('comment') ?? ''),
          },
          signal,
        )
        if (signal.aborted) return
        setAnnotationDraft(undefined)
        setSelection(undefined)
        setCreationResult(result)
        if (result.kind === 'declined') {
          notify?.(t('annotationsDeclined'))
          return
        }
        for (const entry of result.pages) {
          if (entry.status === 'applied')
            notify?.(t('annotationCreated', { page: entry.pageIndex + 1 }), 'success')
        }
        refreshAnnotations()
      },
      (cause) => {
        const approvalUnavailable =
          asRecord(remoteErrorOf(cause)?.details)?.code === 'ZOTERO_WRITE_APPROVAL_UNAVAILABLE'
        notify?.(
          approvalUnavailable
            ? t('writeApprovalUnavailable')
            : t('annotationSaveFailed', { message: messageOf(cause) }),
        )
        if (approvalUnavailable) return
        setAnnotationDraft(undefined)
        setSelection(undefined)
        refreshAnnotations()
      },
    )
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
    const source = pageList
      ? t('quoteSource', { ref: documentRef, pages: pageList })
      : t('quoteDocumentSource', { ref: documentRef })
    const translation = options?.translation
    const provenance = pdfSource && {
      ...pdfSource,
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
      [intent, source, body, excerpt.textTruncated && t('selectionTextTruncated')],
      provenance,
    )
    if (
      !insertReaderQuote(inputActions, draft, {
        label: t(action),
        title: pdfSource?.title ?? tab.navigation.params?.title ?? t('title'),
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

  const outlineRequested = outlineOpen || Boolean(quoteTarget && !quoteTarget.annotationRef)
  const pdfReady = Boolean(view)
  useEffect(() => {
    const current = controls.current
    if (!outlineRequested || !pdfReady || outlineReady || outlineError || !current) return
    let active = true
    void current.detectOutline().then(
      (items) => {
        if (!active || controls.current !== current) return
        setOutline(items)
        setOutlineReady(true)
      },
      () => {
        if (!active || controls.current !== current) return
        setOutlineError(true)
        setOutlineReady(true)
      },
    )
    return () => {
      active = false
    }
  }, [outlineRequested, pdfReady, outlineReady, outlineError])

  const restorePanelTrigger = () => {
    if (panelTrigger.current?.isConnected && !isBehindModal(panelTrigger.current)) {
      panelTrigger.current.focus({ preventScroll: true })
    }
  }
  const toggleOutline = () => {
    lastPanel.current = 'left'
    const open = !outlineOpen
    const collapse = open && usesPanelDrawers(readerNode.current)
    updatePanels({
      ...panels.current,
      outline: open,
      ...(collapse ? { info: false, infoTab: undefined } : {}),
    })
    saveReadingState.current()
  }

  const toggleRightPanel = (panel: NonNullable<ReadingState['panels']['infoTab']>) => {
    lastPanel.current = 'right'
    const next = rightPanel === panel ? undefined : panel
    updatePanels({
      ...panels.current,
      info: next !== undefined,
      infoTab: next,
    })
    saveReadingState.current()
  }

  // Keep the draft on the selection's original side, even if the selection is
  // cleared while the form is open.
  const actionsSide = annotationDraft?.selection.nearBottom ? 'top' : 'bottom'
  const showLocate = Boolean(
    openParsedPassage &&
    canReadParsed &&
    pdfSource &&
    selection &&
    !selection.textTruncated &&
    selection.text.length <= MAX_PDF_EVIDENCE_QUOTE_CHARS,
  )
  const showTranslate = Boolean(inputActions || canModelTranslate || browserTranslationProvider())
  const copySelection = (excerpt: PdfSelection) => {
    void writeClipboard(excerpt.text).then(
      (copied) => {
        if (tabSignal.aborted) return
        if (copied) notify?.(t('copied'), 'success')
        else notify?.(t('copyFailed'))
      },
      () => {
        if (!tabSignal.aborted) notify?.(t('copyFailed'))
      },
    )
  }
  // PDF selection actions live in the shared context menu, leaving the page
  // unobstructed while text is selected.
  selectionMenu.current = () => {
    if (!selection) return []
    const annotatable = selection.canAnnotate && selection.pages.length <= ZOTERO_WRITE_OBJECT_BATCH
    // Preserve the current comment draft by allowing one annotation draft at a time.
    const annotationLocked = annotationBusy || annotationDraft !== undefined
    // Keep unavailable annotation actions visible as disabled menu entries.
    let annotations: MenuAction[] = []
    if (canAnnotateSelection) {
      if (annotatable)
        annotations = [
          {
            id: 'highlight',
            label: t('addHighlight'),
            icon: { key: 'zotero.selection.highlight' },
            disabled: annotationLocked,
            run: () => setAnnotationDraft({ type: 'highlight', selection }),
          },
          {
            id: 'underline',
            label: t('addUnderline'),
            icon: { key: 'zotero.selection.underline' },
            disabled: annotationLocked,
            run: () => setAnnotationDraft({ type: 'underline', selection }),
          },
        ]
      else if (!annotationLocked && !selection.textTruncated)
        annotations = [
          {
            id: 'annotationUnavailable',
            label: t('selectionAnnotationUnavailable'),
            disabled: true,
          },
        ]
    }
    const tools: MenuAction[] = []
    if (showLocate)
      tools.push({
        id: 'locate',
        label: t('locateInParsed'),
        icon: { key: 'zotero.selection.locate' },
        disabled: locatingSelection,
        run: () => void locateSelectionInParsed(),
      })
    if (showTranslate)
      tools.push({
        id: 'translate',
        label: t('translate'),
        icon: { key: 'zotero.selection.translate' },
        run: () => setTranslation(selection),
      })
    const groups: readonly MenuAction[][] = [
      selection.textTruncated
        ? [{ id: 'truncated', label: t('selectionTextTruncated'), disabled: true }]
        : [],
      [
        {
          id: 'copy',
          label: t('copy'),
          icon: { key: 'zotero.selection.copy' },
          run: () => copySelection(selection),
        },
        ...(inputActions
          ? [
              {
                id: 'quote',
                label: t('quote'),
                icon: { key: 'zotero.item.addToChat' },
                run: () => void insertSelection(selection, 'quote'),
              },
              {
                id: 'ask',
                label: t('ask'),
                icon: { key: 'zotero.selection.ask' },
                run: () => void insertSelection(selection, 'ask'),
              },
            ]
          : []),
      ],
      annotations,
      tools,
    ]
    // A separator belongs to the first entry of each group that follows one.
    return groups
      .filter((group) => group.length > 0)
      .flatMap((group, index) =>
        index === 0 ? group : [{ ...group[0]!, separatorBefore: true }, ...group.slice(1)],
      )
  }
  useEffect(() => {
    if (!contextMenus) return
    return contextMenus.register({
      target: 'zoteroSelection',
      id: `zotero.reader.${selectionMenuOwner}`,
      order: 80,
      resolve: (target) => (target.owner === selectionMenuOwner ? selectionMenu.current() : []),
    })
  }, [contextMenus, selectionMenuOwner])
  const closeDrawer = () => {
    if (outlineOpen) toggleOutline()
    else if (rightPanel) toggleRightPanel(rightPanel)
    restorePanelTrigger()
  }
  const activeDrawer =
    drawers &&
    (outlineOpen ||
      (annotationsOpen && canReadAnnotations) ||
      (rightPanel === 'details' && canReadDetails) ||
      rightPanel === 'recent')
  const closeCapture = () => {
    setCaptureOpen(false)
    requestAnimationFrame(() => {
      if (captureTrigger.current?.isConnected && !isBehindModal(captureTrigger.current))
        captureTrigger.current.focus({ preventScroll: true })
    })
  }
  const quotedAnnotation = quoteTarget?.annotationRef
    ? annotationRows.find(({ ref }) => ref === quoteTarget.annotationRef)
    : undefined

  return (
    <section
      className={css.reader}
      ref={readerNode}
      aria-label={t('title')}
      onKeyDown={(event) => {
        if (
          activeDrawer &&
          !quoteTarget &&
          !captureOpen &&
          event.key === 'Escape' &&
          !event.defaultPrevented &&
          !event.nativeEvent.isComposing &&
          !isBehindModal(readerNode.current)
        ) {
          event.preventDefault()
          event.stopPropagation()
          closeDrawer()
        }
      }}
    >
      {view && (
        <ReaderToolbar
          t={t}
          view={view}
          pageInput={pageInput}
          onPageInput={setPageInput}
          onGoTo={(page) => controls.current?.goTo(page)}
          issues={issues}
          outlineOpen={outlineOpen}
          onToggleOutline={(event) => {
            panelTrigger.current = event.currentTarget
            toggleOutline()
          }}
          capture={
            view.fingerprint
              ? {
                  open: captureOpen,
                  toggle: (event) => {
                    captureTrigger.current = event.currentTarget
                    setQuoteTarget(undefined)
                    if (activeDrawer) {
                      if (outlineOpen) toggleOutline()
                      else if (rightPanel) toggleRightPanel(rightPanel)
                    }
                    setCaptureOpen(true)
                  },
                }
              : undefined
          }
          inert={captureOpen}
          quote={
            inputActions && view.fingerprint
              ? {
                  open: Boolean(quoteTarget && !quoteTarget.annotationRef),
                  toggle: (event) => {
                    const anchor = event.currentTarget
                    setQuoteTarget((current) =>
                      current && !current.annotationRef ? undefined : { anchor },
                    )
                  },
                }
              : undefined
          }
          annotations={
            canReadAnnotations
              ? {
                  open: annotationsOpen,
                  toggle: (event) => {
                    panelTrigger.current = event.currentTarget
                    toggleRightPanel('annotations')
                  },
                }
              : undefined
          }
          details={
            canReadDetails
              ? {
                  open: rightPanel === 'details',
                  toggle: (event) => {
                    panelTrigger.current = event.currentTarget
                    toggleRightPanel('details')
                  },
                }
              : undefined
          }
          recent={{
            open: rightPanel === 'recent',
            toggle: (event) => {
              panelTrigger.current = event.currentTarget
              toggleRightPanel('recent')
            },
          }}
        />
      )}
      {quoteTarget &&
        view &&
        pdfSource &&
        inputActions &&
        controls.current &&
        (!quoteTarget.annotationRef || (canReadAnnotations && quotedAnnotation)) && (
          <ReaderQuote
            key={`${view.fingerprint}:${quotedAnnotation?.ref ?? ''}:${quotedAnnotation?.version ?? ''}`}
            t={t}
            source={pdfSource}
            anchor={quoteTarget.anchor}
            boundary={readerNode}
            view={view}
            outline={outline}
            annotation={quotedAnnotation}
            tabSignal={tabSignal}
            inputActions={inputActions}
            review={reviews && { store: reviews, sessionId }}
            read={controls.current.readExcerpt}
            pageLabel={controls.current.pageLabel}
            onClose={() => setQuoteTarget(undefined)}
          />
        )}
      {translation && (
        <ReaderTranslation
          key={`${canModelTranslate}:${translation.text}`}
          t={t}
          text={translation.text}
          tabSignal={tabSignal}
          cache={translationCache.current}
          notify={notify}
          onClose={() => setTranslation(undefined)}
          modelTranslation={
            canModelTranslate
              ? (text, target, signal) => translate({ sessionId, text, target }, signal)
              : undefined
          }
          onQuote={
            inputActions
              ? (result) =>
                  insertSelection(translation, 'translationQuote', { translation: result })
              : undefined
          }
        />
      )}
      {passwordRequest && (
        <Modal
          open
          onClose={passwordRequest.cancel}
          title={t('passwordUnlock')}
          closeLabel={t('readerIssuesClose')}
        >
          <form
            aria-label={t('passwordUnlock')}
            onSubmit={(event) => {
              event.preventDefault()
              const password = new FormData(event.currentTarget).get('pdf-password')
              if (typeof password !== 'string' || !password) return
              event.currentTarget.reset()
              setPasswordRequest(undefined)
              passwordRequest.submit(password)
            }}
          >
            <label className={css.fieldLabel}>
              {t('passwordRequired')}
              <input
                className={css.field}
                type="password"
                name="pdf-password"
                autoComplete="off"
                data-modal-autofocus
                required
                aria-invalid={passwordRequest.incorrect || undefined}
                aria-describedby={passwordRequest.incorrect ? 'reader-password-error' : undefined}
              />
            </label>
            {passwordRequest.incorrect && (
              <p id="reader-password-error" role="alert">
                {t('passwordIncorrect')}
              </p>
            )}
            <div className={css.controls}>
              <Button size="sm" variant="outline" type="button" onClick={passwordRequest.cancel}>
                {t('cancel')}
              </Button>
              <Button size="sm" variant="primary" type="submit">
                {t('passwordUnlock')}
              </Button>
            </div>
          </form>
        </Modal>
      )}
      {evidenceLocation?.kind === 'ambiguous' && (
        <Modal
          open
          onClose={() => {
            setEvidenceLocation(undefined)
            controls.current?.setEvidence(undefined)
          }}
          title={t('evidenceChooseOccurrence')}
          closeLabel={t('readerIssuesClose')}
        >
          <select
            className={css.field}
            aria-label={t('evidenceChooseOccurrence')}
            value=""
            onChange={(event) => {
              const occurrence = evidenceLocation.occurrences[Number(event.currentTarget.value)]
              if (!occurrence) return
              const request = new AbortController()
              const pending = {
                kind: 'locating' as const,
                cancel: () => {
                  request.abort()
                  setEvidenceLocation(undefined)
                },
              }
              setEvidenceLocation(pending)
              const finish = (result: PdfEvidenceLocation | { kind: 'failed' }) =>
                setEvidenceLocation((current) => (current === pending ? result : current))
              void evidenceLocation
                .select(occurrence, request.signal)
                .then(finish, () => finish({ kind: 'failed' }))
            }}
          >
            <option value="" disabled>
              {t('evidenceChooseOccurrence')}
            </option>
            {evidenceLocation.occurrences.map(({ pageIndex, endPageIndex, offset }, index) => (
              <option key={`${pageIndex}:${offset}`} value={index}>
                {pageIndex === endPageIndex
                  ? t('evidenceOccurrence', { number: index + 1, page: pageIndex + 1 })
                  : t('evidenceOccurrenceSpan', {
                      number: index + 1,
                      first: pageIndex + 1,
                      last: endPageIndex + 1,
                    })}
              </option>
            ))}
          </select>
        </Modal>
      )}
      {error && (
        <div className={css.statusCenter}>
          <p role="alert" className={css.failureMessage}>
            <StateDot state="error" />
            {t('failed', { message: 'key' in error ? t(error.key) : error.message })}
          </p>
          <div className={css.controls}>
            <Button
              size="sm"
              variant="outline"
              onClick={() => setAttempt((current) => current + 1)}
            >
              {t('retry')}
            </Button>
            {location && (
              <Button
                size="sm"
                variant="outline"
                onClick={() =>
                  tab.actions.openResource(fileAddressFor(sessionId, undefined, location.path), {
                    replaceTab: true,
                  })
                }
              >
                {t('native')}
              </Button>
            )}
          </div>
        </div>
      )}
      {!passwordRequest && !error && !view && (
        <p className={`${css.status} ${css.loading}`} role="status" aria-busy="true">
          <StateDot state="ongoing" size={28} />
          {t('loading')}
        </p>
      )}
      <div className={css.body}>
        {activeDrawer && (
          <div className={css.drawerMask} aria-hidden="true" onClick={closeDrawer} />
        )}
        {view && outlineOpen && (
          <ReaderPanel
            t={t}
            side="left"
            drawer={drawers}
            onClose={() => {
              toggleOutline()
              restorePanelTrigger()
            }}
            label={t('outline')}
            layout={panelState.outlineLayout}
            inert={captureOpen}
            save={(outlineLayout) => {
              updatePanels({ ...panels.current, outlineLayout })
              saveReadingState.current()
            }}
          >
            <nav aria-label={t('outline')}>
              {outlineError ? (
                <p role="alert">{t('outlineFailed')}</p>
              ) : !outlineReady ? (
                <p className={css.empty} role="status">
                  {t('outlineDetecting')}
                </p>
              ) : outline.length === 0 ? (
                <p className={css.empty}>{t('outlineEmpty')}</p>
              ) : (
                <>
                  {outline.some((entry) => entry.generated) && (
                    <p className={css.status} role="status">
                      {t('outlineGenerated')}
                    </p>
                  )}
                  <OutlineEntries
                    items={outline}
                    activeId={view.sectionId}
                    navigate={(entry) => {
                      if (entry.generated && entry.pageIndex !== undefined) {
                        controls.current?.goTo(entry.pageIndex + 1)
                        return
                      }
                      if (entry.destination !== null) {
                        void controls.current
                          ?.goToOutline(entry.destination)
                          .catch(() => setOutlineError(true))
                      }
                    }}
                  />
                </>
              )}
            </nav>
          </ReaderPanel>
        )}
        <div className={css.pageArea}>
          <div
            className={css.surface}
            ref={host}
            inert={captureOpen || activeDrawer}
            onContextMenu={
              selection && contextMenus
                ? (event) => {
                    event.preventDefault()
                    contextMenus.open(
                      {
                        kind: 'zoteroSelection',
                        value: { owner: selectionMenuOwner, text: selection.text },
                      },
                      { x: event.clientX, y: event.clientY },
                    )
                  }
                : undefined
            }
          />
          {view && (
            <ReaderFloatBar
              t={t}
              inert={captureOpen || Boolean(activeDrawer) || Boolean(quoteTarget)}
              obscured={Boolean(selection)}
              zoom={zoomFactor}
              fitMode={fitMode}
              query={query}
              findStatus={findStatus}
              onQuery={(value) => {
                queryRef.current = value
                setQuery(value)
                setFindStatus(undefined)
              }}
              onFind={(backwards) => {
                if (!query.trim()) {
                  queryRef.current = ''
                  setFindStatus(undefined)
                  return
                }
                setFindStatus({ state: 'pending', current: 0, total: 0 })
                controls.current?.find(query, backwards)
              }}
              onCloseSearch={() => {
                setQuery('')
                setFindStatus(undefined)
                controls.current?.closeFind()
              }}
              onZoom={(factor) => controls.current?.zoom(factor)}
              onFit={(mode) => controls.current?.fit(mode)}
              onRotate={(step) => controls.current?.rotate(step)}
              onOpenZotero={
                canOpenZotero
                  ? () => {
                      const url = pdfUrlOf(documentRef, { page: String(view.page) })
                      if (url)
                        void openProtocol(url).then(
                          (ok) => {
                            if (!ok) notify?.(t('zoteroFailed'))
                          },
                          () => notify?.(t('zoteroFailed')),
                        )
                    }
                  : undefined
              }
            />
          )}
          {annotationDraft && canAnnotateSelection && (
            <form
              className={css.actionBar}
              data-side={actionsSide}
              aria-label={t(annotationDraft.type === 'highlight' ? 'addHighlight' : 'addUnderline')}
              onSubmit={(event) => {
                event.preventDefault()
                if (!annotationBusy) void saveSelection(new FormData(event.currentTarget))
              }}
            >
              <fieldset
                disabled={annotationBusy}
                className={`${css.fieldset} ${css.annotationForm}`}
              >
                <p className={css.annotationHeading}>
                  <span className={css.annotationTitle}>
                    {t(annotationDraft.type === 'highlight' ? 'addHighlight' : 'addUnderline')}
                  </span>
                  <span className={css.annotationPages}>
                    {t('selectionPages', {
                      pages: annotationDraft.selection.pages
                        .map((page) => page.pageIndex + 1)
                        .join(', '),
                    })}
                  </span>
                </p>
                <div className={css.annotationFields}>
                  <AnnotationColors t={t} defaultColor={readerDefaults?.().annotationColor} />
                  <AnnotationComment t={t} />
                </div>
                <div className={css.annotationActions}>
                  <Button
                    size="sm"
                    variant="outline"
                    type="button"
                    onClick={() => setAnnotationDraft(undefined)}
                  >
                    {t('cancel')}
                  </Button>
                  <Button size="sm" variant="primary" type="submit">
                    {annotationBusy ? t('annotationSaving') : t('annotationSave')}
                  </Button>
                </div>
              </fieldset>
            </form>
          )}
          {captureOpen && pdfSource && controls.current && (
            <ReaderCapture
              t={t}
              defaultIncludeSource={defaultCaptureWatermark?.() ?? false}
              tabSignal={tabSignal}
              source={pdfSource}
              capture={controls.current.capture}
              captureScale={readerDefaults?.().captureScale}
              locateInParsed={openParsedPassage && canReadParsed ? locateInParsed : undefined}
              readParsedText={readParsedText && canReadParsed ? readCaptureText : undefined}
              inputActions={inputActions}
              notify={notify}
              onClose={closeCapture}
            />
          )}
        </div>
        {view && rightPanel === 'recent' && (
          <ReaderPanel
            t={t}
            side="right"
            drawer={drawers}
            onClose={() => {
              toggleRightPanel('recent')
              restorePanelTrigger()
            }}
            label={t('recentReading')}
            layout={panelState.infoLayout}
            inert={captureOpen}
            save={(infoLayout) => {
              updatePanels({ ...panels.current, infoLayout })
              saveReadingState.current()
            }}
          >
            <ReaderRecent
              t={t}
              sessionId={sessionId}
              documentRef={documentRef}
              tabSignal={tabSignal}
              readTitle={canReadTitle ? readTitle : undefined}
              visits={history.visits}
              rememberTitles={history.rememberTitles}
              notify={notify}
              resolve={resolve}
              switchingDisabled={annotationBusy}
              onSwitch={({ ref, title, contentType }) => {
                const next = readerAttachmentAddress(sessionId, ref, contentType)
                rememberReaderTabTitle(next, title)
                tab.actions.openResource(next, { params: { title } })
              }}
            />
          </ReaderPanel>
        )}
        {view &&
          ((rightPanel === 'details' && canReadDetails) ||
            (annotationsOpen && canReadAnnotations)) && (
            <ReaderPanel
              t={t}
              side="right"
              drawer={drawers}
              onClose={() => {
                if (rightPanel) toggleRightPanel(rightPanel)
                restorePanelTrigger()
              }}
              label={t(rightPanel === 'details' ? 'details' : 'annotations')}
              layout={panelState.infoLayout}
              inert={captureOpen}
              action={
                rightPanel === 'annotations' ? (
                  <Tooltip portal label={t('refresh')}>
                    <IconButton
                      shape="square"
                      icon={<IconRefreshOutlineRegular size={14} />}
                      aria-label={t('refresh')}
                      disabled={annotationBusy}
                      onClick={refreshAnnotations}
                    />
                  </Tooltip>
                ) : undefined
              }
              save={(infoLayout) => {
                updatePanels({ ...panels.current, infoLayout })
                saveReadingState.current()
              }}
            >
              {rightPanel === 'details' && canReadDetails && (
                <ReaderDetails
                  t={t}
                  sessionId={sessionId}
                  documentRef={documentRef}
                  tabSignal={tabSignal}
                  details={details}
                  rememberTitles={history.rememberTitles}
                  readNote={canReadNotes ? readNote : undefined}
                  readNoteImage={readNoteImage}
                  writeNote={userWriteEnabled ? writeNote : undefined}
                  translate={canModelTranslate ? translate : undefined}
                  citationCopy={citationCopy}
                  canExport={canExport}
                  inputActions={inputActions}
                  contextMenus={contextMenus}
                  notify={notify}
                  resolve={resolve}
                  switchingDisabled={annotationBusy}
                  onSwitch={({ ref, title, contentType }) => {
                    const next = readerAttachmentAddress(sessionId, ref, contentType)
                    rememberReaderTabTitle(next, title)
                    tab.actions.openResource(next, { params: { title } })
                  }}
                />
              )}
              {annotationsOpen && canReadAnnotations && (
                <aside className={css.annotationPanel} aria-label={t('annotations')}>
                  {annotationError && (
                    <div className={css.annotationError}>
                      <p
                        role="alert"
                        className={`${noticeCss.noticeLine} ${noticeCss.noticeError}`}
                      >
                        <StateDot state="error" />
                        <span>{t('annotationFailed')}</span>
                      </p>
                      <Button
                        size="sm"
                        onClick={() => setAnnotationRevision((revision) => revision + 1)}
                      >
                        {t('retry')}
                      </Button>
                    </div>
                  )}
                  <div className={css.annotationFilterPanel}>
                    <div className={css.annotationFilters} role="group" aria-label={t('filter')}>
                      <span className={css.annotationFilterLabel}>{t('filterType')}</span>
                      <div className={css.annotationFilterChoices}>
                        <Pill
                          active={!annotationFilter}
                          aria-pressed={!annotationFilter}
                          onClick={() => setAnnotationFilter('')}
                        >
                          {t('allTypes')}
                        </Pill>
                        {[...new Set(annotationRows.map((row) => row.type).filter(Boolean))].map(
                          (type) => (
                            <Pill
                              key={type}
                              active={annotationFilter === type}
                              aria-pressed={annotationFilter === type}
                              onClick={() => setAnnotationFilter(type)}
                            >
                              {t(annotationLabel(type))}
                            </Pill>
                          ),
                        )}
                      </div>
                    </div>
                    <div
                      className={css.annotationFilters}
                      role="group"
                      aria-label={t('filterColor')}
                    >
                      <span className={css.annotationFilterLabel}>{t('annotationColorLabel')}</span>
                      <div className={css.annotationFilterChoices}>
                        <Pill
                          active={!annotationColorFilter}
                          aria-pressed={!annotationColorFilter}
                          onClick={() => setAnnotationColorFilter('')}
                        >
                          {t('allColors')}
                        </Pill>
                        {[
                          ...new Set(annotationRows.map((row) => annotationColorOf(row.color))),
                        ].map((color) => (
                          <Pill
                            key={color}
                            active={annotationColorFilter === color}
                            aria-pressed={annotationColorFilter === color}
                            aria-label={t('filterColorValue', { color })}
                            title={color}
                            onClick={() => setAnnotationColorFilter(color)}
                          >
                            <span
                              className={css.annotationColorSwatch}
                              style={{ backgroundColor: color }}
                              aria-hidden="true"
                            />
                          </Pill>
                        ))}
                      </div>
                    </div>
                  </div>
                  {chosenAnnotations.length > 1 && (
                    <div className={css.controls} role="group" aria-label={t('annotationOverlap')}>
                      {chosenAnnotations.map((row) => (
                        <Button
                          key={row.ref}
                          size="sm"
                          onClick={() => {
                            setSelectedAnnotation(row.ref)
                            setAnnotationChoices([])
                          }}
                        >
                          {row.text ? row.text.slice(0, 80) : t(annotationLabel(row.type))}
                        </Button>
                      ))}
                    </div>
                  )}
                  {annotationRows.length > 0 && (
                    <div className={css.annotationToolbar}>
                      <span className={css.annotationCount} role="status">
                        {t('annotationCount', { count: visibleAnnotations.length })}
                      </span>
                      {inputActions && pdfSource && (
                        <ReaderBatchQuote
                          t={t}
                          kind="annotation"
                          entries={annotationRows}
                          source={pdfSource}
                          pageCount={view.count}
                          tabSignal={tabSignal}
                          inputActions={inputActions}
                          notify={notify}
                        />
                      )}
                    </div>
                  )}
                  {annotationRows.length === 0 && !annotationError && (
                    <p className={css.empty}>{t('annotationEmpty')}</p>
                  )}
                  {annotationRows.length > 0 && visibleAnnotations.length === 0 && (
                    <p className={css.empty}>{t('annotationNoMatches')}</p>
                  )}
                  <ul className={css.annotationList}>
                    {visibleAnnotations.map((row) => {
                      const ref = refFieldsOf(row.ref)
                      const versionedTextAnnotation =
                        row.version !== undefined &&
                        (row.type === 'highlight' || row.type === 'underline') &&
                        ref?.kind === 'annotation' &&
                        ref.libraryType === 'user' &&
                        Number(ref.libraryId) === 0
                      const canQuoteAnnotation = Boolean(inputActions && (row.text || row.comment))
                      const showEditAction =
                        versionedTextAnnotation &&
                        canEditAnnotations &&
                        annotationEdit?.ref !== row.ref
                      const showDeleteAction =
                        versionedTextAnnotation &&
                        canRemoveAnnotations &&
                        annotationDelete?.ref !== row.ref
                      const location = row.position
                      const canLocate =
                        location !== undefined &&
                        location.pageIndex >= 0 &&
                        location.pageIndex < view.count
                      const reveal = () => {
                        setAnnotationChoices([])
                        setSelectedAnnotation(row.ref)
                        void controls.current?.revealAnnotation(row.ref)
                      }
                      return (
                        <li
                          key={row.ref}
                          className={css.annotationRow}
                          data-selected={selectedAnnotation === row.ref || undefined}
                          data-locatable={canLocate || undefined}
                          ref={selectedAnnotation === row.ref ? selectedAnnotationRow : undefined}
                          onClick={(event) => {
                            const { currentTarget, target } = event
                            if (
                              !canLocate ||
                              !(target instanceof Element) ||
                              !currentTarget.contains(target) ||
                              target.closest('button, a, input, select, textarea, label')
                            )
                              return
                            const selection = currentTarget.ownerDocument.getSelection()
                            if (
                              selection?.toString() &&
                              currentTarget.contains(selection.anchorNode)
                            )
                              return
                            reveal()
                          }}
                        >
                          <div className={css.annotationHeader}>
                            {canLocate ? (
                              <Button
                                size="sm"
                                aria-pressed={selectedAnnotation === row.ref}
                                onClick={reveal}
                              >
                                {row.pageLabel
                                  ? t('annotationPage', {
                                      label: row.pageLabel,
                                      page: location.pageIndex + 1,
                                    })
                                  : String(location.pageIndex + 1)}
                              </Button>
                            ) : (
                              <span className={css.annotationUnlocated}>
                                {t('annotationUnlocated')}
                              </span>
                            )}
                            <span className={css.annotationMeta}>
                              <span
                                className={css.annotationColorSwatch}
                                style={{ backgroundColor: annotationColorOf(row.color) }}
                                aria-hidden="true"
                              />
                              {t(annotationLabel(row.type))}
                            </span>
                          </div>
                          {row.text && (
                            <blockquote className={css.annotationOriginal}>{row.text}</blockquote>
                          )}
                          {row.comment && (
                            <div className={css.annotationComment}>
                              <span className={css.annotationCommentLabel}>
                                {t('annotationCommentLabel')}
                              </span>
                              <p>{row.comment}</p>
                            </div>
                          )}
                          {row.tags?.length ? (
                            <div className={css.annotationTagRow}>
                              <span className={css.annotationTagLabel}>{t('detailsTags')}</span>
                              {row.tags.map((tag) => (
                                <Tag key={tag} tone="outline">
                                  {tag}
                                </Tag>
                              ))}
                            </div>
                          ) : null}
                          {versionedTextAnnotation &&
                            canEditAnnotations &&
                            annotationEdit?.ref === row.ref && (
                              <AnnotationEditor
                                row={annotationEdit}
                                t={t}
                                busy={annotationBusy}
                                onSave={saveAnnotation}
                                onClose={() => closeAnnotationEdit(annotationEdit.ref)}
                              />
                            )}
                          {versionedTextAnnotation &&
                            canRemoveAnnotations &&
                            annotationDelete?.ref === row.ref && (
                              // The inline prompt confirms the deletion; the owner
                              // write itself needs no further approval.
                              <div
                                className={css.annotationDeletePrompt}
                                role="group"
                                aria-label={t('annotationDelete')}
                              >
                                <p>{t('annotationDeletePrompt')}</p>
                                <div className={css.controls}>
                                  <Button
                                    ref={deleteCancel}
                                    size="sm"
                                    variant="outline"
                                    disabled={annotationBusy}
                                    onClick={() => {
                                      setAnnotationDelete(undefined)
                                      restoreAnnotationFocus('deleteRef', annotationDelete.ref)
                                    }}
                                  >
                                    {t('cancel')}
                                  </Button>
                                  <Button
                                    size="sm"
                                    disabled={annotationBusy}
                                    onClick={() => void removeAnnotation()}
                                  >
                                    {annotationBusy
                                      ? t('annotationDeleting')
                                      : t('annotationDeleteConfirm')}
                                  </Button>
                                </div>
                              </div>
                            )}
                          {(canQuoteAnnotation || showEditAction || showDeleteAction) && (
                            <div className={css.annotationCardActions}>
                              {canQuoteAnnotation && inputActions && (
                                <Button
                                  size="sm"
                                  variant="outline"
                                  onClick={(event) =>
                                    setQuoteTarget({
                                      anchor: event.currentTarget,
                                      annotationRef: row.ref,
                                    })
                                  }
                                >
                                  {t('quoteAnnotation')}
                                </Button>
                              )}
                              {showEditAction && (
                                <Button
                                  size="sm"
                                  data-edit-ref={row.ref}
                                  disabled={annotationBusy}
                                  onClick={() => {
                                    setAnnotationDelete(undefined)
                                    setAnnotationEdit(row)
                                  }}
                                >
                                  {t('annotationEdit')}
                                </Button>
                              )}
                              {showDeleteAction && (
                                <Button
                                  size="sm"
                                  data-delete-ref={row.ref}
                                  disabled={annotationBusy}
                                  onClick={() => {
                                    setAnnotationEdit(undefined)
                                    setAnnotationDelete(row)
                                  }}
                                >
                                  {t('annotationDelete')}
                                </Button>
                              )}
                            </div>
                          )}
                        </li>
                      )
                    })}
                  </ul>
                  {annotationOffset !== undefined && (
                    <Button size="sm" onClick={() => setRequestedOffset(annotationOffset)}>
                      {t('more')}
                    </Button>
                  )}
                </aside>
              )}
            </ReaderPanel>
          )}
      </div>
    </section>
  )
}

function OutlineEntries({
  items,
  activeId,
  navigate,
}: {
  readonly items: readonly PdfOutline[]
  readonly activeId?: string
  readonly navigate: (entry: PdfOutline) => void
}) {
  return (
    <ul className={css.outlineEntries}>
      {items.map((item) => {
        const { title, destination, children } = item
        return (
          <li key={item.id}>
            <div className={css.outlineRow} data-current={item.id === activeId || undefined}>
              {destination === null && !item.generated ? (
                <span className={css.outlineStatic} title={title}>
                  <span className={css.outlineLabel}>{title}</span>
                </span>
              ) : (
                <Button
                  size="sm"
                  className={css.outlineEntry}
                  title={title}
                  aria-current={item.id === activeId ? 'location' : undefined}
                  onClick={() => navigate(item)}
                >
                  <span className={css.outlineLabel}>{title}</span>
                </Button>
              )}
            </div>
            {children.length > 0 && (
              <OutlineEntries items={children} activeId={activeId} navigate={navigate} />
            )}
          </li>
        )
      })}
    </ul>
  )
}
