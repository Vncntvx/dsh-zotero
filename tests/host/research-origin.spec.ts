import { Context, Service } from '@deepseek-ai/cordis'
import { SessionId } from '@deepseek-ai/dsh-session'
import { expect, it } from 'vitest'
import { readResearchOrigin } from '../../src/research-origin.js'
import { ResearchIndex } from '../../src/sources/research-index.js'
import type { ResearchCommit } from '../../src/sources/research-model.js'
import { createEventFactory } from './support/source-ledger-events.js'

const revision = 'a'.repeat(64)
const commit: ResearchCommit = {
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
const selection = {
  sessionId: 'viewer',
  artifactId: commit.artifactId,
  revision,
  scope: 'workspace',
  kind: 'settlement',
} as const
const signal = new AbortController().signal

function fixture({
  allowed = true,
  revoke = false,
  nested = false,
  legacy = false,
  scope = 'workspace',
  missingOrigin = false,
  eventSession = 'original',
}: {
  allowed?: boolean
  revoke?: boolean
  nested?: boolean
  legacy?: boolean
  scope?: 'session' | 'workspace' | 'profile'
  missingOrigin?: boolean
  eventSession?: 'original' | 'viewer'
} = {}) {
  const ctx = new Context()
  const index = new ResearchIndex()
  const event = createEventFactory()
  const source = SessionId('original')
  const viewer = SessionId('viewer')
  const meta = {
    researchCommit: commit,
    researchOriginSessionId: eventSession === 'viewer' ? viewer : source,
  }
  const events = nested
    ? [
        event('tool/ptc-dispatch', {
          subCallId: 'nested-research',
          rootCallId: 'root',
          parentCallId: 'root',
          name: 'zotero_research',
          isError: false,
          arguments: { action: 'record' },
          content: [{ type: 'text', text: 'nested result' }],
          meta,
        }),
      ]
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
  index.restore(
    commit,
    [],
    [],
    undefined,
    0,
    scope,
    missingOrigin
      ? undefined
      : legacy
        ? { sessionId: viewer, legacy: true }
        : { sessionId: source, callId: nested ? 'nested-research' : 'submit' },
  )
  const session = { id: viewer, header: { id: viewer } }
  let reads = 0
  let targetAllowed = allowed
  let confirmed = 0
  class FixtureService extends Service {
    constructor(key: string, value: object) {
      super(ctx, key)
      Object.assign(this, value)
    }
  }
  new FixtureService('remoteAccess', {
    allows: ({ id }: { id: string }) => id === viewer || targetAllowed,
  })
  new FixtureService('sessions', { get: (id: string) => (id === viewer ? session : undefined) })
  new FixtureService('zotero', {
    researchRevision: () => ({ index, snapshot: index.get(commit.artifactId, revision) }),
    confirmLegacyResearchOrigin: () => {
      confirmed += 1
    },
  })
  new FixtureService('workspaceRegistry', { list: () => [{ sessionIds: [viewer, source] }] })
  new FixtureService('sessionQuery', {
    observeSession: (id: string) => ({
      header: { id, version: 4 },
      inheritedEventCount: 0,
      cursor: id === eventSession ? events.length - 1 : -1,
      data: {
        readEvents(start: number, end: number) {
          reads++
          if (revoke) targetAllowed = false
          return events.slice(start, end)
        },
      },
      [Symbol.dispose]() {},
    }),
  })
  return { ctx, reads: () => reads, confirmed: () => confirmed }
}

it('finds the session that actually recorded a legacy copied revision', async () => {
  const { ctx } = fixture({ legacy: true })
  try {
    const result = await readResearchOrigin(ctx, selection, signal)
    expect(result).toMatchObject({
      kind: 'call',
      sessionId: 'original',
      callId: 'submit',
      text: expect.stringContaining('original result'),
    })
  } finally {
    await ctx.fiber.dispose()
  }
})

it('keeps the session-scoped legacy search out of durable origin confirmation', async () => {
  const { ctx, confirmed } = fixture({
    scope: 'session',
    missingOrigin: true,
    eventSession: 'viewer',
  })
  try {
    expect(await readResearchOrigin(ctx, { ...selection, scope: 'session' }, signal)).toMatchObject(
      {
        kind: 'call',
        sessionId: 'viewer',
        callId: 'submit',
      },
    )
    expect(confirmed()).toBe(0)
  } finally {
    await ctx.fiber.dispose()
  }
})

it('locates the exact PTC child submission rather than its root call', async () => {
  const { ctx } = fixture({ nested: true })
  try {
    expect(await readResearchOrigin(ctx, selection, signal)).toMatchObject({
      kind: 'call',
      callId: 'nested-research',
      text: expect.stringContaining('nested result'),
    })
  } finally {
    await ctx.fiber.dispose()
  }
})

it('does not read a source without its own session grant', async () => {
  const { ctx, reads } = fixture({ allowed: false })
  try {
    expect(await readResearchOrigin(ctx, selection, signal)).toEqual({ kind: 'denied' })
    expect(reads()).toBe(0)
  } finally {
    await ctx.fiber.dispose()
  }
})

it('drops the result if permission changes during a source read', async () => {
  const { ctx } = fixture({ revoke: true })
  try {
    expect(await readResearchOrigin(ctx, selection, signal)).toEqual({ kind: 'denied' })
  } finally {
    await ctx.fiber.dispose()
  }
})
