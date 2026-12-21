import { Context, Service } from '@deepseek-ai/cordis'
import { SessionId } from '@deepseek-ai/dsh-session'
import type { SessionEvent } from '@deepseek-ai/dsh-session'
import { ResearchIndex } from '../../../src/sources/research-index.ts'
import type { ResearchCommit, ResearchRevisionOrigin } from '../../../src/sources/research-model.ts'
import { createEventFactory } from './source-ledger-events.ts'

export const revision = 'a'.repeat(64)
export const commit: ResearchCommit = {
  version: 2,
  revision,
  artifactId: 'question',
  kind: 'ResearchQuestion',
  stage: 'protocol',
  status: 'active',
  parents: [],
  inputs: [],
  gaps: [],
  changes: [],
}
export const selection = {
  sessionId: 'viewer',
  artifactId: commit.artifactId,
  revision,
  scope: 'workspace',
  kind: 'settlement',
} as const
export const signal: AbortSignal = new AbortController().signal

class FixtureService extends Service {
  constructor(ctx: Context, key: string, value: object) {
    super(ctx, key)
    Object.assign(this, value)
  }
}

export interface EventSpec {
  events?: SessionEvent[]
  cursor?: number
  inheritedEventCount?: number
  version?: number
  readError?: unknown
  onRead?: (start: number, end: number) => void
  throwOnRead?: unknown
}

export interface FixtureOptions {
  allows?: (id: string) => boolean
  session?: object | undefined
  sessions?: {
    get: (id: string) => object | undefined
  }
  snapshot?: { index: ResearchIndex; snapshot: ReturnType<ResearchIndex['get']> }
  missingSnapshot?: boolean
  revisionError?: unknown
  eventsBySession?: Record<string, EventSpec>
  omittedQuery?: boolean
  workspaceRegistry?: { list: () => Array<{ sessionIds: string[] }> } | null
  listSessions?: () => Promise<Array<{ header: { id: string } }>>
  confirm?: (
    session: unknown,
    scope: string,
    commit: unknown,
    origin: unknown,
    authorized: () => boolean,
  ) => void
  serverOrigin?: ResearchRevisionOrigin | null
  source?: Record<string, unknown>
  withSourceRow?: boolean
  defaultEvents?: boolean
  index?: ResearchIndex
  attachments?: {
    readFileStream: (file: unknown, signal: AbortSignal) => AsyncIterable<Uint8Array>
  }
}

export function fixture(options: FixtureOptions = {}) {
  const ctx = new Context()
  const index = options.index ?? new ResearchIndex()
  const event = createEventFactory()
  const source = SessionId('original')
  const viewer = SessionId('viewer')
  const meta = {
    researchCommit: commit,
    researchOriginSessionId: source,
  }
  const defaultEvents =
    options.defaultEvents === false
      ? []
      : [
          event('tool/call', {
            callId: 'submit',
            name: 'zotero_research',
            arguments: '{"action":"record"}',
          }),
          event('tool/result', {
            message: { toolCallId: 'submit', content: [{ type: 'text', text: 'original result' }] },
            meta,
          }),
        ]
  const sources = options.source === undefined ? [] : [options.source]
  const commitValue = options.withSourceRow
    ? {
        ...commit,
        changes: [
          {
            op: 'upsert' as const,
            rowId: 'row-1',
            row: {
              fields: {},
              sources: [{ sourceId: options.source!.id as string }],
            },
          },
        ],
      }
    : commit
  index.restore(
    commitValue,
    sources as never,
    [],
    undefined,
    0,
    'workspace',
    options.serverOrigin === undefined
      ? options.defaultEvents === false
        ? undefined
        : { sessionId: 'original', callId: 'submit' }
      : (options.serverOrigin ?? undefined),
  )
  const session = options.session ?? { id: viewer, header: { id: viewer } }
  const observed: string[] = []
  const reads: Array<[number, number]> = []
  let confirmations = 0
  let confirms: unknown[] = []
  const sessions = options.sessions ?? {
    get: (id: string) => (id === viewer ? session : undefined),
  }
  const allows = options.allows ?? ((id: string) => id === viewer || id === source)
  new FixtureService(ctx, 'remoteAccess', {
    allows: ({ id }: { id: string }) => allows(id),
  })
  new FixtureService(ctx, 'sessions', sessions)
  new FixtureService(ctx, 'zotero', {
    researchRevision: async () => {
      if (options.revisionError !== undefined) throw options.revisionError
      if (options.missingSnapshot) return { index, snapshot: undefined }
      if (options.snapshot !== undefined) return options.snapshot
      return { index, snapshot: index.get(commitValue.artifactId, revision) }
    },
    confirmLegacyResearchOrigin: (
      _session: unknown,
      scope: string,
      value: unknown,
      origin: unknown,
      authorized: () => boolean,
    ) => {
      confirmations += 1
      confirms = [scope, value, origin, authorized()]
      options.confirm?.(_session, scope, value, origin, authorized)
    },
  })
  if (options.workspaceRegistry !== null) {
    new FixtureService(
      ctx,
      'workspaceRegistry',
      options.workspaceRegistry ?? {
        list: () => [{ sessionIds: [viewer, source] }],
      },
    )
  }
  if (options.attachments !== undefined) {
    new FixtureService(ctx, 'attachments', options.attachments)
  }
  if (options.omittedQuery !== true) {
    new FixtureService(ctx, 'sessionQuery', {
      listSessions: async () => options.listSessions?.() ?? [{ header: { id: source } }],
      observeSession: async (id: string) => {
        observed.push(id)
        const spec: EventSpec = options.eventsBySession?.[id] ?? {
          events: defaultEvents,
        }
        if (spec.readError !== undefined) throw spec.readError
        const events = spec.events ?? []
        return {
          header: { id, version: spec.version ?? 4 },
          inheritedEventCount: spec.inheritedEventCount ?? 0,
          cursor: spec.cursor ?? events.length - 1,
          data: {
            readEvents(start: number, end: number) {
              reads.push([start, end])
              spec.onRead?.(start, end)
              if (spec.throwOnRead !== undefined) throw spec.throwOnRead
              return events.slice(start, end)
            },
          },
          [Symbol.dispose]() {},
        }
      },
    })
  }
  return {
    ctx,
    index,
    session,
    observed,
    reads,
    confirmations: () => confirmations,
    confirms: () => confirms,
    source,
    viewer,
  }
}
