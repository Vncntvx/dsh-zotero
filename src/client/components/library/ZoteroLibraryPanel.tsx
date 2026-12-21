import {
  LibraryPreferencesContext,
  useLibraryPreferenceSource,
  useLibraryPreferences,
  type LibraryPreferenceSource,
} from '../../library-preferences.tsx'
/**
 * The Zotero library panel: a session-scoped right-sidebar tab. It covers the
 * library selector, the collection tree, saved searches, the trash, paged
 * item lists with search and sort, and an inspector whose attachments open in
 * the right sidebar. It mounts while its entry is selected, so requests stop
 * when the panel closes.
 *
 * The pane-tab slot binds the panel to one conversation: file reads open in
 * that session's right reader.
 */

import { useCallback, useEffect, useMemo, useRef, useState, type Ref } from 'react'
import clsx from 'clsx'
import { fileAddressFor } from '@deepseek-ai/dsh-util-workspace-path'
import { selectSessionDirectory } from '@deepseek-ai/dsh-api-session-controller/client/directories'
import type { InjectFace, PropsLocale, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots/client'
import type { RemoteResult } from '@deepseek-ai/dsh-api-remotes/client'
import type { InputActions } from '@deepseek-ai/dsh-client-ui-conversation/client'
import {
  Button,
  IconChevronDownOutlineRegular,
  IconChevronsUpDownOutlineMedium,
  IconDeliverDocRegular,
  IconEllipsisOutlineMedium,
  IconRefreshOutlineMedium,
  IconSearchOutlineMedium,
  IconWarningOutlineRegular,
  Input,
  Menu,
  SegmentedControl,
  StateDot,
  Tooltip,
  type MenuEntry,
} from '@deepseek-ai/dsh-client-ui-primitives/client'
import { IconButton } from '../IconButton.tsx'
import tipCss from '../tip.module.css'
import { useLabelVisible } from '../useLabelVisible.ts'
import type { ParsedDocuments } from '../../parsed-documents.ts'
import type { AnswerLanguageSource } from '../../answer-language.ts'
import type {} from '@deepseek-ai/dsh-client-ui-session/client'
import type {} from '@deepseek-ai/dsh-client-ui-layout/client'
import type {} from '@deepseek-ai/dsh-client-ui-sidebar/client'
import type {
  SupportedLocalLibrary,
  ZoteroAttachmentLocationView,
  ZoteroRemoteContract,
  ZoteroStatusView,
  ZoteroUrlPdfView,
  ZoteroLibraryWriteResultView,
} from '../../../contract.ts'
import type { ZoteroLocaleKey } from '../../locales.ts'
import { ZoteroSurfaceBoundary } from '../ZoteroSurfaceBoundary.tsx'
import { useZoteroProbe } from '../useZoteroProbe.ts'
import { writeStatusLabel } from '../write-label.ts'
import { useLibraryFeed } from './useLibraryFeed.ts'
import { libraryTargetOf } from '../../library-tab.ts'
import { useJournalMetrics, type JournalMetricsNotice } from './useJournalMetrics.ts'
import { useItemTypeVocabulary } from './use-item-type-labels.ts'
import type { LibraryFeedFace, LibraryPanelWireFace } from './library-feed-types.ts'
import { clearLibraryConversationState } from './library-storage.ts'
import type { LibraryViewStore } from './library-view-store.ts'
import { LIBRARY_SORTS, libraryKeyOf, type LibrarySelectorState } from './library-model.ts'
import { LibraryTree } from './LibraryTree.tsx'
import { LibraryItemList } from './LibraryItemList.tsx'
import { LibraryRecentList } from './LibraryRecentList.tsx'
import {
  useDocumentParseSurface,
  type DocumentParseSurfacePort,
} from '../../enrichment/parse-surface.tsx'
import { LibraryInspector } from './LibraryInspector.tsx'
import { LibraryFilters } from './LibraryFilters.tsx'
import { LibraryTagPicker } from './LibraryTagPicker.tsx'
import type { ZoteroAttachmentRowView } from '../../../contract.ts'
import css from './library.module.css'
import noticeCss from '../notice.module.css'
import type { ReaderNoteOpener, ReaderOpener } from '../../reader/register.ts'

/**
 * The injected face: the panel's wire calls plus the right-sidebar opener. The
 * panel mounts beside the session (right sidebar), so the harness's
 * session-adjacent seams — the right reader for local files and the session
 * composer for the chat actions — are always reachable.
 */
export interface ZoteroLibraryPanelFace extends LibraryPanelWireFace {
  readonly changes?: import('./library-changes.ts').SubscribeLibraryChanges
  readonly openReader?: ReaderOpener
  readonly openReaderNote?: ReaderNoteOpener
  readonly readingVisits?: import('../../reader/reading-history.ts').ReadingVisits
  /**
   * The panel's in-memory view cache. The client registration owns it and
   * disposes it with the registration, so a panel never outlives its cache and
   * two instances never share one.
   */
  readonly viewStore: LibraryViewStore
  readonly parse?: DocumentParseSurfacePort
  /** The client locale service, used by the panels to name the answer language. */
  readonly locale: AnswerLanguageSource
  /** The parsed-document provider, for badge invalidation on commit/discard. */
  readonly parsedDocuments?: ParsedDocuments
  readonly readUrlPdf?: (
    request: { ref: string },
    signal: AbortSignal,
  ) => Promise<RemoteResult<ZoteroUrlPdfView>>
  readonly releaseUrlPdf?: (lease: string) => Promise<void>
  readonly restoreItem?: (
    request: import('../../../contract.ts').ZoteroLibraryRestoreRequestView,
    signal?: AbortSignal,
  ) => Promise<RemoteResult<ZoteroLibraryWriteResultView>>
  readonly writeItemTags?: (
    request: import('../../../contract.ts').ZoteroLibraryWriteItemTagsRequestView,
    signal?: AbortSignal,
  ) => Promise<RemoteResult<ZoteroLibraryWriteResultView>>
  readonly writeItemCollections?: (
    request: import('../../../contract.ts').ZoteroLibraryWriteItemCollectionsRequestView,
    signal?: AbortSignal,
  ) => Promise<RemoteResult<ZoteroLibraryWriteResultView>>
  readonly forgetPdf?: (address: string) => void
  readonly trackPdf?: (address: string, lease: string, ref: string) => void
  readonly preferenceSource?: LibraryPreferenceSource
  readonly journalMetrics?: ZoteroRemoteContract['journalMetrics']
  readonly bindRefresh?: (
    sessionId: string,
    tabId: string,
    refresh: () => void,
    clear: () => void,
  ) => () => void
  readonly status: () => Promise<RemoteResult<ZoteroStatusView>>
  readonly resolveAttachment: (ref: string) => Promise<RemoteResult<ZoteroAttachmentLocationView>>
  readonly openResource: (url: string) => void
  /**
   * Opens a parsed artifact as its own right-sidebar tab, named after the item
   * rather than the attachment file; absent while enrichment is off.
   */
  readonly openParsed?: (
    attachment: ZoteroAttachmentRowView,
    title: string,
    itemRef: string,
  ) => void
  /** Opens the session's parsed-document manager tab. */
  readonly openParsedManager?: () => void
}

export type ZoteroLibraryPanelProps = PropsRuntime<'sidebar.right.pane.tab'> &
  InjectFace<ZoteroLibraryPanelFace> &
  PropsLocale<'zotero'>

/**
 * The host's refusal text when `openResource` reaches a right sidebar that has
 * no session surface mounted (`@deepseek-ai/dsh-client-ui-sidebar-right`,
 * `src/client/service.ts`: `throw new Error('sidebarRight: no session surface
 * is mounted')`). Upstream ships no error code for that arm, so the message is
 * the only discriminator; DN-9 records the check that keeps this honest.
 */
export const NO_SESSION_SURFACE_REFUSAL = 'no session surface is mounted'

function ParsedManagerButton({
  t,
  labelRef,
  open,
  disabled = false,
}: {
  readonly t: PropsLocale<'zotero'>['t']
  readonly labelRef: Ref<HTMLSpanElement>
  readonly open: () => void
  readonly disabled?: boolean
}) {
  return (
    <Button
      variant="ghost"
      size="sm"
      aria-label={t('libraryParsedManager')}
      onClick={open}
      disabled={disabled}
    >
      <IconDeliverDocRegular size={14} className={css.parsedManagerIcon} />
      <span ref={labelRef} className={css.parsedManagerLabel}>
        {t('libraryParsedManager')}
      </span>
    </Button>
  )
}

export function ZoteroLibraryPanel(props: ZoteroLibraryPanelProps) {
  const { t } = props
  const client = props.useZoteroClient()
  const accepted = useLibraryPreferenceSource(props.preferenceSource)
  return (
    <ZoteroSurfaceBoundary t={t} surface="library" report={client.reportClientError}>
      {accepted.error ? (
        <div className={css.configState} role="alert">
          <IconWarningOutlineRegular size={20} className={css.configIcon} />
          <p className={css.configTitle}>{t('libraryConfigErrorTitle')}</p>
          <p className={css.configDetail}>{accepted.error}</p>
        </div>
      ) : !accepted.preferences ? (
        <div className={css.configState} role="status">
          <StateDot state="ongoing" size={16} />
          <p className={css.configDetail}>{t('libraryConfigLoading')}</p>
        </div>
      ) : (
        <LibraryPreferencesContext.Provider value={accepted}>
          <ZoteroLibraryPanelBody {...props} />
        </LibraryPreferencesContext.Provider>
      )}
    </ZoteroSurfaceBoundary>
  )
}

/** The sort/direction pairs the select offers, in toolbar order. */
const SORT_OPTIONS: readonly {
  sort: (typeof LIBRARY_SORTS)[number]
  direction: 'asc' | 'desc'
}[] = LIBRARY_SORTS.flatMap((sort) =>
  (['desc', 'asc'] as const).map((direction) => ({ sort, direction })),
)

/** The label each sort field renders. */
const SORT_LABELS = {
  dateModified: 'librarySortDateModified',
  dateAdded: 'librarySortDateAdded',
  date: 'librarySortDate',
  title: 'librarySortTitle',
  creator: 'librarySortCreator',
} as const satisfies Record<(typeof LIBRARY_SORTS)[number], ZoteroLocaleKey>

/** The compact spelling each field uses in a narrow toolbar. */
const SORT_SHORT_LABELS = {
  dateModified: 'librarySortShortDateModified',
  dateAdded: 'librarySortShortDateAdded',
  date: 'librarySortShortDate',
  title: 'librarySortShortTitle',
  creator: 'librarySortShortCreator',
} as const satisfies Record<(typeof LIBRARY_SORTS)[number], ZoteroLocaleKey>

/** The single value encoding shared by the options and the controlled value. */
function sortValueOf(sort: (typeof LIBRARY_SORTS)[number], direction: 'asc' | 'desc'): string {
  return `${sort}:${direction}`
}

/** The sort select's decoder: only a listed value can reach the feed state. */
const SORT_BY_VALUE = new Map(
  SORT_OPTIONS.map((option) => [sortValueOf(option.sort, option.direction), option]),
)

function ZoteroLibraryPanelBody(props: ZoteroLibraryPanelProps) {
  const { item, t } = props
  const managerLabelRef = useRef<HTMLSpanElement>(null)
  const managerLabelVisible = useLabelVisible(managerLabelRef)
  const [diagMenuOpen, setDiagMenuOpen] = useState(false)
  const accepted = useLibraryPreferences()
  const tabInfo = props.useTabInfo?.()
  const address = tabInfo?.tab.navigation?.address
  const target = useMemo(() => libraryTargetOf(address), [address])
  const occurrenceSignal = useMemo(
    () => tabInfo?.tab.signal ?? new AbortController().signal,
    [tabInfo?.tab.signal],
  )
  const sessionRemoved = props.useSession((snapshot) => snapshot.removed)
  const [cleanupError, setCleanupError] = useState<string>()
  const sessionKey = props.sessionId
  // The cached payload is read before the probe knows the instance, so the key
  // is the pre-probe spelling; once connected the read is exact.
  const initialView = useMemo(
    () => props.viewStore.sessionView(undefined, sessionKey),
    [props.viewStore, sessionKey],
  )

  // The connectivity lamp: the shared probe hook owns the in-flight, unmount,
  // and rejection guards. One probe on open, another on every refresh.
  // Browse uses the global resource because the gateway resolves no session ID
  // from that request. Check access before probing and show one localized
  // notice when access is denied.
  const canBrowse = props.useRemoteAccess('zotero/browse')
  const {
    state: probeState,
    settled,
    runProbe,
  } = useZoteroProbe(props.status, {
    initialAutoRun: true,
    initialData: initialView?.lastProbeData,
    enabled: canBrowse,
  })

  // The feed and filters rail share this narrow input.
  const face = useMemo<LibraryFeedFace>(
    () => ({
      collectionPath: props.collectionPath,
      browse: props.browse,
      search: props.search,
      item: props.item,
      readItem: props.readItem,
      holdItem: props.holdItem,
      childPage: props.childPage,
      invalidate: props.invalidate,
      invalidateLibrary: props.invalidateLibrary,
      setInstance: props.setInstance,
    }),
    [
      props.collectionPath,
      props.browse,
      props.search,
      props.item,
      props.readItem,
      props.holdItem,
      props.childPage,
      props.invalidate,
      props.invalidateLibrary,
      props.setInstance,
    ],
  )
  const connected = probeState.data?.connected === true
  // A cached snapshot paints the lamp; only this mount's own answer opens the
  // wire. An offline or failed probe therefore never sends a first batch.
  const instanceMismatch =
    settled && connected && target !== undefined && target.serverId !== probeState.data?.serverId
  const confirmed = settled && connected && canBrowse && !instanceMismatch
  // Item types are a static Zotero schema listing shared by the filter menu,
  // the list rows, and the inspector eyebrow. One read here, above the panes,
  // so a scope change (which remounts the rail) never repeats the walk.
  const itemTypes = useItemTypeVocabulary(face, t, connected)
  // The chat actions ride the session-scope input face; the pane-tab runtime
  // always carries it (session scope).
  const inputActions: InputActions | undefined = props.inputActions
  // Lanes read the wire only through a confirmed connection: an offline or
  // failed probe gates every request, and the body renders the offline note.
  const memory = props.viewStore.viewMemory(
    occurrenceSignal,
    probeState.data?.serverId ?? '',
    props.sessionId,
  )
  const feed = useLibraryFeed(
    face,
    confirmed ? probeState.data?.serverId : undefined,
    confirmed && !sessionRemoved,
    props.sessionId,
    props.viewStore,
    accepted.preferences,
    memory,
    tabInfo?.tab.visible ?? true,
    initialView,
    props.changes,
    target,
  )
  // The session view's only writer: the detail payload and the probe snapshot
  // are one record, so neither can clear the other through a partial merge.
  useEffect(() => {
    const inspector = feed.inspector?.phase === 'ready' ? feed.inspector : undefined
    const serverKey = probeState.data?.serverId ?? ''
    if (inspector === undefined && probeState.data === undefined) {
      props.viewStore.clearSessionView(serverKey, props.sessionId)
      return
    }
    props.viewStore.writeSessionView(serverKey, props.sessionId, {
      inspector,
      lastProbeData: probeState.data,
    })
  }, [feed.inspector, probeState.data, props.sessionId, props.viewStore])
  useEffect(() => {
    if (feed.refreshToken > 0) void runProbe()
  }, [feed.refreshToken, runProbe])

  // `props.sessionId` identifies this tab's conversation and scopes its file reads.
  const {
    resolveAttachment,
    openReader,
    readUrlPdf: readUrlPdfRequest,
    trackPdf,
    forgetPdf,
    releaseUrlPdf,
    bindRefresh,
  } = props
  const { refresh, clearPosition, selectScope: selectFeedScope } = feed
  const tab = tabInfo?.tab
  // A removed session owns no view; the panel unmounts in the same batch, so
  // this is best effort — the plugin teardown clears whatever it misses.
  useEffect(() => {
    if (sessionRemoved) {
      try {
        // A deleted conversation leaves nothing behind: the occurrence state,
        // every instance's cached payload for it, and the durable position.
        props.viewStore.clearConversation(props.sessionId)
        props.viewStore.clearSessionView('', props.sessionId)
        clearLibraryConversationState(props.sessionId)
      } catch (error) {
        setCleanupError(String(error))
      }
    }
  }, [sessionRemoved, props.sessionId, props.viewStore])
  const cwd = props.useSessions((snapshot) => selectSessionDirectory(snapshot, props.sessionId))
  const client = props.useZoteroClient()
  // The citation export, the attachment lookup, and the desktop hand-off are
  // global-resource actions, so each answers the global grant separately: a
  // peer that may read the library but not export it keeps the list and loses
  // the export control.
  const canExport = props.useRemoteAccess('zotero/export')
  const canResolveAttachment = props.useRemoteAccess('zotero/resolveAttachment')
  const canReadNote = props.useRemoteAccess('zotero/readerNote')
  const openReaderNote = canReadNote ? props.openReaderNote : undefined
  const canReadUrlPdf = props.useRemoteAccess('zotero/readUrlPdf')
  const canOpenProtocol = props.useRemoteAccess('zotero/openProtocol')
  const canQueryMetrics = props.useRemoteAccess('zotero/journalMetrics')
  const metricsEnabled = canQueryMetrics && accepted.preferences?.journalMetricsEnabled === true
  const inspected =
    feed.inspector?.phase === 'ready' && feed.inspector.detail.ref === feed.selectedRef
      ? feed.inspector.detail
      : undefined
  const pageItems = feed.list.phase === 'ready' ? feed.list.items : undefined
  const listOrder = accepted.preferences?.journalMetricListOrder
  const selectedJournal = accepted.preferences?.journalMetricDetailFields.length
    ? inspected
      ? inspected.publicationTitle
      : pageItems?.find((item) => item.ref === feed.selectedRef)?.publicationTitle
    : undefined
  const notifyJournalMetrics = useCallback(
    (notice: JournalMetricsNotice) => client.notifySurface(t(notice)),
    [client, t],
  )
  const metrics = useJournalMetrics(
    metricsEnabled && confirmed && !sessionRemoved && tabInfo?.tab.visible !== false
      ? props.journalMetrics
      : undefined,
    `${accepted.preferences?.easyScholarSecretKeyRef ?? ''}:${accepted.journalCredentialRevision ?? 0}`,
    accepted.journalRefreshRevision ?? 0,
    [
      ...(accepted.preferences?.journalMetricDetailFields ?? []).map((field) => `detail:${field}`),
      ...(listOrder?.international ?? []).map((field) => `international:${field}`),
      ...(listOrder?.chineseCore ?? []).map((field) => `chineseCore:${field}`),
    ].join(','),
    listOrder && (listOrder.international.length || listOrder.chineseCore.length)
      ? pageItems
      : undefined,
    selectedJournal,
    notifyJournalMetrics,
  )
  const canStartParse = props.useAccess('zotero/startDocumentParse')
  const canReadArtifact = props.useAccess('zotero/documentArtifact')
  const canReadParseReceipt = props.useAccess('zotero/documentParseReceipt')
  const canListParseJobs = props.useAccess('job/list')
  const canFollowParseJobs = props.useAccess('job/follow')
  const canCancelParse = props.useAccess('job/kill')
  const parseSurface = useDocumentParseSurface(
    props.parse,
    {
      sessionId: props.sessionId,
      sessionAllowed: !sessionRemoved,
      startAllowed: canStartParse,
      readAllowed: canReadArtifact && canReadParseReceipt && canListParseJobs && canFollowParseJobs,
      cancelAllowed: canCancelParse,
    },
    t,
  )
  const enrichmentMounted = parseSurface.mounted
  // Local-Document reading rides the right reader this session hosts. A missing
  // workspace root is fine: `fileAddressFor` resolves absolute paths as-is.
  const openFile = useCallback(
    (path: string): void => {
      try {
        if (!tabInfo?.tab.actions) throw new Error(t('libraryNoSessionForOpen'))
        tabInfo.tab.actions.openResource(fileAddressFor(props.sessionId, cwd, path), {
          destination: accepted.preferences?.localPdfOpenTarget === 'float' ? 'float' : 'sidebar',
        })
      } catch (error) {
        // Map the harness's no-session refusal to the panel hint; rethrow other errors.
        if (error instanceof Error && error.message.includes(NO_SESSION_SURFACE_REFUSAL)) {
          throw new Error(t('libraryNoSessionForOpen'))
        }
        throw error
      }
    },
    [tabInfo?.tab.actions, t, props.sessionId, cwd, accepted.preferences?.localPdfOpenTarget],
  )

  const openAttachment = async (location: ZoteroAttachmentLocationView): Promise<void> => {
    if (!location.path || !tab || sessionRemoved) throw new Error(t('libraryNoSessionForOpen'))
    const destination = accepted.preferences?.localPdfOpenTarget === 'float' ? 'float' : 'sidebar'
    const opened = await openReader?.(props.sessionId, location, destination, tab.signal)
    tab.signal.throwIfAborted()
    if (!opened) openFile(location.path)
  }

  const readPdf = useCallback(
    async (ref: string): Promise<void> => {
      if (!tab || sessionRemoved) throw new Error(t('libraryNoSessionForOpen'))
      const location = await resolveAttachment(ref)
      if (!location.ok) throw new Error(location.error.message)
      if (location.value.kind === 'file') {
        if (accepted.preferences?.localPdfOpenTarget === 'zotero') {
          const { pdfUrlOf } = await import('../../actions/open-zotero.ts')
          const url = pdfUrlOf(ref)
          if (!url || !canOpenProtocol || !(await client.openProtocol(url)))
            throw new Error(t('libraryPdfReaderUnavailable'))
        } else if (location.value.path) {
          const destination =
            accepted.preferences?.localPdfOpenTarget === 'float' ? 'float' : 'sidebar'
          const opened = await openReader?.(
            props.sessionId,
            location.value,
            destination,
            tab.signal,
          )
          tab.signal.throwIfAborted()
          if (!opened) openFile(location.value.path)
        } else throw new Error(t('pdfFileNotFound'))
        return
      }
      if (!accepted.preferences?.allowUrlPdfRead) throw new Error(t('libraryUrlPdfDisabled'))
      if (!canReadUrlPdf || !readUrlPdfRequest) throw new Error(t('libraryPdfReaderUnavailable'))
      const pdf = await readUrlPdfRequest({ ref }, tab.signal)
      if (!pdf.ok) throw pdf.error
      const address = fileAddressFor(props.sessionId, cwd, pdf.value.path)
      try {
        tab.signal.throwIfAborted()
        trackPdf?.(address, pdf.value.lease, pdf.value.ref)
        tab.actions.openResource(address, {
          destination: accepted.preferences.urlPdfOpenTarget,
        })
      } catch (error) {
        forgetPdf?.(address)
        await releaseUrlPdf?.(pdf.value.lease)
        throw error
      }
    },
    [
      tab,
      sessionRemoved,
      t,
      resolveAttachment,
      accepted.preferences,
      canOpenProtocol,
      client,
      openFile,
      canReadUrlPdf,
      readUrlPdfRequest,
      props.sessionId,
      openReader,
      cwd,
      trackPdf,
      forgetPdf,
      releaseUrlPdf,
    ],
  )

  // A visit to a standalone attachment carries no parent title; read it from the item seam.
  const readRecentTitle = useCallback(
    async (ref: string, signal: AbortSignal): Promise<string | undefined> => {
      const result = await item({ ref, include: [] }, signal)
      return result.ok ? result.value.title : undefined
    },
    [item],
  )

  // Bind the right-sidebar native refresh command to invalidate the panel feed.
  useEffect(() => {
    if (!tab || sessionRemoved) return
    return bindRefresh?.(props.sessionId, tab.id, refresh, () => {
      if (!clearPosition()) throw new Error(t('libraryPositionResetFailed'))
    })
  }, [bindRefresh, props.sessionId, tab, refresh, clearPosition, sessionRemoved, t])
  useEffect(() => {
    if (!tab?.actions?.bindCommands) return
    return tab.actions.bindCommands({
      refresh: () => {
        refresh()
      },
    })
  }, [tab?.actions, refresh])

  const returnToLibrary = useCallback(() => selectFeedScope({ kind: 'library' }), [selectFeedScope])
  const parsedArtifact = useMemo(
    () =>
      props.parse !== undefined && canReadArtifact
        ? {
            sessionId: props.sessionId,
            read: props.parse.remote.documentArtifact,
            revision: parseSurface.revision,
            documents: props.parsedDocuments,
          }
        : undefined,
    [props.parse, canReadArtifact, props.sessionId, parseSurface.revision, props.parsedDocuments],
  )
  const inspectorArtifact = useMemo(
    () =>
      parsedArtifact && props.openParsed
        ? { ...parsedArtifact, open: props.openParsed }
        : undefined,
    [parsedArtifact, props.openParsed],
  )

  // Diagnostics are read-only facts, so the menu renders them as heading rows.
  const diagnosticMenuItems: MenuEntry[] = useMemo(() => {
    const data = probeState.data
    const items: MenuEntry[] = []
    const heading = (id: string, text: string): MenuEntry => ({ type: 'label', id, text })
    if (data?.serverId !== undefined) {
      items.push(heading('server', `${t('serverIdLabel')} ${data.serverId}`))
    }
    if (data?.zoteroVersion !== undefined) {
      items.push(heading('zoteroVer', `${t('zoteroVersionLabel')} ${data.zoteroVersion}`))
    }
    if (data?.apiVersion !== undefined) {
      items.push(heading('apiVer', `${t('apiVersionLabel')} ${data.apiVersion}`))
    }
    if (data?.write !== undefined) {
      items.push(heading('write', `${t('writeLabel')} ${writeStatusLabel(data.write, t)}`))
    }
    return items
  }, [probeState.data, t])

  const preferencesValue = useMemo(() => ({ ...accepted, memory }), [accepted, memory])
  // Show the detail column when a row is selected.
  const detailOpen = feed.selectedRef !== undefined
  return (
    <LibraryPreferencesContext.Provider value={preferencesValue}>
      <div className={css.panel}>
        <div className={noticeCss.noticeSlot}>
          {cleanupError && (
            <p role="alert" className={`${noticeCss.notice} ${noticeCss.noticeError}`}>
              {t('libraryPositionError', { message: cleanupError })}
            </p>
          )}
        </div>
        <header className={css.toolbar}>
          <div className={css.librarySelectWrap}>
            <LibrarySelect
              t={t}
              state={feed.libraries}
              current={feed.currentLibrary}
              onSelect={feed.selectLibrary}
            />
          </div>

          {enrichmentMounted && props.openParsedManager !== undefined && (
            <div className={css.parsedManagerWrap}>
              <Tooltip
                label={t('libraryParsedManager')}
                side="bottom"
                delayMs={500}
                disabled={managerLabelVisible}
              >
                {sessionRemoved ? (
                  <span className={tipCss.seat}>
                    <ParsedManagerButton
                      t={t}
                      labelRef={managerLabelRef}
                      open={props.openParsedManager}
                      disabled
                    />
                  </span>
                ) : (
                  <ParsedManagerButton
                    t={t}
                    labelRef={managerLabelRef}
                    open={props.openParsedManager}
                  />
                )}
              </Tooltip>
            </div>
          )}

          <Input
            className={css.searchInputWrap}
            icon={<IconSearchOutlineMedium size={14} className={css.searchIcon} />}
            type="search"
            placeholder={t('librarySearchPlaceholder')}
            value={feed.q}
            onChange={(event) => feed.setQ(event.target.value)}
            aria-label={t('librarySearchPlaceholder')}
          />

          {/* The recent scope is fixed to newest first. */}
          {feed.selection.kind !== 'recent' && (
            <div className={css.sortSelectWrap}>
              <SortSelect
                t={t}
                sort={feed.sort}
                direction={feed.direction}
                onSelect={(sort, direction) => feed.setSort(sort, direction)}
              />
            </div>
          )}

          <div className={css.statusGroup}>
            <StateDot state={probeState.loading ? 'ongoing' : connected ? 'done' : 'error'} />
            <span
              className={css.statusText}
              role="status"
              title={connected ? undefined : (probeState.error ?? probeState.data?.diagnosis)}
            >
              {probeState.loading ||
              (probeState.data === undefined && probeState.error === undefined)
                ? t('libraryLoading')
                : connected
                  ? t('libraryConnected')
                  : t('libraryOffline')}
            </span>
          </div>

          {diagnosticMenuItems.length > 0 && (
            <div className={css.diagnosticsWrap}>
              <Menu
                open={diagMenuOpen}
                anchor={
                  <Tooltip label={t('detailsLabel')} side="bottom" delayMs={500}>
                    <IconButton
                      shape="square"
                      icon={<IconEllipsisOutlineMedium className={css.actionIcon} />}
                      aria-label={t('detailsLabel')}
                      onClick={() => setDiagMenuOpen(!diagMenuOpen)}
                    />
                  </Tooltip>
                }
                items={diagnosticMenuItems}
                onClose={() => setDiagMenuOpen(false)}
                align="end"
                portal
              />
            </div>
          )}

          <div className={css.refreshWrap}>
            <Tooltip label={t('refresh')} side="bottom" delayMs={500}>
              <IconButton
                shape="square"
                icon={<IconRefreshOutlineMedium className={css.actionIcon} />}
                onClick={() => feed.refresh()}
                aria-label={t('refresh')}
              />
            </Tooltip>
          </div>
        </header>

        {/* An answered-but-offline probe (or a failed one) replaces the whole
         * workspace: the lanes stay gated and the note carries the diagnosis.
         * Until this mount's probe answers, the cached snapshot may still paint
         * the workspace, with every request still gated. */}
        {!canBrowse ? (
          <div className={css.offline} role="note">
            <p className={css.offlineText}>{t('remoteAccessDenied')}</p>
          </div>
        ) : instanceMismatch ? (
          <div className={css.offline} role="alert">
            <p className={css.offlineText}>{t('libraryLinkInstanceMismatch')}</p>
          </div>
        ) : settled &&
          !connected &&
          (probeState.data !== undefined || probeState.error !== undefined) ? (
          <div className={css.offline} role="note">
            <p className={css.offlineText}>{t('libraryOfflineNote')}</p>
            {(probeState.error ?? probeState.data?.diagnosis) !== undefined && (
              <p className={css.offlineDetail}>{probeState.error ?? probeState.data?.diagnosis}</p>
            )}
          </div>
        ) : (
          <>
            <div className={css.narrowNavWrap}>
              <SegmentedControl
                id="zotero-library-narrow-nav"
                label={t('tabLibrary')}
                value={feed.narrowPane}
                onChange={feed.setNarrowPane}
                options={[
                  { value: 'tree', label: t('libraryNavTree') },
                  { value: 'list', label: t('libraryNavList') },
                  { value: 'inspector', label: t('libraryNavInspector') },
                ]}
              />
            </div>

            <div className={noticeCss.noticeSlot}>
              {feed.storageError && (
                <div className={noticeCss.noticeRow} role="alert">
                  <p className={`${noticeCss.notice} ${noticeCss.noticeError}`}>
                    {t('libraryPositionError', { message: feed.storageError })}
                  </p>
                  <Button size="sm" onClick={feed.clearPosition}>
                    {t('libraryPositionReset')}
                  </Button>
                </div>
              )}
            </div>
            <div className={clsx(css.columns, !detailOpen && css.columnsWithoutDetail)}>
              <div
                className={clsx(
                  css.columnPane,
                  css.treePane,
                  feed.narrowPane !== 'tree' && css.columnPaneHidden,
                )}
              >
                <LibraryTree
                  t={t}
                  locatedRef={feed.locatedRef}
                  flatTree={feed.flatTree}
                  expanded={feed.expanded}
                  identityOf={feed.identityOf}
                  toggleCollection={feed.toggleCollection}
                  selection={feed.selection}
                  selectScope={feed.selectScope}
                  rootLane={feed.treeLane(undefined)}
                  treeLane={feed.treeLane}
                  loadMoreTree={feed.loadMoreTree}
                  retryTree={feed.retryTree}
                />
                <LibraryTagPicker
                  t={t}
                  face={face}
                  library={feed.currentLibrary}
                  value={feed.filters}
                  change={feed.setFilters}
                  enabled={confirmed}
                  tagsRefresh={feed.tagsRefresh}
                />
              </div>
              <div
                className={clsx(
                  css.columnPane,
                  css.listPane,
                  feed.narrowPane !== 'list' && css.columnPaneHidden,
                )}
              >
                {feed.selection.kind === 'recent' ? (
                  <LibraryRecentList
                    t={t}
                    visits={props.readingVisits}
                    library={feed.currentLibrary}
                    serverId={probeState.data?.serverId}
                    query={feed.q}
                    selectedRef={feed.selectedRef}
                    selectItem={feed.selectItem}
                    readTitle={readRecentTitle}
                  />
                ) : (
                  <>
                    <LibraryFilters
                      key={feed.scopeKey}
                      t={t}
                      value={feed.filters}
                      change={feed.setFilters}
                      itemTypes={itemTypes}
                    />

                    <LibraryItemList
                      scrollKey={JSON.stringify([
                        'list',
                        feed.scopeKey,
                        feed.listQuery,
                        feed.sort,
                        feed.direction,
                        feed.filters,
                        feed.offset,
                      ])}
                      returnToLibrary={returnToLibrary}
                      filtered={
                        feed.q !== '' ||
                        Object.values(feed.filters).some((value) =>
                          Array.isArray(value) ? value.length > 0 : value !== undefined,
                        )
                      }
                      locate={'ref' in feed.selection ? feed.locate : undefined}
                      locateError={feed.locateError}
                      t={t}
                      list={feed.list}
                      selection={feed.selection}
                      offset={feed.offset}
                      gotoOffset={feed.gotoOffset}
                      selectedRef={feed.selectedRef}
                      selectItem={feed.selectItem}
                      retry={feed.retryList}
                      useContextMenu={props.useContextMenu}
                      chat={
                        inputActions && !sessionRemoved
                          ? { inputActions, signal: occurrenceSignal }
                          : undefined
                      }
                      localizedItemTypes={itemTypes.localized}
                      parsedArtifact={parsedArtifact}
                      journalMetrics={metricsEnabled ? metrics : undefined}
                    />
                  </>
                )}
              </div>
              <div
                className={clsx(
                  css.columnPane,
                  css.inspectorPane,
                  feed.narrowPane !== 'inspector' && css.columnPaneHidden,
                )}
              >
                <LibraryInspector
                  t={t}
                  sessionId={props.sessionId}
                  inspector={feed.inspector}
                  inputActions={inputActions}
                  locale={props.locale}
                  retry={feed.retryInspector}
                  refreshWrittenItem={feed.refreshWrittenItem}
                  awaitingReadback={feed.awaitingReadback}
                  pageChild={feed.pageChild}
                  childStates={feed.childStates}
                  retryChild={feed.retryChild}
                  readPdf={canResolveAttachment ? readPdf : undefined}
                  openNote={
                    openReaderNote
                      ? (ref, title, signal) => openReaderNote(props.sessionId, ref, title, signal)
                      : undefined
                  }
                  restoreItem={props.restoreItem}
                  writeItemTags={props.writeItemTags}
                  writeItemCollections={props.writeItemCollections}
                  collectionTarget={
                    feed.selection.kind === 'collection'
                      ? { ref: feed.selection.ref, name: feed.selection.name }
                      : undefined
                  }
                  allowWrites={feed.selection.kind !== 'trash'}
                  trashSelection={feed.selection.kind === 'trash'}
                  userWriteEnabled={probeState.data?.userWriteEnabled}
                  parsePdf={parseSurface.openAttachment}
                  openFile={openFile}
                  openAttachment={openAttachment}
                  resolveAttachment={canResolveAttachment ? props.resolveAttachment : undefined}
                  openProtocol={canOpenProtocol ? client.openProtocol : undefined}
                  exportItem={canExport ? props.export : undefined}
                  localizedItemTypes={itemTypes.localized}
                  parsedArtifact={inspectorArtifact}
                  journalMetrics={metricsEnabled ? metrics : undefined}
                />
              </div>
            </div>
          </>
        )}
        {parseSurface.dialog}
      </div>
    </LibraryPreferencesContext.Provider>
  )
}

function LibrarySelect({
  t,
  state,
  current,
  onSelect,
}: {
  t: PropsLocale<'zotero'>['t']
  state: LibrarySelectorState
  current: SupportedLocalLibrary
  onSelect: (library: SupportedLocalLibrary) => void
}) {
  const [open, setOpen] = useState(false)
  if (state.phase === 'loading') {
    return <span className={css.statusText}>{t('libraryLoading')}</span>
  }
  if (state.phase === 'error') {
    return <span className={css.statusText}>{state.message}</span>
  }

  const currentKey = libraryKeyOf(current)
  const currentName =
    state.options.find((option) => libraryKeyOf(option.library) === currentKey)?.name ?? currentKey

  const items: MenuEntry[] = state.options.map((option) => ({
    id: libraryKeyOf(option.library),
    label: option.name,
  }))

  return (
    <Menu
      open={open}
      portal
      dense
      align="start"
      className={css.selectorAnchor}
      onClose={() => setOpen(false)}
      anchor={
        <Tooltip label={currentName} side="bottom" delayMs={500}>
          <Button
            variant="outline"
            size="sm"
            className={css.selectorSeat}
            aria-haspopup="menu"
            aria-expanded={open}
            aria-label={t('librarySelectLibrary')}
            onClick={() => setOpen((prev) => !prev)}
          >
            <span className={css.selectorLabel}>{currentName}</span>
            <IconChevronDownOutlineRegular size={12} className={css.dropdownChevron} />
          </Button>
        </Tooltip>
      }
      items={items}
      selectedId={currentKey}
      onSelect={(id) => {
        const match = state.options.find((option) => libraryKeyOf(option.library) === id)
        if (match !== undefined) onSelect(match.library)
        setOpen(false)
      }}
    />
  )
}

function formatSortLabel(
  sort: (typeof LIBRARY_SORTS)[number],
  direction: 'asc' | 'desc',
  t: PropsLocale<'zotero'>['t'],
): string {
  return `${t(SORT_LABELS[sort])} · ${direction === 'asc' ? t('librarySortAsc') : t('librarySortDesc')}`
}

function SortSelect({
  t,
  sort,
  direction,
  onSelect,
}: {
  t: PropsLocale<'zotero'>['t']
  sort: (typeof LIBRARY_SORTS)[number]
  direction: 'asc' | 'desc'
  onSelect: (sort: (typeof LIBRARY_SORTS)[number], direction: 'asc' | 'desc') => void
}) {
  const [open, setOpen] = useState(false)
  const currentValue = sortValueOf(sort, direction)
  const currentLabel = formatSortLabel(sort, direction, t)
  // A narrow panel keeps a compact but still worded form: the direction becomes
  // an arrow so the control never collapses to a bare icon.
  const compactLabel = `${t(SORT_SHORT_LABELS[sort])} ${direction === 'asc' ? '↑' : '↓'}`

  const items: MenuEntry[] = useMemo(
    () =>
      SORT_OPTIONS.map((option) => ({
        id: sortValueOf(option.sort, option.direction),
        label: formatSortLabel(option.sort, option.direction, t),
      })),
    [t],
  )

  return (
    <Menu
      open={open}
      portal
      dense
      align="start"
      className={css.selectorAnchor}
      onClose={() => setOpen(false)}
      anchor={
        <Tooltip label={currentLabel} side="bottom" delayMs={500}>
          <Button
            variant="outline"
            size="sm"
            className={css.selectorSeat}
            aria-haspopup="menu"
            aria-expanded={open}
            aria-label={t('librarySortLabel')}
            onClick={() => setOpen((prev) => !prev)}
          >
            <IconChevronsUpDownOutlineMedium size={14} className={css.sortIcon} />
            <span className={css.sortLabel}>{currentLabel}</span>
            <span className={css.sortLabelCompact}>{compactLabel}</span>
          </Button>
        </Tooltip>
      }
      items={items}
      selectedId={currentValue}
      onSelect={(id) => {
        const option = SORT_BY_VALUE.get(id)
        if (option !== undefined) onSelect(option.sort, option.direction)
        setOpen(false)
      }}
    />
  )
}
