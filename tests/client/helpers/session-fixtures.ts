import type { SessionSnapshot } from '@deepseek-ai/dsh-api-session-controller/client'

/** A session snapshot with neutral defaults; set `sessionId` in each fixture. */
export function sessionOf(overrides: Partial<SessionSnapshot> = {}): SessionSnapshot {
  return {
    sessionId: 's1' as unknown as SessionSnapshot['sessionId'],
    pendingSubmissions: [],
    running: false,
    subagent: null,
    removed: false,
    openState: 'open',
    openError: null,
    hasMore: false,
    historyWasPartial: false,
    loadingOlder: false,
    historyLoadStatus: 'idle',
    promptError: null,
    blank: false,
    lastAgentError: null,
    promptAttempted: false,
    awaitingFirstTurn: false,
    ...overrides,
  }
}

/**
 * Session catalog answered by the standard `useSessions` source: one row per
 * Session, carrying the workspace root used to resolve file addresses.
 */
export interface SessionsStub {
  readonly ids: readonly string[]
  readonly byId: Readonly<
    Record<
      string,
      { readonly cwd?: string; readonly projectionValues?: Readonly<Record<string, unknown>> }
    >
  >
  readonly phase: 'ready'
  readonly projectionsBySession: Readonly<
    Record<string, { readonly values: Readonly<Record<string, unknown>> }>
  >
}

/**
 * Build a one-session catalog for `useSessions` directory resolution.
 * @param sessionId - the row's Session id.
 * @param cwd - header directory; omit when the Session reports none.
 * @param directory - projected `workingDirectory`; omit when none is present.
 * @returns the catalog snapshot.
 */
export function sessionsOf(sessionId = 's1', cwd?: string, directory?: string): SessionsStub {
  return {
    ids: [sessionId],
    byId: { [sessionId]: cwd === undefined ? {} : { cwd } },
    phase: 'ready',
    projectionsBySession:
      directory === undefined ? {} : { [sessionId]: { values: { workingDirectory: directory } } },
  }
}
