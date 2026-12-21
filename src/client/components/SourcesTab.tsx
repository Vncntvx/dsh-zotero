/**
 * The Sources panel: the plugin's conversation tab (id `zotero`, order 30).
 * This module is the controller: it reads the session's identity (the id
 * only, since lifecycle churn never re-renders the panel), the required
 * `zoteroSources` projection, and the connectivity probe; it decorates the
 * projected workspace and renders the pure presentation surface
 * `ZoteroWorkspaceView` (fixture-renderable, no session or Zotero needed).
 * It never folds the chat window: a missing projection is a visible gate.
 * The probe runs once on mount and once per explicit refresh, with no
 * timers, and its cancellation is ignore-stale: the Remote face carries no
 * signal by contract, so the aborted probe's result is dropped after settle.
 * Session switches reset the whole surface through the view's `key`; the
 * view keeps its own filter and selection state. Composer prefills go
 * through the injected inputActions.setDraft and never submit.
 */

import { ResultSessionContext } from '../result-reader.ts'

import { useEffect, useMemo, useRef, useState } from 'react'
// Session-scope standard props: `useSession` (lifecycle and identity) is
// merged by ui-session; the named type imports pull that merge into the program.
import type {} from '@deepseek-ai/dsh-client-ui-session/client'
import type { InjectFace, PropsLocale, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots/client'
import { fileAddressFor } from '@deepseek-ai/dsh-util-workspace-path'
import { selectSessionDirectory } from '@deepseek-ai/dsh-api-session-controller/client/directories'
import type { RemoteResult } from '@deepseek-ai/dsh-api-remotes/client'
import type {
  PdfEvidenceTarget,
  ZoteroAttachmentLocationView,
  ZoteroLibraryExportRequestView,
  ZoteroLibraryExportResultView,
  ZoteroResearchOriginRequest,
  ZoteroUrlPdfView,
} from '../../contract.ts'
import type { LibraryPreferences } from '../../library-preferences.js'
import type { ZoteroStatusView } from '../remote.ts'
import type { ReaderOpener } from '../reader/register.ts'
import { formatTime } from '../../sources/presenters.js'
import { withEvidenceMatch } from '../../sources/evidence-match.js'
import { openEvidenceTarget } from '../actions/open-evidence.ts'
import { ZoteroSurfaceBoundary } from './ZoteroSurfaceBoundary.tsx'
import { projectionGateOf, type ConnectionView } from './workspace/connection.ts'
import { ZoteroWorkspaceView } from './workspace/ZoteroWorkspaceView.tsx'
import type { SourcePageCall } from './workspace/useSourcePage.ts'
import { WorkspaceToolbar } from './workspace/WorkspaceToolbar.tsx'
import { useZoteroProbe } from './useZoteroProbe.ts'
import workspaceCss from './workspace/workspace.module.css'

/** The inject face the tab's slot entry provides. */
export interface SourcesTabFace {
  /** Live connectivity view through the plugin's Remote namespace. */
  status: () => Promise<RemoteResult<ZoteroStatusView>>
  /** Resolve an attachment ref into its local file path or web URL. */
  resolveAttachment?: (ref: string) => Promise<RemoteResult<ZoteroAttachmentLocationView>>
  /** Export one source through the separately permission-gated library endpoint. */
  exportCitation?: (
    request: ZoteroLibraryExportRequestView,
  ) => Promise<RemoteResult<ZoteroLibraryExportResultView>>
  /** Read one bounded page of the trail behind the projection's window. */
  sourcePage?: SourcePageCall
  openResearchOrigin?: (
    request: ZoteroResearchOriginRequest,
    returnId: string,
    originId?: string,
  ) => void
  researchLanguage?: () => string
  closeResearchOrigin?: (sessionId: string) => void
  /** Download one URL attachment under the user-reading permission. */
  readUrlPdf?: (
    request: { ref: string },
    signal?: AbortSignal,
  ) => Promise<RemoteResult<ZoteroUrlPdfView>>
  /** Release one reading-file lease; the reader tab that held it is gone. */
  releaseUrlPdf?: (lease: string) => Promise<void>
  /** Publish a reading-file lease under the address the reader tab opens. */
  trackPdf?: (address: string, lease: string, ref: string) => void
  /** Forget a lease whose read failed before the tab opened. */
  forgetPdf?: (address: string) => void
  /** The committed library preferences, read when an action runs. */
  libraryPreferences?: () => LibraryPreferences | undefined
  /**
   * Reveal one resolved resource address in the right sidebar. The tab builds
   * the address itself (it holds the Session identity and selects its
   * directory through `useSessions` + `selectSessionDirectory`); the face only
   * opens it.
   */
  openResource?: (url: string) => void
  openReader?: ReaderOpener
}

/** Props the conversation view ring binds for this tab. */
export type SourcesTabProps = PropsRuntime<'conversation.view'> &
  PropsLocale<'zotero'> &
  InjectFace<SourcesTabFace>

/** Clock formatter: absolute time, updated per acquisition (no relative timers). */
function currentTime(): string {
  return formatTime(new Date(), true)
}

/**
 * Project one settled Remote result into the connection view. The component
 * checks its own signal before calling this, so an aborted request never
 * reaches it.
 * @param result - the settled remote result.
 * @param checkedAt - the absolute acquisition time to display.
 * @returns the connection view to render.
 */
export function stateOf(result: RemoteResult<ZoteroStatusView>, checkedAt: string): ConnectionView {
  if (!result.ok) return { kind: 'remote-error', message: result.error.message }
  if (result.value.connected) {
    return { kind: 'connected', data: result.value, checkedAt }
  }
  return { kind: 'unavailable', data: result.value, checkedAt }
}

interface SourcesTabBodyProps extends SourcesTabProps {
  readonly sessionId: SourcesTabProps['sessionId']
}

/** The Sources panel controller: probe, workspace build, and the view. */
export function SourcesTab(props: SourcesTabProps) {
  // The body sits inside an error boundary that resets when the session changes.
  const sessionId = props.useSession((snapshot) => snapshot.sessionId)
  const client = props.useZoteroClient()
  return (
    <ZoteroSurfaceBoundary
      resetKey={sessionId}
      t={props.t}
      surface="sources"
      report={client.reportClientError}
    >
      <SourcesTabBody {...props} sessionId={sessionId} />
    </ZoteroSurfaceBoundary>
  )
}

/** The panel body: probe, workspace build, and the pure view. */
function SourcesTabBody({
  status,
  resolveAttachment,
  exportCitation,
  sourcePage,
  openResearchOrigin,
  researchLanguage,
  closeResearchOrigin,
  readUrlPdf,
  releaseUrlPdf,
  trackPdf,
  forgetPdf,
  libraryPreferences,
  openResource,
  openReader,
  t,
  sessionId,
  useSessions,
  useSessionAccess,
  useProjection,
  useRemoteAccess,
  useZoteroClient,
  inputActions,
}: SourcesTabBodyProps) {
  const client = useZoteroClient()
  // The directory for file address resolution. File views and address bases
  // use the projected `workingDirectory` through the official directory
  // selector; the list row's header directory is only its fallback.
  const cwd = useSessions((snapshot) => selectSessionDirectory(snapshot, sessionId))
  // The trail itself is local session data; only its wire-backed controls are
  // gated. A refused action would fail at the gateway, so the panel skips the
  // request and says why instead of rendering a permanent error.
  const canStatus = useRemoteAccess('zotero/status')
  const canResolve = useRemoteAccess('zotero/resolveAttachment')
  const canExport = useRemoteAccess('zotero/export')
  const canOpen = useRemoteAccess('zotero/openProtocol')
  const canReadUrlPdf = useRemoteAccess('zotero/readUrlPdf')
  const { state: probeState, runProbe } = useZoteroProbe(status, {
    initialAutoRun: true,
    enabled: canStatus,
  })
  const [checkedAt, setCheckedAt] = useState<string>(() => currentTime())
  const prevDataRef = useRef(probeState.data)

  useEffect(() => {
    if (probeState.data !== undefined && probeState.data !== prevDataRef.current) {
      prevDataRef.current = probeState.data
      setCheckedAt(currentTime())
    }
  }, [probeState.data])

  const statusState: ConnectionView = useMemo(() => {
    if (!canStatus) return { kind: 'no-access' }
    if (probeState.data !== undefined) {
      return probeState.data.connected
        ? { kind: 'connected', data: probeState.data, checkedAt }
        : { kind: 'unavailable', data: probeState.data, checkedAt }
    }
    if (probeState.error !== undefined) {
      return { kind: 'remote-error', message: probeState.error }
    }
    return { kind: 'loading' }
  }, [canStatus, probeState.data, probeState.error, checkedAt])

  const serverId = probeState.data?.connected ? probeState.data.serverId : undefined
  const projected = useProjection('zoteroSources')
  const setDraft = useMemo(
    () => (inputActions === undefined ? undefined : inputActions.setDraft.bind(inputActions)),
    [inputActions],
  )

  const projection = probeState.data?.sourceProjection
  const projectionState = projection?.state
  // The host projection is the only source of trail facts. A missing value
  // renders the gate below; the chat window, which sees only the opening
  // slice, is never folded.
  const workspace = useMemo(
    () => (projected === undefined ? undefined : withEvidenceMatch(projected, serverId)),
    [projected, serverId],
  )
  const projectionProblem = projectionGateOf({
    projection,
    hasProjected: projected !== undefined,
    canStatus,
    hasStatus: status !== undefined,
    hasProbeError: probeState.error !== undefined,
    t,
  })

  if (projectionProblem !== undefined || workspace === undefined) {
    return (
      <ResultSessionContext.Provider value={sessionId}>
        <>
          <WorkspaceToolbar connection={statusState} onRefresh={runProbe} t={t} />
          <div className={workspaceCss.empty}>
            <p
              role={projectionState === 'failed' ? 'alert' : 'status'}
              className={workspaceCss.emptyText}
            >
              {projectionProblem ?? t('sourceProjectionStatusUnavailable')}
            </p>
          </div>
        </>
      </ResultSessionContext.Provider>
    )
  }

  // The URL-PDF opener the evidence jump prefers over the resolved-path
  // fallback. It mirrors the library panel's flow: resolve, then either open
  // the local file the resolver named or download under the user-reading
  // permission. The lease follows the reader tab through the shared registry,
  // so closing the tab releases the file.
  const readPdf =
    openResource === undefined || !canResolve || resolveAttachment === undefined
      ? undefined
      : async (ref: string, evidence?: PdfEvidenceTarget): Promise<void> => {
          await openEvidenceTarget(
            {
              openResource,
              resolveAttachment,
              openReader,
              readUrlPdf,
              releaseUrlPdf,
              trackPdf,
              forgetPdf,
              libraryPreferences,
              canReadUrlPdf,
              labels: {
                fileNotFound: t('pdfFileNotFound'),
                urlDisabled: t('libraryUrlPdfDisabled'),
                readerUnavailable: t('libraryPdfReaderUnavailable'),
              },
            },
            sessionId,
            cwd,
            ref,
            evidence,
          )
        }

  return (
    <ResultSessionContext.Provider value={sessionId}>
      <ZoteroWorkspaceView
        key={sessionId ?? 'none'}
        workspace={workspace}
        connection={statusState}
        setDraft={setDraft}
        onRefresh={runProbe}
        openFile={
          openResource === undefined
            ? undefined
            : (path: string) => {
                openResource(fileAddressFor(sessionId, cwd, path))
              }
        }
        resolveAttachment={canResolve ? resolveAttachment : undefined}
        canExport={canExport}
        exportCitation={canExport ? exportCitation : undefined}
        sessionId={sessionId}
        sourcePage={sourcePage}
        researchOrigin={
          openResearchOrigin === undefined
            ? undefined
            : {
                useSessions,
                useSessionAccess,
                open: openResearchOrigin,
                language: researchLanguage?.() ?? 'en',
                cancel: () => closeResearchOrigin?.(sessionId),
              }
        }
        openPdf={readPdf}
        openProtocol={canOpen ? client.openProtocol : undefined}
        t={t}
      />
    </ResultSessionContext.Provider>
  )
}
