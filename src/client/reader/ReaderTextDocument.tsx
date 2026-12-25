import { createNoteDraftRepository } from './note-draft.ts'
import { useCallback, useDeferredValue, useEffect, useId, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useVirtualizer } from '@tanstack/react-virtual'
import {
  Button,
  FailureNotice,
  MarkdownDelegateProvider,
  MarkdownText,
  StateDot,
  useRetryNotice,
} from '@deepseek-ai/dsh-client-ui-primitives/client'
import type { InputActions } from '@deepseek-ai/dsh-client-ui-conversation/client'
import type { ContextMenus } from '@deepseek-ai/dsh-client-ui-context-menu/client'
import type { PropsLocale } from '@deepseek-ai/dsh-client-ui-slots/client'
import type { SessionId } from '@deepseek-ai/dsh-session/types'
import { refFieldsOf } from '../../ref-grammar.ts'
import type { ReaderPanelLayout } from '../../contract.ts'
import { READING_POSITION_SAVE_MS, type HistoryEntry } from './reading-history.ts'
import { composeQuote, insertReaderQuote } from './compose-quote.ts'
import { MAX_PARSED_CITATION_PREFIX } from '../parsed-tab.ts'
import { buildAttachmentHtml } from './inert-document-html.tsx'
import { snapshotDocumentCss } from './document-css.ts'
import { usesPanelDrawers } from './layout.ts'
import { excerptPrefix } from './pdf-excerpt.ts'
import type { ReaderTabFace } from './reader-face.ts'
import type { HistoricalTextCitation } from './historical-citations.ts'
import { renderedRange, scrollToRenderedRange } from './rendered-range.ts'
import { indexTextNodes, textMatchRange } from './text-search.ts'
import { textMatchWindow, type TextMatches } from './text-document-bytes.ts'
import { createTextSearch, prepareTextDocument } from './text-document.ts'
import type { ReaderTranslationResult } from './ReaderTranslation.tsx'
import { ReaderExcerptActions, type ReaderTextSelection } from './ReaderExcerptActions.tsx'
import { ReaderFloatBar, ReaderToolbar } from './ReaderToolbar.tsx'
import type { ReaderIssue } from './ReaderIssues.tsx'
import { ReaderPanel } from './ReaderPanel.tsx'
import { ReaderDetails } from './ReaderDetails.tsx'
import { ReaderRecent } from './ReaderRecent.tsx'
import type { AttachmentSwitchOptions } from './use-attachment-switch.ts'
import css from './reader.module.css'

type Attachment = Omit<Awaited<ReturnType<ReaderTabFace['readTextAttachment']>>, 'data'> & {
  readonly text: string
  readonly fingerprint?: string
}

interface Props extends PropsLocale<'zoteroReader'> {
  readonly refString: string
  readonly title: string
  readonly sessionId: SessionId
  readonly tabSignal: AbortSignal
  readonly citation?: Pick<
    HistoricalTextCitation,
    'documentType' | 'textRange' | 'fingerprint' | 'textPrefix'
  >
  readonly read: ReaderTabFace['readTextAttachment']
  readonly history?: ReaderTabFace['history']
  readonly drafts?: ReaderTabFace['drafts']
  /** The published visits, selected at the slot root. */
  readonly visits?: readonly HistoryEntry[]
  readonly visible?: boolean
  readonly details?: ReaderTabFace['details']
  readonly readTitle?: ReaderTabFace['readTitle']
  readonly readNote?: ReaderTabFace['readNote']
  readonly readNoteImage?: ReaderTabFace['readNoteImage']
  readonly writeNote?: ReaderTabFace['writeNote']
  readonly citationCopy?: ReaderTabFace['citationCopy']
  readonly canExport?: boolean
  readonly resolve?: AttachmentSwitchOptions['resolve']
  readonly onSwitch?: AttachmentSwitchOptions['onSwitch']
  readonly translate?: ReaderTabFace['translate']
  readonly inputActions?: Pick<InputActions, 'insertQuote' | 'persistDraft'>
  readonly contextMenus?: ContextMenus
  /** Reports confirmed actions through a transient host notice. */
  readonly notify?: (text: string, tone?: 'success') => void
  /** Register the tab refresh command; returns its disposer. */
  readonly bindRefresh?: (refresh: () => void) => (() => void) | undefined
}

export function ReaderTextDocument({
  t,
  refString,
  title,
  sessionId,
  tabSignal,
  citation,
  read,
  history,
  drafts = createNoteDraftRepository(),
  visits,
  visible = true,
  details,
  readTitle,
  readNote,
  readNoteImage,
  writeNote,
  citationCopy,
  canExport,
  resolve,
  onSwitch,
  translate,
  inputActions,
  contextMenus,
  notify,
  bindRefresh,
}: Props) {
  const [attachment, setAttachment] = useState<Attachment>()
  const [failed, setFailed] = useState<
    'documentReadFailed' | 'documentTooLarge' | 'quoteAttachmentChanged'
  >()
  const [attempt, setAttempt] = useState(0)
  useEffect(() => bindRefresh?.(() => setAttempt((previous) => previous + 1)), [bindRefresh])
  const [outline, setOutline] = useState<readonly HTMLElement[]>([])
  const [outlineOpen, setOutlineOpen] = useState(false)
  const [outlineLayout, setOutlineLayout] = useState<ReaderPanelLayout>({})
  const [infoLayout, setInfoLayout] = useState<ReaderPanelLayout>({})
  const [rightPanel, setRightPanel] = useState<'details' | 'recent'>()
  const [drawers, setDrawers] = useState(false)
  const [findQuery, setFindQuery] = useState('')
  const deferredFindQuery = useDeferredValue(findQuery)
  const [searchResult, setSearchResult] = useState<{
    query: string
    index: ReturnType<typeof indexTextNodes>
    matches?: TextMatches
  }>()
  const [findIndex, setFindIndex] = useState(0)
  const [citationStatus, setCitationStatus] = useState<
    'documentCitationUnverified' | 'quoteAttachmentChanged' | 'documentCitationMissing'
  >()
  const readerNode = useRef<HTMLElement>(null)
  const lastPanel = useRef<'left' | 'right'>('right')
  const outlineTrigger = useRef<HTMLButtonElement>(null)
  const detailsTrigger = useRef<HTMLButtonElement>(null)
  const recentTrigger = useRef<HTMLButtonElement>(null)
  const stage = useRef<HTMLDivElement>(null)
  const body = useRef<HTMLDivElement>(null)
  const outlineContent = useRef<HTMLDivElement>(null)
  const outlineNav = useRef<HTMLElement>(null)
  const [outlineMargin, setOutlineMargin] = useState(0)
  const outlineVirtualizer = useVirtualizer({
    count: outline.length,
    getScrollElement: () => outlineContent.current,
    estimateSize: () => 30,
    overscan: 10,
    scrollMargin: outlineMargin,
  })
  const [snapshotRoot, setSnapshotRoot] = useState<ShadowRoot>()
  const mountSnapshot = useCallback((host: HTMLDivElement | null) => {
    setSnapshotRoot(host ? (host.shadowRoot ?? host.attachShadow({ mode: 'open' })) : undefined)
  }, [])
  const searchSession = useRef<{
    index: ReturnType<typeof indexTextNodes>
    worker: ReturnType<typeof createTextSearch>
  }>(undefined)
  const searchHighlightId = useId().replaceAll(':', '')
  const imageLabel = t('noteImage')
  const html = attachment?.format === 'html'
  const [snapshotReady, setSnapshotReady] = useState(false)
  useEffect(() => {
    setSnapshotReady(false)
    if (!html || !attachment || !snapshotRoot) return
    const mount = snapshotRoot.querySelector<HTMLElement>('[data-zotero-document-body]')
    const styles = snapshotRoot.querySelector<HTMLStyleElement>('[data-snapshot-styles]')
    if (!mount || !styles) return
    const controller = new AbortController()
    const signal = AbortSignal.any([controller.signal, tabSignal])
    void buildAttachmentHtml(attachment.text, imageLabel, signal)
      .then(({ content, stylesheets }) => {
        signal.throwIfAborted()
        styles.textContent = snapshotDocumentCss(stylesheets)
        mount.replaceChildren(content)
        setSnapshotReady(true)
      })
      .catch(() => {
        if (!signal.aborted) setFailed('documentReadFailed')
      })
    return () => {
      controller.abort()
      mount.replaceChildren()
      styles.textContent = ''
    }
  }, [attachment, html, imageLabel, snapshotRoot, tabSignal])
  const markdown = attachment?.format === 'markdown' ? attachment.text : undefined
  const labels = useMemo(
    () => ({
      code: { copyLabel: t('copy'), copiedLabel: t('copied') },
      footnotes: t('documentFootnotes'),
    }),
    [t],
  )
  const panelState = useRef({ outlineOpen, outlineLayout, rightPanel, infoLayout })
  panelState.current = { outlineOpen, outlineLayout, rightPanel, infoLayout }
  const queueSave = useRef<() => void>(() => undefined)
  const readingVisible = useRef(visible)
  readingVisible.current = visible
  const readingMetadata = useRef({ title, canSwitch: Boolean(resolve && onSwitch), details })
  readingMetadata.current = { title, canSwitch: Boolean(resolve && onSwitch), details }
  const updateReadingVisibility = useRef<() => void>(() => undefined)

  useEffect(() => {
    const node = stage.current
    const fingerprint = attachment?.fingerprint
    if (
      !node ||
      !body.current ||
      !history ||
      !fingerprint ||
      !attachment ||
      (html && !snapshotReady)
    )
      return
    const saved = history.restore(refString, fingerprint)
    if (saved?.textPosition !== undefined) {
      if (!citation) node.scrollTop = saved.textPosition * (node.scrollHeight - node.clientHeight)
      const info = saved.panels.info ? saved.panels.infoTab : undefined
      const { canSwitch, details } = readingMetadata.current
      const restoredPanel =
        canSwitch && (info === 'recent' || (info === 'details' && details)) ? info : undefined
      setOutlineOpen(
        saved.panels.outline && !(restoredPanel && usesPanelDrawers(readerNode.current)),
      )
      setOutlineLayout(saved.panels.outlineLayout ?? {})
      setInfoLayout(saved.panels.infoLayout ?? {})
      setRightPanel(restoredPanel)
    }
    let started: number | undefined
    let elapsed = saved?.readingSeconds ?? 0
    let visited: number | undefined
    let timer: ReturnType<typeof setTimeout> | undefined
    const save = () => {
      clearTimeout(timer)
      timer = undefined
      if (visited === undefined) return
      const { outlineOpen, outlineLayout, rightPanel, infoLayout } = panelState.current
      const extent = node.scrollHeight - node.clientHeight
      history.save({
        attachmentRef: refString,
        itemRef: attachment.parentRef,
        title: readingMetadata.current.title.slice(0, 500),
        format: attachment.format,
        itemTitle: history.currentVisits().find((entry) => entry.attachmentRef === refString)
          ?.itemTitle,
        fingerprint,
        textPosition: extent > 0 ? Math.min(1, Math.max(0, node.scrollTop / extent)) : 0,
        pageIndex: 0,
        pageOffset: 0,
        zoom: 1,
        fitMode: 'free',
        rotation: 0,
        panels: {
          outline: outlineOpen,
          outlineLayout,
          info: rightPanel !== undefined,
          infoTab: rightPanel,
          infoLayout,
        },
        readingSeconds:
          elapsed + (started === undefined ? 0 : (performance.now() - started) / 1000),
        lastVisitedAt: visited,
      })
    }
    const onVisibility = () => {
      if (readingVisible.current && !document.hidden) {
        if (started === undefined) {
          started = performance.now()
          visited = Date.now()
        }
      } else if (started !== undefined) {
        elapsed += (performance.now() - started) / 1000
        started = undefined
        save()
      }
    }
    const schedule = () => {
      if (started !== undefined) timer ??= setTimeout(save, READING_POSITION_SAVE_MS)
    }
    queueSave.current = schedule
    updateReadingVisibility.current = onVisibility
    document.addEventListener('visibilitychange', onVisibility)
    window.addEventListener('pagehide', save)
    onVisibility()
    schedule()
    return () => {
      save()
      document.removeEventListener('visibilitychange', onVisibility)
      window.removeEventListener('pagehide', save)
      queueSave.current = () => undefined
      updateReadingVisibility.current = () => undefined
    }
  }, [attachment, citation, history, html, refString, snapshotReady])

  useEffect(() => updateReadingVisibility.current(), [visible])
  useEffect(() => queueSave.current(), [infoLayout, outlineLayout, outlineOpen, rightPanel])

  useEffect(() => {
    const contentElement = outlineContent.current
    const nav = outlineNav.current
    if (!outlineOpen || !contentElement || !nav) return
    const measure = () => setOutlineMargin(nav.offsetTop)
    measure()
    if (typeof ResizeObserver !== 'function') return
    const observer = new ResizeObserver(measure)
    observer.observe(contentElement)
    return () => observer.disconnect()
  }, [outline.length, outlineLayout, outlineOpen])

  useEffect(() => {
    const controller = new AbortController()
    const signal = AbortSignal.any([controller.signal, tabSignal])
    setFailed(undefined)
    setAttachment(undefined)
    const load = async () => {
      try {
        signal.throwIfAborted()
        const { data, eof, ...file } = await read(sessionId, refString, signal)
        signal.throwIfAborted()
        const prepared = await prepareTextDocument(
          data,
          eof,
          signal,
          file.format === 'markdown' ? imageLabel : undefined,
          file.format === 'markdown',
        )
        signal.throwIfAborted()
        setAttachment({ ...file, ...prepared, eof })
      } catch (error) {
        if (signal.aborted) return
        const code = error && typeof error === 'object' && 'code' in error ? error.code : undefined
        setFailed(
          code === 'workspace-file/too-large'
            ? 'documentTooLarge'
            : code === 'zotero/text-attachment-changed'
              ? 'quoteAttachmentChanged'
              : 'documentReadFailed',
        )
      }
    }
    void load()
    return () => controller.abort()
  }, [attempt, imageLabel, read, refString, sessionId, tabSignal])

  useEffect(() => {
    const node = readerNode.current
    if (!node || typeof ResizeObserver !== 'function') return
    const measure = () => {
      if (!node.clientWidth) return
      const overlay = usesPanelDrawers(node)
      setDrawers(overlay)
      if (overlay && panelState.current.outlineOpen && panelState.current.rightPanel) {
        if (lastPanel.current === 'left') setRightPanel(undefined)
        else setOutlineOpen(false)
      }
    }
    const observer = new ResizeObserver(measure)
    measure()
    observer.observe(node)
    return () => observer.disconnect()
  }, [attachment, failed])

  useEffect(() => {
    if (!attachment || !body.current) return
    const root = body.current
    setOutline(
      Array.from(root.querySelectorAll<HTMLElement>('h1,h2,h3,h4,h5,h6')).filter((heading) =>
        Boolean(heading.textContent?.trim()),
      ),
    )
  }, [attachment, html, markdown, snapshotReady])

  useEffect(() => {
    const disposeSearch = () => {
      searchSession.current?.worker.dispose()
      searchSession.current = undefined
    }
    tabSignal.addEventListener('abort', disposeSearch, { once: true })
    return () => {
      tabSignal.removeEventListener('abort', disposeSearch)
      disposeSearch()
    }
  }, [attachment, html, markdown, snapshotReady, tabSignal])

  useEffect(() => {
    if (tabSignal.aborted || !attachment || !body.current || (html && !snapshotReady)) return
    const query = deferredFindQuery.trim()
    setSearchResult(undefined)
    setFindIndex(0)
    if (!query) return
    if (!searchSession.current) {
      const index = indexTextNodes(body.current)
      searchSession.current = { index, worker: createTextSearch(index.text) }
    }
    const { index, worker } = searchSession.current
    const controller = new AbortController()
    const signal = AbortSignal.any([controller.signal, tabSignal])
    void worker.search(query, signal).then(
      (matches) => {
        if (!signal.aborted) setSearchResult({ query, index, matches })
      },
      () => {
        if (signal.aborted) return
        setSearchResult({ query, index })
        notify?.(t('documentFindFailed'))
      },
    )
    return () => controller.abort()
  }, [attachment, deferredFindQuery, html, markdown, notify, snapshotReady, t, tabSignal])

  const findResult = searchResult?.query === findQuery.trim() ? searchResult : undefined
  const findCount = findResult?.matches?.count ?? 0
  const paintPage = Math.floor(findIndex / 256)
  useEffect(() => {
    const registry = globalThis.CSS?.highlights
    if (!findResult?.matches?.count || !registry || typeof Highlight !== 'function') return
    const name = `zotero-reader-search-${searchHighlightId}`
    const ranges: Range[] = []
    const first = paintPage * 256
    for (const offset of textMatchWindow(findResult.matches, first, 256)) {
      const range = textMatchRange(findResult.index, offset, findResult.query.length)
      if (range) ranges.push(range)
    }
    const highlight = new Highlight(...ranges)
    registry.set(name, highlight)
    return () => {
      if (registry.get(name) === highlight) registry.delete(name)
    }
  }, [findResult, paintPage, searchHighlightId])

  useEffect(() => {
    if (!findResult?.matches) return
    const offset = textMatchWindow(findResult.matches, findIndex, 1).next().value
    if (offset === undefined) return
    const range = textMatchRange(findResult.index, offset, findResult.query.length)
    if (!range) return
    scrollToRenderedRange(range, stage.current)
    const registry = globalThis.CSS?.highlights
    if (!registry || typeof Highlight !== 'function') return
    const name = `zotero-reader-current-search-${searchHighlightId}`
    const highlight = new Highlight(range)
    registry.set(name, highlight)
    return () => {
      if (registry.get(name) === highlight) registry.delete(name)
    }
  }, [findIndex, findResult, searchHighlightId])

  useEffect(() => {
    setCitationStatus(undefined)
    const root = body.current
    if (!citation || !attachment || !root || (html && !snapshotReady)) return
    if (!citation.fingerprint || !attachment.fingerprint) {
      setCitationStatus('documentCitationUnverified')
      return
    }
    if (
      citation.fingerprint !== attachment.fingerprint ||
      citation.documentType !== attachment.format
    ) {
      setCitationStatus('quoteAttachmentChanged')
      return
    }
    const range = renderedRange(root, citation.textRange)
    if (!range || (citation.textPrefix && !range.toString().startsWith(citation.textPrefix))) {
      setCitationStatus('documentCitationMissing')
      return
    }
    scrollToRenderedRange(range, stage.current)
    notify?.(t('documentCitationFound'))
    const registry = globalThis.CSS?.highlights
    if (!registry || typeof Highlight !== 'function') return
    const name = 'zotero-reader-cited-text'
    const marks = registry.get(name) ?? new Highlight()
    marks.add(range)
    registry.set(name, marks)
    return () => {
      marks.delete(range)
      if (!marks.size && registry.get(name) === marks) registry.delete(name)
    }
  }, [attachment, citation, html, markdown, snapshotReady, notify, t])

  const closeOutline = () => {
    setOutlineOpen(false)
    requestAnimationFrame(() => {
      if (outlineTrigger.current?.isConnected) outlineTrigger.current.focus({ preventScroll: true })
    })
  }
  const closeInfo = () => {
    const trigger = rightPanel === 'recent' ? recentTrigger : detailsTrigger
    setRightPanel(undefined)
    requestAnimationFrame(() => {
      if (trigger.current?.isConnected) trigger.current.focus({ preventScroll: true })
    })
  }
  const switchOptions = resolve &&
    onSwitch && { resolve, onSwitch, tabSignal, switchingDisabled: false }
  const panel =
    switchOptions &&
    (rightPanel === 'recent' && history
      ? 'recent'
      : rightPanel === 'details' && details
        ? 'details'
        : undefined)
  const showOutline = outlineOpen && outline.length > 0
  const outlineItems = showOutline ? outlineVirtualizer.getVirtualItems() : []
  const outlineHeight = showOutline
    ? Math.max(0, outlineVirtualizer.getTotalSize() - outlineMargin)
    : 0
  const modal = drawers && (showOutline || panel !== undefined)
  const closeFind = () => {
    setFindQuery('')
  }
  // Declared before the loading/error returns so the hook order stays stable.
  const issues = useMemo<readonly ReaderIssue[]>(() => {
    const next: ReaderIssue[] = []
    if (attachment !== undefined && !attachment.eof)
      next.push({ text: t('documentPartial'), tone: 'warning' })
    if (citationStatus) next.push({ text: t(citationStatus), tone: 'warning' })
    return next
  }, [attachment, citationStatus, t])
  const retryNotice = useRetryNotice(
    failed === undefined ? undefined : t(failed),
    failed === undefined && attachment === undefined,
    () => setAttempt((previous) => previous + 1),
  )

  if (retryNotice.message !== undefined)
    return (
      <section ref={readerNode} aria-label={title} className={css.reader}>
        <div className={css.documentState}>
          <FailureNotice
            message={retryNotice.message}
            retryLabel={t('retry')}
            retryBusy={retryNotice.retryBusy}
            retryFailed={retryNotice.retryFailed}
            onRetry={retryNotice.onRetry}
          />
        </div>
      </section>
    )
  if (!attachment)
    return (
      <section ref={readerNode} aria-label={title} className={css.reader}>
        <p role="status" className={css.documentState} aria-busy="true">
          <StateDot state="ongoing" size={28} />
          {t('documentLoading')}
        </p>
      </section>
    )

  const quote = (
    selection: ReaderTextSelection,
    result?: ReaderTranslationResult,
    screenshot = false,
  ) => {
    if (!inputActions || tabSignal.aborted) return false
    const text = result
      ? `${selection.text}\n\n${t('translationResult')}\n${result.text}`
      : selection.text
    const identity = refFieldsOf(refString)
    const provenance = {
      attachmentRef: refString,
      title,
      itemRef: attachment.parentRef,
      instanceId: identity?.serverId,
      libraryRef: identity && `zotero://${identity.libraryType}/${identity.libraryId}/`,
      documentType: attachment.format,
      fingerprint: attachment.fingerprint,
      ...(selection.truncated && { excerptTruncated: true }),
      ...(result && { translation: { target: result.target, engine: result.engine } }),
      precision: 'text',
      sourceType: screenshot ? 'screenshot' : 'selection',
      textRange: { start: selection.start, end: selection.start + selection.text.length },
      textPrefix: excerptPrefix(selection.text, MAX_PARSED_CITATION_PREFIX),
    }
    const draft = composeQuote(
      [
        t('quoteDocumentSource', { ref: refString }),
        text,
        selection.truncated && t('quoteBatchTruncated'),
      ],
      provenance,
    )
    const label = t(result ? 'translationQuote' : screenshot ? 'documentCapture' : 'quote')
    return insertReaderQuote(inputActions, draft, { title, label, body: text })
  }

  const moveFind = (backwards: boolean) => {
    if (findCount === 0) return
    setFindIndex((current) => (current + findCount + (backwards ? -1 : 1)) % findCount)
  }
  const findStatus = findQuery.trim()
    ? !findResult
      ? { state: 'pending' as const, current: 0, total: 0 }
      : findCount === 0
        ? { state: 'not-found' as const, current: 0, total: 0 }
        : { state: 'found' as const, current: findIndex + 1, total: findCount }
    : undefined
  // Prefix highlight names by instance and target matched elements through `*`
  // to keep each mounted document's registration separate.
  const highlightStyles =
    `*::highlight(zotero-reader-search-${searchHighlightId})` +
    '{background-color:var(--dsw-alias-bg-document-selection);text-decoration:underline}' +
    `*::highlight(zotero-reader-current-search-${searchHighlightId})` +
    '{text-decoration:underline 2px var(--dsw-alias-border-selected)}'

  return (
    <section
      ref={readerNode}
      className={css.reader}
      aria-label={title}
      onKeyDown={(event) => {
        if (
          modal &&
          event.key === 'Escape' &&
          !event.defaultPrevented &&
          !event.nativeEvent.isComposing
        ) {
          event.preventDefault()
          event.stopPropagation()
          if (panel) closeInfo()
          else closeOutline()
        }
      }}
    >
      <ReaderToolbar
        t={t}
        title={title}
        issues={issues}
        outlineOpen={showOutline}
        outlineRef={outlineTrigger}
        onToggleOutline={
          outline.length > 0
            ? () => {
                if (outlineOpen) closeOutline()
                else {
                  lastPanel.current = 'left'
                  if (usesPanelDrawers(readerNode.current)) setRightPanel(undefined)
                  setOutlineOpen(true)
                }
              }
            : undefined
        }
        details={
          switchOptions && details
            ? {
                open: panel === 'details',
                buttonRef: detailsTrigger,
                toggle: () => {
                  if (panel === 'details') closeInfo()
                  else {
                    lastPanel.current = 'right'
                    if (usesPanelDrawers(readerNode.current)) setOutlineOpen(false)
                    setRightPanel('details')
                  }
                },
              }
            : undefined
        }
        recent={
          switchOptions && history
            ? {
                open: panel === 'recent',
                buttonRef: recentTrigger,
                toggle: () => {
                  if (panel === 'recent') closeInfo()
                  else {
                    lastPanel.current = 'right'
                    if (usesPanelDrawers(readerNode.current)) setOutlineOpen(false)
                    setRightPanel('recent')
                  }
                },
              }
            : undefined
        }
      />
      <div className={css.documentAside}>
        <ReaderExcerptActions
          t={t}
          body={body}
          shadowRoot={snapshotRoot}
          title={title}
          tabSignal={tabSignal}
          translate={
            translate && ((text, target, signal) => translate({ sessionId, text, target }, signal))
          }
          onQuote={inputActions && quote}
          contextMenus={contextMenus}
          notify={notify}
        />
      </div>
      <div className={css.body}>
        {modal && (
          <div
            className={css.drawerMask}
            aria-hidden="true"
            onClick={panel ? closeInfo : closeOutline}
          />
        )}
        {showOutline && (
          <ReaderPanel
            t={t}
            side="left"
            drawer={drawers}
            onClose={closeOutline}
            label={t('outline')}
            layout={outlineLayout}
            save={setOutlineLayout}
            contentRef={outlineContent}
          >
            <nav ref={outlineNav} aria-label={t('outline')}>
              <ul
                className={css.outlineEntries}
                style={{ height: outlineHeight, position: 'relative' }}
              >
                {outlineItems.map((item) => {
                  const heading = outline[item.index]!
                  return (
                    <li
                      key={item.key}
                      ref={outlineVirtualizer.measureElement}
                      data-index={item.index}
                      aria-setsize={outline.length}
                      aria-posinset={item.index + 1}
                      style={{
                        position: 'absolute',
                        insetInlineStart: 0,
                        top: 0,
                        width: '100%',
                        transform: `translateY(${item.start - outlineMargin}px)`,
                      }}
                    >
                      <div className={css.outlineRow} data-level={heading.tagName.slice(1)}>
                        <Button
                          size="sm"
                          className={css.outlineEntry}
                          title={heading.textContent ?? undefined}
                          onClick={() => heading.scrollIntoView({ block: 'start' })}
                        >
                          <span className={css.outlineLabel}>
                            {excerptPrefix(heading.textContent ?? '', 200)}
                          </span>
                        </Button>
                      </div>
                    </li>
                  )
                })}
              </ul>
            </nav>
          </ReaderPanel>
        )}
        <div className={css.pageArea}>
          <div
            ref={stage}
            className={css.documentStage}
            inert={modal}
            onScroll={() => queueSave.current()}
          >
            <article className={`${css.documentPaper}${html ? ` ${css.documentPaperWide}` : ''}`}>
              {html ? (
                <div ref={mountSnapshot} className={css.documentHtml}>
                  {snapshotRoot &&
                    createPortal(
                      <>
                        <style>{`[data-zotero-document]{display:flow-root;color-scheme:light;background:Canvas;color:CanvasText}${highlightStyles}*::highlight(zotero-reader-cited-text){background-color:var(--dsw-alias-bg-document-selection);text-decoration:underline}`}</style>
                        <style data-snapshot-styles="" />
                        <div data-zotero-document="">
                          <div ref={body} tabIndex={0} data-zotero-document-body="" />
                        </div>
                      </>,
                      snapshotRoot,
                    )}
                </div>
              ) : (
                <div ref={body} tabIndex={0} className={css.documentText}>
                  {markdown === undefined ? (
                    <pre className={css.plainText}>{attachment.text}</pre>
                  ) : (
                    <MarkdownDelegateProvider>
                      <MarkdownText text={markdown} labels={labels} omitHtml />
                    </MarkdownDelegateProvider>
                  )}
                </div>
              )}
            </article>
          </div>
          <ReaderFloatBar
            t={t}
            query={findQuery}
            findStatus={findStatus}
            findLabel={t('documentFind')}
            onQuery={setFindQuery}
            onFind={moveFind}
            onCloseSearch={closeFind}
            inert={modal}
          />
        </div>
        {panel && switchOptions && (
          <ReaderPanel
            t={t}
            side="right"
            drawer={drawers}
            onClose={closeInfo}
            label={t(panel === 'details' ? 'details' : 'recentReading')}
            layout={infoLayout}
            save={setInfoLayout}
          >
            {panel === 'details' && details && (
              <ReaderDetails
                {...switchOptions}
                t={t}
                sessionId={sessionId}
                documentRef={refString}
                details={details}
                rememberTitles={history?.rememberTitles}
                drafts={drafts}
                readNote={readNote}
                readNoteImage={readNoteImage}
                writeNote={writeNote}
                translate={translate}
                citationCopy={citationCopy}
                canExport={canExport}
                inputActions={inputActions}
                contextMenus={contextMenus}
                notify={notify}
              />
            )}
            {panel === 'recent' && history && (
              <ReaderRecent
                {...switchOptions}
                t={t}
                sessionId={sessionId}
                documentRef={refString}
                visits={visits ?? []}
                persistence={history.persistenceOf(visits ?? [])}
                resetVisits={history.reset}
                readTitle={readTitle}
                rememberTitles={history.rememberTitles}
                notify={notify}
              />
            )}
          </ReaderPanel>
        )}
      </div>
      <style>{highlightStyles}</style>
    </section>
  )
}
