/**
 * The shell props every library-panel spec mounts with: the stubbed session,
 * tab, access, context-menu and composer hooks the panel reads.
 *
 * They live apart from `mountPanel` so the harness stays inside its size
 * ratchet; the fixtures and the scripted wire face stay with the mount.
 */

import type { ZoteroLibraryPanelProps } from '../../../src/client/components/library/ZoteroLibraryPanel.tsx'
import type { LibraryViewStore } from '../../../src/client/components/library/library-view-store.ts'
import type { ZoteroLibraryBrowseRequestView } from '../../../src/client/remote.ts'
import type { ContextMenuTarget } from '@deepseek-ai/dsh-client-ui-context-menu/client'
import { mockT } from './mock-translate.ts'
import { zoteroClientStub } from './zotero-client.ts'

/** One session snapshot row for the `useSessions` stub. */
export interface SessionStubRow {
  cwd?: string
  running?: boolean
  removed?: boolean
  projectionValues?: Readonly<Record<string, unknown>>
}

/** The session catalog row set the panel reads its directory from. */
export interface SessionStub {
  ids: string[]
  byId: Record<string, SessionStubRow>
  phase: 'ready'
  projectionsBySession: Record<string, { values: Readonly<Record<string, unknown>> }>
  /** The conversation this pane belongs to; defaults to the first id. */
  paneId?: string
}

/** The default one-session catalog used when a panel spec passes no sessions. */
export function defaultSessionStub(): SessionStub {
  return {
    ids: ['s1'],
    byId: { s1: { cwd: '/tmp/ws', running: true } },
    phase: 'ready',
    projectionsBySession: {},
  }
}

/** The wire face the specs script; loose, so a scripted spy stays assignable. */
export interface ScriptedFace {
  collectionPath: (request: unknown) => Promise<{ ok: boolean; value?: unknown; error?: unknown }>
  status: () => Promise<{ ok: boolean; value?: unknown; error?: unknown }>
  browse: (
    request: ZoteroLibraryBrowseRequestView,
  ) => Promise<{ ok: boolean; value?: unknown; error?: unknown }>
  search: (request: unknown) => Promise<{ ok: boolean; value?: unknown; error?: unknown }>
  item: (request: unknown) => Promise<{ ok: boolean; value?: unknown; error?: unknown }>
  childPage: (request: unknown) => Promise<{ ok: boolean; value?: unknown; error?: unknown }>
  export: (request: unknown) => Promise<{ ok: boolean; value?: unknown; error?: unknown }>
  invalidate: () => void
  setInstance?: (serverId: string | undefined) => void
  resolveAttachment: (ref: string) => Promise<{ ok: boolean; value?: unknown; error?: unknown }>
  openResource: (url: string) => void
}

/** What the stub props need from one mount. */
export interface PanelStubInput {
  /** The scripted wire face, spread into the props. */
  readonly face: Record<string, unknown>
  readonly sessions: SessionStub
  readonly inputActions: unknown
  readonly viewStore: LibraryViewStore
}

/** The stub props plus the context-menu targets they record. */
export interface PanelStubs {
  readonly props: ZoteroLibraryPanelProps
  /** Every `zoteroItem` target the list rows handed to `getTriggerProps`. */
  readonly contextMenuTargets: ContextMenuTarget[]
}

/**
 * Build the shell props for one mount.
 * @param input - the scripted face, sessions and the panel's view store.
 * @returns the props and the context-menu target log.
 */
export function panelStubProps(input: PanelStubInput): PanelStubs {
  const { face, sessions, inputActions, viewStore } = input
  // The pane-tab occurrence: its signal is what the view memory keys on.
  const occurrence = new AbortController()
  let lastSelection: unknown
  const contextMenuTargets: ContextMenuTarget[] = []
  const props = {
    t: mockT,
    useZoteroClient: zoteroClientStub,
    useTabInfo: () => ({
      tab: {
        id: 'library',
        signal: occurrence.signal,
        visible: true,
        actions: { openResource: face.openResource },
      },
    }),
    ...face,
    locale: { getSnapshot: () => ({ active: 'en' }) },
    useContextMenu: () => ({
      getTriggerProps: (target: ContextMenuTarget) => {
        contextMenuTargets.push(target)
        return {}
      },
    }),
    inputActions,
    viewStore,
    // Session-scope standard props: the pane tab is bound to one session.
    sessionId: (sessions.paneId ?? sessions.ids[0] ?? 's1') as never,
    // The access hooks default to the owner's grants; a viewer spec overrides
    // one through the surface argument.
    useAccess: (() => true) as never,
    useRemoteAccess: (() => true) as never,
    useSession: (select: (snapshot: unknown) => unknown) => {
      const paneId = sessions.paneId ?? sessions.ids[0] ?? 's1'
      return select({
        sessionId: paneId,
        cwd: sessions.byId[paneId]?.cwd,
        running: sessions.byId[paneId]?.running === true,
        removed: sessions.byId[paneId]?.removed === true,
        subagent: null,
        openState: 'open',
        blank: sessions.byId[paneId]?.running !== true,
      })
    },
    useProjection: (key: string) => {
      if (key !== 'workingDirectory') return undefined
      const paneId = sessions.paneId ?? sessions.ids[0] ?? 's1'
      return (
        sessions.projectionsBySession[paneId]?.values.workingDirectory ??
        sessions.byId[paneId]?.projectionValues?.workingDirectory
      )
    },
    // Memoize through the eq contract the store's hook honors: an equal
    // selection keeps object identity across renders, a changed one replaces
    // it. The stub reads the mutable `sessions` object live, so a test can
    // move the anchor mid-test.
    useSessions: (
      select: (snapshot: SessionStub) => unknown,
      eq?: (a: unknown, b: unknown) => boolean,
    ) => {
      const next = select(sessions)
      if (lastSelection !== undefined && eq?.(lastSelection, next)) return lastSelection
      lastSelection = next
      return next
    },
  } as unknown as ZoteroLibraryPanelProps
  return { props, contextMenuTargets }
}
