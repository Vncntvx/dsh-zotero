import { useCallback, useContext, useEffect, useId, useMemo, useRef, useState } from 'react'
import {
  Button,
  FailureNotice,
  IconRefreshOutlineRegular,
  isBehindModal,
  Modal,
  StateDot,
  Tooltip,
  useRetryNotice,
} from '@deepseek-ai/dsh-client-ui-primitives/client'
import type { InjectFace, PropsLocale, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots/client'
import type { MenuAction } from '@deepseek-ai/dsh-client-ui-context-menu/client'
import type { ZoteroAnnotationRowView } from '../../contract.ts'
import { ZOTERO_WRITE_OBJECT_BATCH } from '../../constants.ts'
import { refFieldsOf } from '../../ref-grammar.ts'
import { fileAddressFor } from '@deepseek-ai/dsh-util-workspace-path'
import { selectSessionDirectory } from '@deepseek-ai/dsh-api-session-controller/client/directories'
import { messageOf } from '../error-text.ts'
import { canUseSessionActions } from '../session-actions.ts'
import { pdfUrlOf } from '../actions/open-zotero.ts'
import { IconButton } from '../components/IconButton.tsx'
import { readerAttachmentAddress, readerTarget } from './address.ts'
import { readerTabTitle, rememberReaderTabTitle } from './tab-title.ts'
import { AnnotationColors } from './AnnotationColors.tsx'
import { AnnotationComment } from './AnnotationComment.tsx'
import { ReaderDetails } from './ReaderDetails.tsx'
import { ReaderRecent } from './ReaderRecent.tsx'
import { ReaderCapture } from './ReaderCapture.tsx'
import { ReaderQuote, EMPTY_REVIEW_SOURCES, type ReaderReviewSource } from './ReaderQuote.tsx'
import { ReaderAnnotationsPanel } from './ReaderAnnotationsPanel.tsx'
import { useReaderAnnotations } from './useReaderAnnotations.ts'
import { useReaderSelection } from './useReaderSelection.ts'
import { useReaderPdfSession } from './useReaderPdfSession.ts'
import { ReaderNote } from './ReaderNote.tsx'
import { ReaderPanel } from './ReaderPanel.tsx'
import { ReaderTextDocument } from './ReaderTextDocument.tsx'
import type { ReaderIssue } from './ReaderIssues.tsx'
import { ReaderTranslation } from './ReaderTranslation.tsx'
import { ReaderTranslationPreferencesContext } from './translation-preferences.ts'
import { browserTranslationProvider } from './browser-translation.ts'
import { usesPanelDrawers } from './layout.ts'
import { ReaderFloatBar, ReaderToolbar } from './ReaderToolbar.tsx'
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
import type { ReadingState } from '../../contract.ts'
import type { HistoryEntry } from './reading-history.ts'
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

type ReaderTabProps = PropsRuntime<'sidebar.right.pane.tab'> &
  PropsLocale<'zoteroReader'> &
  InjectFace<ReaderTabFace>

export function ReaderTab(props: ReaderTabProps) {
  const { tab } = props.useTabInfo()
  const bindRefresh = useCallback(
    (refresh: () => void) => tab.actions.bindCommands?.({ refresh }),
    [tab.actions],
  )
  const address = tab.navigation.address
  const target = readerTarget(address)
  // The slot binds these sources; the reader root selects the snapshots and
  // passes them to children.
  const visits = props.useVisits((value) => value)
  const translationPreferences = props.useTranslationPreferences((value) => value)
  const reviews = props.useReview(props.sessionId, (value) => value ?? EMPTY_REVIEW_SOURCES)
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
          visits={visits}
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
      <ReaderDocument
        key={key}
        {...props}
        documentRef={target.ref}
        visits={visits}
        reviews={reviews}
      />
    </ReaderTranslationPreferencesContext.Provider>
  )
}

function ReaderDocument({
  useTabInfo,
  t,
  documentRef,
  visits,
  reviews,
  load,
  resolve,
  read,
  history,
  addReview,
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
  useSessions,
  inputActions,
  sessionId,
  contextMenus,
}: ReaderTabProps & {
  readonly documentRef: string
  readonly visits: readonly HistoryEntry[]
  readonly reviews: readonly ReaderReviewSource[]
}) {
  const { tab } = useTabInfo()
  const cwd = useSessions((sessions) => selectSessionDirectory(sessions, sessionId))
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
    attachment?.libraryType === 'user' && Number(attachment.libraryId) === 0
  const annotationController = useReaderAnnotations({
    annotations,
    updateAnnotation,
    createAnnotations,
    deleteAnnotation,
    sessionId,
    documentRef,
    tabSignal,
    view,
    canReadAnnotations,
    canAnnotateSelection,
    location,
    controls,
    readerNode,
    readingVisible,
    t,
    notify,
    setSelection,
    panelOpen: annotationsOpen,
  })
  const { setCreationResult } = annotationController
  const {
    rows: annotationRows,
    busy: annotationBusy,
    creationResult,
    userWriteEnabled,
  } = annotationController.state
  const annotationMutationsAllowed = annotationController.state.canEdit
  const { selectedRow: selectedAnnotationRow, deleteCancel } = annotationController.refs
  const {
    setDraft: setAnnotationDraft,
    setChoices: setAnnotationChoices,
    setFilter: setAnnotationFilter,
    setColorFilter: setAnnotationColorFilter,
    setSelected: setSelectedAnnotation,
    setEditing: setAnnotationEdit,
    setDeleting: setAnnotationDelete,
    setRequestedOffset,
  } = annotationController
  const {
    refresh: refreshAnnotations,
    retry: retryAnnotations,
    save: saveAnnotation,
    remove: removeAnnotation,
    saveSelection,
    closeEdit: closeAnnotationEdit,
    restoreFocus: restoreAnnotationFocus,
  } = annotationController.actions
  const annotationDraft = annotationController.draft
  const selectionController = useReaderSelection({
    selection,
    documentRef,
    sessionId,
    tabSignal,
    controls,
    source: pdfSource,
    openParsedPassage,
    readParsedText,
    enabled: canReadParsed,
    inputActions,
    title: tab.navigation.params?.title ?? t('title'),
    t,
    notify,
  })
  const {
    locating: locatingSelection,
    locateInParsed,
    locateSelection: locateSelectionInParsed,
    readCaptureText,
    insertSelection,
    copySelection,
  } = selectionController
  const clearTranslationCache = useCallback(() => translationCache.current.clear(), [])
  const clearAnnotationCreationResult = useCallback(
    () => setCreationResult(undefined),
    [setCreationResult],
  )
  useReaderPdfSession({
    runtime: { documentRef, sessionId, tabSignal, resolve, read, load, history, readerDefaults },
    refs: {
      host,
      controls,
      documentTitle,
      panels,
      readingVisible,
      saveReadingState,
      updateReadingVisibility,
      query: queryRef,
    },
    state: {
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
    },
    annotations: {
      setDraft: setAnnotationDraft,
      clearCreationResult: clearAnnotationCreationResult,
      setChoices: setAnnotationChoices,
      setSelected: setSelectedAnnotation,
    },
    updatePanels,
    attempt,
  })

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
  // PDF selection actions live in the shared context menu, leaving the page
  // unobstructed while text is selected.
  selectionMenu.current = () => {
    if (!selection) return []
    const annotatable = selection.canAnnotate && selection.pages.length <= ZOTERO_WRITE_OBJECT_BATCH
    // Preserve the current comment draft by allowing one annotation draft at a time.
    const annotationLocked = annotationBusy || annotationDraft !== undefined
    // Keep unavailable annotation actions visible as disabled menu entries.
    let annotations: MenuAction[] = []
    if (canAnnotateSelection && annotationMutationsAllowed) {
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
  const annotationPanelState = annotationController.state
  const annotationPanelActions = {
    retry: retryAnnotations,
    filter: setAnnotationFilter,
    colorFilter: setAnnotationColorFilter,
    select: setSelectedAnnotation,
    clearChoices: () => setAnnotationChoices([]),
    quote: (row: ZoteroAnnotationRowView, anchor: HTMLButtonElement) =>
      setQuoteTarget({ anchor, annotationRef: row.ref }),
    edit: setAnnotationEdit,
    delete: setAnnotationDelete,
    save: saveAnnotation,
    closeEdit: closeAnnotationEdit,
    cancelDelete: (ref: string) => restoreAnnotationFocus('deleteRef', ref),
    remove: removeAnnotation,
    more: setRequestedOffset,
  }
  const retryNotice = useRetryNotice(
    error === undefined
      ? undefined
      : t('failed', { message: 'key' in error ? t(error.key) : error.message }),
    !passwordRequest && error === undefined && view === undefined,
    () => setAttempt((current) => current + 1),
  )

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
            sessionId={sessionId}
            reviews={reviews}
            addReview={addReview}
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
      {retryNotice.message !== undefined && (
        <div className={css.statusCenter}>
          <FailureNotice
            message={retryNotice.message}
            retryLabel={t('retry')}
            retryBusy={retryNotice.retryBusy}
            retryFailed={retryNotice.retryFailed}
            onRetry={retryNotice.onRetry}
          />
          {location && (
            <div className={css.controls}>
              <Button
                size="sm"
                variant="outline"
                onClick={() =>
                  tab.actions.openResource(fileAddressFor(sessionId, cwd, location.path), {
                    replaceTab: true,
                  })
                }
              >
                {t('native')}
              </Button>
            </div>
          )}
        </div>
      )}
      {!passwordRequest && !view && retryNotice.message === undefined && (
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
              inert={captureOpen}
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
              visits={visits}
              resetVisits={history.reset}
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
                <ReaderAnnotationsPanel
                  t={t}
                  view={view}
                  source={pdfSource}
                  inputActions={inputActions}
                  tabSignal={tabSignal}
                  selectedRow={selectedAnnotationRow}
                  deleteCancel={deleteCancel}
                  controls={controls}
                  notify={notify}
                  state={annotationPanelState}
                  actions={annotationPanelActions}
                />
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
