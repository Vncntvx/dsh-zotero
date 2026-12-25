/**
 * The parsed-document manager tab displays committed artifacts in a right-sidebar
 * panel with open, reparse, and discard actions. The list is fetched in a single
 * host inventory call. Rows use flat layouts with selection checkboxes, state-filtering
 * pills, and incremental paging.
 */
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react'
import {
  Button,
  FailureNotice,
  IconCloseOutlineRegular,
  IconDeliverDocRegular,
  IconTrashOutlineRegular,
  StateDot,
  Tooltip,
  useRetryNotice,
} from '@deepseek-ai/dsh-client-ui-primitives/client'
import type { InjectFace, PropsLocale, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots/client'
import type {} from '@deepseek-ai/dsh-client-ui-sidebar-right/client'
import type {
  ZoteroListParsedDocumentsResultView,
  ZoteroParsedDocumentRowView,
} from '../../contract.ts'
import { messageOf, userFacingErrorText } from '../error-text.ts'
import { parseParsedManagerTabAddress } from '../parsed-manager-tab.ts'
import { typedRemoteResult } from './parse-controller.ts'
import {
  useDocumentParseSurface,
  type DocumentParseDeployment,
  type DocumentParseSurfacePort,
  type ParsedDocumentManagementRemote,
} from './parse-surface.tsx'
import { IconButton } from '../components/IconButton.tsx'
import { ProgressBar } from '../components/ProgressBar.tsx'
import { ParsedManagerToolbar } from './parsed-manager/ParsedManagerToolbar.tsx'
import { ParsedManagerRow } from './parsed-manager/ParsedManagerRow.tsx'
import { ParsedManagerDeleteDialog } from './parsed-manager/ParsedManagerDeleteDialog.tsx'
import { ParsedIndexStatus } from './parsed-manager/ParsedIndexStatus.tsx'
import type { ParsedTranslationJobs } from '../components/library/parsed-translation-jobs.ts'
import type { BatchParseSource } from './batch-parse-source.ts'
import type { SnapshotStore } from '@deepseek-ai/dsh-client-store'
import { BatchParseDialog } from './BatchParseDialog.tsx'
import { batchDone } from './batch-done.ts'
import { batchIsActive, useBatchParseStatus } from './use-batch-parse-status.ts'
import type { StateFilter } from './parsed-manager/types.ts'
import css from './parsed-manager.module.css'
import tipCss from '../components/tip.module.css'

const PAGE_SIZE = 50
/** The widest window this panel materializes; "show more" stops there. */
const MAX_WINDOW = 200
/** The Host's panel search cadence (workspace search, plugin market). */
const SEARCH_DEBOUNCE_MS = 250
/** Selection resets when the visible window changes. */
const EMPTY_SELECTION: ReadonlySet<string> = new Set()

export interface ParsedManagerTabFace {
  readonly translations: ParsedTranslationJobs
  readonly batches: BatchParseSource
  readonly batchDestination?: SnapshotStore<
    { readonly sessionId: string; readonly operationId: string } | undefined
  >
  readonly management: ParsedDocumentManagementRemote
  readonly parse: DocumentParseSurfacePort
  /** Open a stored artifact as the existing parsed-document tab. */
  readonly openParsed: (sessionId: string, artifactId: string, title: string) => void
  /** Notify already-open parsed tabs that an artifact was discarded. */
  readonly discarded: (sessionId: string, artifactId: string) => void
  /**
   * Raises a transient notice in the shell overlay that persists across tab navigation.
   */
  readonly notify: (text: string, tone?: 'success') => void
}

export type ParsedManagerTabProps = PropsRuntime<'sidebar.right.pane.tab'> &
  InjectFace<ParsedManagerTabFace> &
  PropsLocale<'zotero'>

export function ParsedManagerTitle(
  props: PropsRuntime<'sidebar.right.pane.tab.title'> & PropsLocale<'zotero'>,
) {
  const tab = props.useTabInfo().tab
  const target = parseParsedManagerTabAddress(tab.navigation.address)
  return target === undefined ? props.t('tabParsedManagerFallback') : props.t('tabParsedManager')
}

export function ParsedManagerTab(props: ParsedManagerTabProps) {
  const tab = props.useTabInfo().tab
  const target = parseParsedManagerTabAddress(tab.navigation.address)
  const sessionId = target?.sessionId ?? ''
  const { management, parse, openParsed, discarded, notify } = props
  const listAllowed = props.useAccess('zotero/listParsedDocuments')
  const discardAllowed = props.useAccess('zotero/discardParsedDocuments')
  const startAllowed = props.useAccess('zotero/startDocumentParse')
  const readAllowed = props.useAccess('zotero/documentArtifact')
  const cancelAllowed = props.useAccess('job/kill')
  const indexAllowed = props.useAccess('zotero/parsedIndexStatus')
  const rebuildAllowed = props.useAccess('zotero/rebuildParsedIndex')
  const batchSelectAllowed = props.useAccess('zotero/batchPdfCatalog')
  const batchStartAllowed = props.useAccess('zotero/startBatchParse')
  const batchStatusAllowed = props.useAccess('zotero/batchParseStatus')
  const batchWatchAllowed = props.useAccess('zotero/watchBatchParse')
  const batchCancelAllowed = props.useAccess('zotero/cancelBatchParse')
  const deployment = useSyncExternalStore<DocumentParseDeployment>(
    parse.deployment.subscribe,
    parse.deployment.getSnapshot,
  )
  const translationJobs = useSyncExternalStore(
    props.translations.subscribe,
    props.translations.getSnapshot,
  ).filter((job) => job.sessionId === sessionId && job.status === 'running')
  const sessionRemoved = props.useSession((snapshot) => snapshot.removed)
  const parseSurface = useDocumentParseSurface(
    parse,
    {
      sessionId,
      sessionAllowed: deployment.mounted && sessionId !== '' && !sessionRemoved,
      readAllowed,
      startAllowed,
      cancelAllowed,
    },
    props.t,
  )
  const [filter, setFilter] = useState<StateFilter>('all')
  const [query, setQuery] = useState('')
  const [appliedQuery, setAppliedQuery] = useState('')
  const [list, setList] = useState<ZoteroListParsedDocumentsResultView>()
  const [error, setError] = useState<string>()
  const [busy, setBusy] = useState(false)
  const [loadingMore, setLoadingMore] = useState(false)
  const [selected, setSelected] = useState<ReadonlySet<string>>(EMPTY_SELECTION)
  const [confirming, setConfirming] = useState<{ ids: readonly string[]; title?: string }>()
  const [progress, setProgress] = useState<{ done: number; total: number }>()
  const [revision, setRevision] = useState(0)
  const [indexRevision, setIndexRevision] = useState(0)
  const [batchOpen, setBatchOpen] = useState(false)
  const [addressedBatch, setAddressedBatch] = useState<string>()
  const retryNotice = useRetryNotice(
    error === undefined || !listAllowed
      ? undefined
      : props.t('parsedManagerError', { message: error }),
    busy,
    () => setRevision((previous) => previous + 1),
  )
  const navigation = tab.navigation.params
  const requestedBatch =
    navigation && 'batchOperationId' in navigation ? navigation.batchOperationId : undefined
  const openedNavigation = useRef<typeof navigation>(undefined)
  useEffect(() => {
    const source = props.batchDestination
    if (!source || tab.visible === false) return
    const receive = () => {
      const command = source.getSnapshot()
      if (command === undefined || command.sessionId !== sessionId) return
      setAddressedBatch(command.operationId)
      setBatchOpen(true)
      source.set(undefined)
    }
    receive()
    return source.subscribe(receive)
  }, [props.batchDestination, sessionId, tab.visible])
  useEffect(() => {
    if (!requestedBatch || tab.visible === false || openedNavigation.current === navigation) return
    openedNavigation.current = navigation
    setAddressedBatch(requestedBatch)
    setBatchOpen(true)
  }, [navigation, requestedBatch, tab.visible])
  const refresh = useCallback(() => setRevision((previous) => previous + 1), [])
  const batchStatus = useBatchParseStatus(
    props.batches,
    management.maintenance,
    sessionId,
    deployment.mounted &&
      batchWatchAllowed &&
      !!sessionId &&
      !sessionRemoved &&
      tab.visible !== false,
    batchOpen && batchStatusAllowed ? (addressedBatch ?? true) : false,
  )
  const batch = batchStatus.batch
  const openBatch = () => {
    setAddressedBatch(undefined)
    setBatchOpen(true)
  }
  const settledBatch = useRef<string | null>(null)
  useEffect(() => {
    if (batch && !batchIsActive(batch) && settledBatch.current !== batch.operationId) {
      settledBatch.current = batch.operationId
      refresh()
    }
  }, [batch, refresh])
  /** Aborts on unmount, like every other owned read. */
  const discardAbort = useRef<AbortController | null>(null)
  const moreAbort = useRef<AbortController | null>(null)
  const listGeneration = useRef(0)

  // Clear confirmation modal when tab is hidden or unmounted
  useEffect(() => {
    if (tab.visible === false) {
      setConfirming(undefined)
      setBatchOpen(false)
    }
  }, [tab.visible])

  useEffect(
    () => () => {
      discardAbort.current?.abort()
      moreAbort.current?.abort()
    },
    [],
  )

  const requestOf = useCallback(
    (offset: number, limit: number) => ({
      sessionId,
      offset,
      limit,
      ...(filter === 'all' ? {} : { state: filter }),
      ...(appliedQuery === '' ? {} : { query: appliedQuery }),
    }),
    [sessionId, filter, appliedQuery],
  )

  // Typing narrows the listing after the Host's cadence; the window and its
  // selection belong to the old filter, so both start over.
  useEffect(() => {
    if (query === appliedQuery) return
    const timer = setTimeout(() => {
      setAppliedQuery(query)
      setSelected(EMPTY_SELECTION)
    }, SEARCH_DEBOUNCE_MS)
    return () => clearTimeout(timer)
  }, [query, appliedQuery])

  const loadFirst = useCallback(
    (signal: AbortSignal) => {
      if (!sessionId || !listAllowed || !deployment.mounted) return
      setBusy(true)
      setError(undefined)
      void management
        .listParsedDocuments(requestOf(0, PAGE_SIZE), signal)
        .then((result) => {
          if (!signal.aborted) setList(typedRemoteResult(result))
        })
        .catch((cause: unknown) => {
          if (!signal.aborted) setError(userFacingErrorText(cause, t))
        })
        .finally(() => {
          if (!signal.aborted) setBusy(false)
        })
    },
    [management, sessionId, listAllowed, deployment.mounted, requestOf],
  )

  useEffect(() => {
    const generation = ++listGeneration.current
    moreAbort.current?.abort()
    moreAbort.current = null
    setLoadingMore(false)
    const abort = new AbortController()
    loadFirst(abort.signal)
    return () => {
      abort.abort()
      if (listGeneration.current === generation) listGeneration.current += 1
    }
  }, [loadFirst, revision, parseSurface.revision])

  const changeFilter = (next: StateFilter) => {
    setFilter(next)
    setSelected(EMPTY_SELECTION)
  }

  const toggleRow = (artifactId: string, next: boolean) => {
    setSelected((previous) => {
      const updated = new Set(previous)
      if (next) updated.add(artifactId)
      else updated.delete(artifactId)
      return updated
    })
  }

  /** One more page behind the rows already on screen; the window only grows. */
  const showMore = async (loaded: readonly ZoteroParsedDocumentRowView[]) => {
    if (loadingMore) return
    const generation = listGeneration.current
    const abort = new AbortController()
    moreAbort.current = abort
    setLoadingMore(true)
    setError(undefined)
    try {
      const page = typedRemoteResult(
        await management.listParsedDocuments(requestOf(loaded.length, PAGE_SIZE), abort.signal),
      )
      if (abort.signal.aborted || generation !== listGeneration.current) return
      setList(() => ({ rows: [...loaded, ...page.rows], total: page.total }))
    } catch (cause) {
      if (!abort.signal.aborted && generation === listGeneration.current)
        setError(userFacingErrorText(cause, t))
    } finally {
      if (moreAbort.current === abort) moreAbort.current = null
      if (!abort.signal.aborted && generation === listGeneration.current) setLoadingMore(false)
    }
  }

  /** Re-read the window the reader was looking at in one request. */
  const reloadWindow = async (target: number, signal: AbortSignal, generation: number) => {
    if (signal.aborted || generation !== listGeneration.current) return
    const limit = Math.min(MAX_WINDOW, Math.max(PAGE_SIZE, target))
    const result = typedRemoteResult(
      await management.listParsedDocuments(requestOf(0, limit), signal),
    )
    if (!signal.aborted && generation === listGeneration.current) setList(result)
  }

  /**
   * Discard one or many artifacts in one request, with an outcome per id.
   * Failed artifacts stay selected. The window is re-read at its previous
   * size, shrinking with the removals.
   */
  const discardRows = async (ids: readonly string[], loaded: number) => {
    if (discardAbort.current !== null) return
    const generation = listGeneration.current
    const abort = new AbortController()
    discardAbort.current = abort
    setBusy(true)
    setError(undefined)
    setProgress({ done: 0, total: ids.length })
    let discardedCount = 0
    let goneCount = 0
    const remaining = new Set(ids)
    const seen = new Set<string>()
    try {
      try {
        const outcomes = management.discardParsedDocuments(
          { sessionId, artifactIds: ids },
          abort.signal,
        )
        for await (const { artifactId, result } of outcomes) {
          if (abort.signal.aborted || generation !== listGeneration.current) return
          if (!remaining.has(artifactId) || seen.has(artifactId))
            throw new Error('Unexpected parsed document deletion result.')
          seen.add(artifactId)
          if (result.kind === 'failed') {
            setError(userFacingErrorText(result, t))
          } else {
            remaining.delete(artifactId)
            if (result.kind === 'discarded') {
              discardedCount += 1
              discarded(sessionId, artifactId)
            } else {
              goneCount += 1
            }
          }
          setProgress({ done: seen.size, total: ids.length })
        }
      } catch (cause) {
        if (abort.signal.aborted || generation !== listGeneration.current) return
        setError(userFacingErrorText(cause, t))
      }
      if (abort.signal.aborted || generation !== listGeneration.current) return
      setSelected(remaining)
      const removed = discardedCount + goneCount
      if (ids.length === 1 && remaining.size === 0) {
        notify(
          props.t(discardedCount === 1 ? 'parsedManagerDeleted' : 'parsedManagerMissing'),
          discardedCount === 1 ? 'success' : undefined,
        )
      } else if (remaining.size === 0) {
        notify(props.t('parsedManagerBatchDeleted', { count: removed }), 'success')
      } else {
        notify(props.t('parsedManagerBatchPartial', { removed, failed: remaining.size }))
      }
      if (removed > 0) setIndexRevision((previous) => previous + 1)
      await reloadWindow(Math.max(0, loaded - removed), abort.signal, generation)
    } catch (cause) {
      if (!abort.signal.aborted && generation === listGeneration.current)
        setError(userFacingErrorText(cause, t))
    } finally {
      discardAbort.current = null
      if (!abort.signal.aborted && generation === listGeneration.current) {
        setBusy(false)
        setProgress(undefined)
      }
    }
  }

  if (target === undefined || !deployment.mounted)
    return (
      <section className={css.surface}>
        <p className={css.status}>{props.t('parsedManagerUnavailable')}</p>
      </section>
    )

  const rows = list?.rows ?? []
  const total = list?.total ?? 0
  const allLoadedSelected = rows.length > 0 && rows.every((row) => selected.has(row.artifactId))
  const filtering = filter !== 'all' || appliedQuery !== ''
  /** One clock per render, so every row ages against the same moment. */
  const now = Date.now()

  return (
    <section className={css.surface} aria-busy={busy}>
      <ParsedManagerToolbar
        filter={filter}
        onFilterChange={changeFilter}
        query={query}
        onQueryChange={setQuery}
        busy={busy}
        listAllowed={listAllowed}
        urlParseDisabled={parseSurface.openUrl === undefined}
        onOpenUrl={() => parseSurface.openUrl?.()}
        onOpenBatch={
          management.maintenance && batchWatchAllowed && !sessionRemoved ? openBatch : undefined
        }
        onRefresh={() => {
          refresh()
          batchStatus.refresh()
        }}
        t={props.t}
      />
      {translationJobs.length > 0 && (
        <section
          className={css.translationActivity}
          aria-label={props.t('parsedTranslationBackground')}
        >
          <div className={css.listBar}>
            <StateDot state="ongoing" size={12} />
            <span className={css.listBarText} role="status">
              {props.t('parsedTranslationBackground')}
            </span>
          </div>
          {translationJobs.map((job) => (
            <div className={css.translationJobRow} key={job.id}>
              <Tooltip label={job.title} side="bottom" delayMs={500} portal onlyWhenClipped>
                <Button
                  size="sm"
                  variant="ghost"
                  className={css.translationJobOpen}
                  onClick={() => openParsed(sessionId, job.artifactId, job.title)}
                >
                  <span className={css.translationJobTitle}>{job.title}</span>
                  <span className={css.translationJobProgress}>
                    {job.total > 0
                      ? props.t('parsedTranslationProgress', { done: job.done, total: job.total })
                      : props.t('parsedTranslationPreparing')}
                  </span>
                </Button>
              </Tooltip>
              <Tooltip
                label={props.t('parsedTranslationCancel')}
                side="bottom"
                delayMs={500}
                portal
              >
                <span className={tipCss.seat}>
                  <IconButton
                    icon={<IconCloseOutlineRegular size={14} />}
                    aria-label={props.t('parsedTranslationCancel')}
                    onClick={() => props.translations.cancel(sessionId, job.id)}
                  />
                </span>
              </Tooltip>
            </div>
          ))}
        </section>
      )}
      {management.maintenance && indexAllowed && !sessionRemoved && tab.visible !== false && (
        <ParsedIndexStatus
          key={`index:${sessionId}:${deployment.revision}`}
          remote={management.maintenance}
          jobs={parse.jobs}
          sessionId={sessionId}
          revision={revision + parseSurface.revision + indexRevision}
          rebuildAllowed={rebuildAllowed}
          cancelAllowed={cancelAllowed}
          connected={deployment.connected}
          notify={notify}
          t={props.t}
        />
      )}
      {batch && batchIsActive(batch) && batchWatchAllowed && !sessionRemoved && !batchOpen && (
        <section className={css.batchActivity} aria-label={props.t('batchProgress')}>
          <div className={css.listBar}>
            <StateDot state={batchStatus.phase === 'ready' ? 'ongoing' : 'idle'} size={12} />
            <span className={css.listBarText} role="status">
              {batchStatus.phase === 'ready'
                ? props.t('batchProgressCount', { done: batchDone(batch), total: batch.total })
                : props.t('batchProgressPaused')}
            </span>
            <Button size="sm" variant="ghost" onClick={openBatch}>
              {props.t('batchViewProgress')}
            </Button>
          </div>
          <ProgressBar
            value={batchDone(batch)}
            max={batch.total}
            label={props.t('batchProgress')}
          />
        </section>
      )}
      {retryNotice.message !== undefined && (
        <div className={css.errorRow}>
          <FailureNotice
            message={retryNotice.message}
            retryLabel={props.t('parsedManagerRetry')}
            retryBusy={retryNotice.retryBusy}
            retryFailed={retryNotice.retryFailed}
            onRetry={retryNotice.onRetry}
          />
        </div>
      )}
      {!listAllowed && <p className={css.status}>{props.t('parsedManagerDenied')}</p>}
      {listAllowed && list === undefined && busy && (
        <div className={css.skeleton} role="status" aria-label={props.t('parsedManagerLoading')}>
          {[0, 1, 2].map((index) => (
            <span key={index} className={css.skeletonRow} aria-hidden="true" />
          ))}
        </div>
      )}
      {listAllowed && list !== undefined && rows.length === 0 && (
        <div className={css.empty}>
          <span className={css.emptyIcon} aria-hidden="true">
            <IconDeliverDocRegular size={24} />
          </span>
          <p className={css.emptyTitle}>
            {props.t(filtering ? 'parsedManagerEmptyFiltered' : 'parsedManagerEmpty')}
          </p>
          {!filtering && <p className={css.hint}>{props.t('parsedManagerEmptyHint')}</p>}
        </div>
      )}
      {listAllowed && list !== undefined && total > 0 && (
        <div className={css.listBar}>
          <span className={css.listBarText}>{props.t('parsedManagerTotal', { count: total })}</span>
          {selected.size > 0 && (
            <span className={css.listBarText}>
              {props.t('parsedManagerSelected', { count: selected.size })}
            </span>
          )}
          <span className={css.listBarSpacer} />
          {progress !== undefined ? (
            <span className={css.listBarText} role="status">
              {props.t('parsedManagerBatchDeleting', { ...progress })}
            </span>
          ) : (
            <>
              <Button
                variant="ghost"
                size="sm"
                disabled={busy || rows.length === 0}
                onClick={() =>
                  setSelected(
                    allLoadedSelected
                      ? EMPTY_SELECTION
                      : new Set(rows.map((row) => row.artifactId)),
                  )
                }
              >
                {props.t(allLoadedSelected ? 'parsedManagerDeselectAll' : 'parsedManagerSelectAll')}
              </Button>
              {selected.size > 0 && (
                <>
                  <Button
                    variant="outline"
                    size="sm"
                    icon={<IconTrashOutlineRegular size={13} />}
                    disabled={!discardAllowed || busy}
                    onClick={() => setConfirming({ ids: [...selected] })}
                  >
                    {props.t('parsedManagerDeleteSelected')}
                  </Button>
                  <Tooltip
                    label={props.t('parsedManagerClearSelection')}
                    side="bottom"
                    delayMs={500}
                    portal
                  >
                    <span className={tipCss.seat}>
                      <IconButton
                        shape="round"
                        size="sm"
                        icon={<IconCloseOutlineRegular size={12} />}
                        aria-label={props.t('parsedManagerClearSelection')}
                        disabled={busy}
                        onClick={() => setSelected(EMPTY_SELECTION)}
                      />
                    </span>
                  </Tooltip>
                </>
              )}
            </>
          )}
        </div>
      )}
      <ul className={css.list}>
        {rows.map((row) => (
          <ParsedManagerRow
            key={row.artifactId}
            row={row}
            isSelected={selected.has(row.artifactId)}
            discardAllowed={discardAllowed}
            busy={busy}
            now={now}
            sessionId={sessionId}
            reparseDisabled={parseSurface.openArtifact === undefined}
            onToggle={toggleRow}
            onOpen={openParsed}
            onReparse={parseSurface.openArtifact}
            onDelete={(artifactId, title) => setConfirming({ ids: [artifactId], title })}
            t={props.t}
          />
        ))}
      </ul>
      {list !== undefined && rows.length < Math.min(total, MAX_WINDOW) && (
        <Button
          variant="outline"
          size="sm"
          className={css.more}
          aria-busy={loadingMore}
          disabled={loadingMore || busy}
          onClick={() => void showMore(rows)}
        >
          {props.t('parsedManagerShowMore')}
        </Button>
      )}
      <ParsedManagerDeleteDialog
        pendingDelete={confirming}
        busy={busy}
        onClose={() => setConfirming(undefined)}
        onConfirm={(ids) => void discardRows(ids, rows.length)}
        t={props.t}
      />
      {parseSurface.dialog}
      {batchOpen && management.maintenance && batchWatchAllowed && !sessionRemoved && (
        <BatchParseDialog
          key={`batch:${sessionId}`}
          remote={management.maintenance}
          sessionId={sessionId}
          deployment={deployment}
          canStart={batchStartAllowed}
          addressedBatch={addressedBatch}
          canSelect={batchSelectAllowed}
          canCancel={batchCancelAllowed}
          status={batchStatus}
          onClose={() => setBatchOpen(false)}
          onChooseAgain={() => setAddressedBatch(undefined)}
          t={props.t}
        />
      )}
    </section>
  )
}
