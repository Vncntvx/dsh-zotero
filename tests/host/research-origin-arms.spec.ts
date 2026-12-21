import { expect, it } from 'vitest'
import { readResearchOrigin } from '../../src/research-origin.ts'
import { ResearchIndex } from '../../src/sources/research-index.ts'
import type { ResearchCommit } from '../../src/sources/research-model.ts'
import { commit, fixture, revision, selection, signal } from './support/research-origin-fixture.ts'

it('rejects invalid selections and aborts before touching services', async () => {
  const { ctx } = fixture()
  try {
    await expect(
      readResearchOrigin(ctx, { ...selection, revision: 'not-a-hash' }, signal),
    ).rejects.toThrow()
    await expect(
      readResearchOrigin(ctx, { ...selection, kind: 'producer' }, signal),
    ).rejects.toThrow()
    const aborted = new AbortController()
    aborted.abort()
    await expect(readResearchOrigin(ctx, selection, aborted.signal)).rejects.toMatchObject({
      name: 'AbortError',
    })
  } finally {
    await ctx.fiber.dispose()
  }
})

it('checks current session access, session lookup and snapshot availability', async () => {
  const denied = fixture({ allows: () => false })
  expect(await readResearchOrigin(denied.ctx, selection, signal)).toEqual({ kind: 'denied' })
  await denied.ctx.fiber.dispose()
  const missing = fixture({ sessions: { get: () => undefined } })
  expect(await readResearchOrigin(missing.ctx, selection, signal)).toEqual({ kind: 'missing' })
  await missing.ctx.fiber.dispose()
  const noSnapshot = fixture({ missingSnapshot: true })
  expect(await readResearchOrigin(noSnapshot.ctx, selection, signal)).toEqual({ kind: 'missing' })
  await noSnapshot.ctx.fiber.dispose()
  let calls = 0
  const replaced = fixture({
    sessions: {
      get: () => {
        calls += 1
        return calls === 1 ? { id: 'viewer', header: { id: 'viewer' } } : { id: 'other' }
      },
    },
  })
  expect(await readResearchOrigin(replaced.ctx, selection, signal)).toEqual({ kind: 'missing' })
  await replaced.ctx.fiber.dispose()
})

it('throws when session history or the zotero service is unavailable', async () => {
  const noQuery = fixture({ omittedQuery: true })
  await expect(readResearchOrigin(noQuery.ctx, selection, signal)).rejects.toThrow(
    'Session history is unavailable.',
  )
  await noQuery.ctx.fiber.dispose()
})

it('denies an origin session the viewer cannot access', async () => {
  const blocked = fixture({
    allows: (id) => id === 'viewer',
  })
  expect(await readResearchOrigin(blocked.ctx, selection, signal)).toEqual({ kind: 'denied' })
  await blocked.ctx.fiber.dispose()
})

it('validates selected source ids against the row links before reading history', async () => {
  // Build a snapshot that has rows but no matching source.
  const rich: ResearchCommit = {
    ...commit,
    changes: [
      {
        op: 'upsert',
        rowId: 'row-1',
        row: { fields: {}, sources: [{ sourceId: 'missing-source' }] },
      },
    ],
  }
  const richIndex = new ResearchIndex()
  richIndex.restore(rich, [], [], undefined, 0, 'workspace', {
    sessionId: 'original',
    callId: 'submit',
  })
  const staleSource = fixture({
    index: richIndex,
    snapshot: { index: richIndex, snapshot: richIndex.get(commit.artifactId, revision) },
    eventsBySession: {},
  })
  expect(
    await readResearchOrigin(
      staleSource.ctx,
      { ...selection, rowId: 'row-1', sourceId: 'missing-source' },
      signal,
    ),
  ).toEqual({ kind: 'missing' })
  await staleSource.ctx.fiber.dispose()
  const wrongRow = fixture({
    index: richIndex,
    snapshot: { index: richIndex, snapshot: richIndex.get(commit.artifactId, revision) },
    eventsBySession: {},
  })
  expect(
    await readResearchOrigin(
      wrongRow.ctx,
      { ...selection, rowId: 'other-row', sourceId: 'missing-source' },
      signal,
    ),
  ).toEqual({ kind: 'missing' })
  await wrongRow.ctx.fiber.dispose()
})

it('searches legacy workspace, profile and parent-session candidates', async () => {
  const workspace = fixture({
    serverOrigin: undefined,
    defaultEvents: false,
    session: { id: 'viewer', header: { id: 'viewer', parentSession: 'parent-1' } },
    eventsBySession: {},
  })
  expect(
    await readResearchOrigin(workspace.ctx, { ...selection, scope: 'workspace' }, signal),
  ).toEqual({ kind: 'unrecorded' })
  expect(workspace.observed).toEqual(['viewer', 'original'])
  await workspace.ctx.fiber.dispose()

  const profile = fixture({
    serverOrigin: undefined,
    defaultEvents: false,
    workspaceRegistry: null,
    session: { id: 'viewer', header: { id: 'viewer', parentSession: 'parent-1' } },
    listSessions: async () => [{ header: { id: 'original' } }, { header: { id: 'extra' } }],
    eventsBySession: {},
  })
  expect(await readResearchOrigin(profile.ctx, { ...selection, scope: 'profile' }, signal)).toEqual(
    { kind: 'unrecorded' },
  )
  expect(profile.observed).toEqual(['viewer', 'original'])
  await profile.ctx.fiber.dispose()

  const parent = fixture({
    serverOrigin: undefined,
    defaultEvents: false,
    workspaceRegistry: null,
    session: { id: 'viewer', header: { id: 'viewer', parentSession: 'parent-1' } },
    eventsBySession: {},
    allows: (id) => id === 'viewer' || id === 'parent-1',
  })
  expect(await readResearchOrigin(parent.ctx, { ...selection, scope: 'session' }, signal)).toEqual({
    kind: 'unrecorded',
  })
  expect(parent.observed).toEqual(['viewer', 'parent-1'])
  await parent.ctx.fiber.dispose()
})

it('reports budget when legacy candidate discovery exceeds the bounded session count', async () => {
  const many = fixture({
    serverOrigin: undefined,
    defaultEvents: false,
    allows: () => true,
    workspaceRegistry: null,
    listSessions: async () =>
      Array.from({ length: 45 }, (_, index) => ({ header: { id: `s-${index}` } })),
  })
  expect(await readResearchOrigin(many.ctx, { ...selection, scope: 'profile' }, signal)).toEqual({
    kind: 'budget',
  })
  await many.ctx.fiber.dispose()
})

it('ignores missing sessions during observation, surfaces other failures and abort signals', async () => {
  const notFound = fixture({
    eventsBySession: {
      original: {
        readError: Object.assign(new Error('missing'), { code: 'SESSION_QUERY_SESSION_NOT_FOUND' }),
      },
    },
  })
  expect(await readResearchOrigin(notFound.ctx, selection, signal)).toEqual({ kind: 'missing' })
  await notFound.ctx.fiber.dispose()
  const exploding = fixture({
    eventsBySession: {
      original: { readError: new Error('query down') },
    },
  })
  await expect(readResearchOrigin(exploding.ctx, selection, signal)).rejects.toThrow('query down')
  await exploding.ctx.fiber.dispose()
  const aborted = new AbortController()
  const canceling = fixture({
    eventsBySession: {
      original: {
        events: [{ seq: 1 } as never],
        onRead: () => aborted.abort(),
        throwOnRead: new Error('stopped'),
      },
    },
  })
  await expect(readResearchOrigin(canceling.ctx, selection, aborted.signal)).rejects.toMatchObject({
    name: 'AbortError',
  })
  await canceling.ctx.fiber.dispose()
})

it('returns budget when the uncounted observation prefix exceeds the event budget', async () => {
  const over = fixture({
    serverOrigin: { sessionId: 'original' },
    eventsBySession: { original: { events: [], cursor: 100_000 } },
  })
  expect(await readResearchOrigin(over.ctx, selection, signal)).toEqual({ kind: 'budget' })
  await over.ctx.fiber.dispose()
})
