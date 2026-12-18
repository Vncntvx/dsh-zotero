/**
 * Session catalog state and stub service for the browser-half apply tests.
 */

export interface FakeSessionListState {
  ids: string[]
  byId: Record<string, { cwd?: string; projectionValues?: Readonly<Record<string, unknown>> }>
  phase: 'ready'
  projectionsBySession: Record<string, { values: Readonly<Record<string, unknown>> }>
}

export function fakeSessionListState(): FakeSessionListState {
  return { ids: [], byId: {}, phase: 'ready', projectionsBySession: {} }
}

export function fakeSessionsContext(
  getState: () => FakeSessionListState,
  parseRuntime: { get: (name: string) => unknown },
) {
  const sessions = {
    list: { getSnapshot: getState },
    binding: () => undefined,
  }
  return {
    sessions,
    get: (name: string) => (name === 'sessions' ? sessions : parseRuntime.get(name)),
  }
}
