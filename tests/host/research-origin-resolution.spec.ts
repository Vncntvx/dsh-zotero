/** Research-origin resolution: session records, paging, direct coordinates and ambiguity. */
import { SessionSeq } from '@deepseek-ai/dsh-session'
import { expect, it } from 'vitest'
import { readResearchOrigin } from '../../src/research-origin.ts'
import { commit, fixture, selection, signal } from './support/research-origin-fixture.ts'
import { createEventFactory } from './support/source-ledger-events.ts'

const meta = { researchCommit: commit, researchOriginSessionId: 'original' }
const callEvent = (
  event: ReturnType<typeof createEventFactory>,
  callId: string,
  args = '{"action":"record"}',
) =>
  event('tool/call', {
    callId,
    name: 'zotero_research',
    arguments: args,
  })
const resultEvent = (
  event: ReturnType<typeof createEventFactory>,
  callId: string,
  text: string,
  value: unknown = meta,
) =>
  event('tool/result', {
    message: { toolCallId: callId, content: [{ type: 'text', text }] },
    meta: value,
  })

it('returns a located session and confirms the legacy origin for durable scopes', async () => {
  const event = createEventFactory()
  const events = [callEvent(event, 'submit'), resultEvent(event, 'submit', 'original result')]
  const found = fixture({
    serverOrigin: null,
    eventsBySession: { viewer: { events: [] }, original: { events } },
  })
  expect(
    await readResearchOrigin(
      found.ctx,
      { ...selection, scope: 'workspace', kind: 'session' },
      signal,
    ),
  ).toEqual({ kind: 'session', sessionId: 'original' })
  expect(found.confirmations()).toBe(1)
  expect(found.confirms()).toEqual([
    'workspace',
    commit,
    expect.objectContaining({
      sessionId: 'original',
      callId: 'submit',
      seq: 2,
      formatVersion: 4,
      settledAt: 2000,
    }),
    true,
  ])
  await found.ctx.fiber.dispose()
})

it('renders inline JSON with parsed arguments and pages long records from an offset', async () => {
  const event = createEventFactory()
  const long = 'x'.repeat(9000)
  const events = [callEvent(event, 'submit'), resultEvent(event, 'submit', long)]
  const paged = fixture({
    eventsBySession: { original: { events } },
  })
  const first = await readResearchOrigin(paged.ctx, selection, signal)
  expect(first).toMatchObject({
    kind: 'call',
    sessionId: 'original',
    callId: 'submit',
    tool: 'zotero_research',
    seq: 2,
    time: 2000,
    nextOffset: 8000,
  })
  if (first.kind === 'call') expect(first.text.length).toBe(8000)
  const second = await readResearchOrigin(paged.ctx, { ...selection, offset: 8000 }, signal)
  expect(second).toMatchObject({ kind: 'call' })
  if (first.kind === 'call' && second.kind === 'call') {
    expect(second.nextOffset).toBeUndefined()
    expect(second.text.length).toBeLessThanOrEqual(8000)
    expect(first.text + second.text).toContain(long)
    expect(first.text).toContain('"action": "record"')
  }
  await paged.ctx.fiber.dispose()
})

it('keeps unparseable tool arguments verbatim in the rendered record', async () => {
  const event = createEventFactory()
  const events = [callEvent(event, 'submit', 'not-json'), resultEvent(event, 'submit', 'done')]
  const paged = fixture({ eventsBySession: { original: { events } } })
  const result = await readResearchOrigin(paged.ctx, selection, signal)
  expect(result).toMatchObject({ kind: 'call' })
  if (result.kind === 'call') {
    expect(result.text).toContain('"not-json"')
    expect(result.text).toContain('"done"')
  }
  await paged.ctx.fiber.dispose()
})

it('reads only the recorded call/result coordinates when the origin carries a callSeq', async () => {
  const event = createEventFactory()
  const events = [
    callEvent(event, 'submit'),
    resultEvent(event, 'submit', 'original result'),
    event('user/message', { text: 'after' }),
  ].map((item, index) => ({ ...item, seq: SessionSeq(index) }))
  const fixtureResult = fixture({
    eventsBySession: { original: { events, cursor: 2 } },
    serverOrigin: {
      sessionId: 'original',
      callId: 'submit',
      event: {
        sessionId: 'original',
        callId: 'submit',
        seq: 1,
        callSeq: 0,
        formatVersion: 4,
        settledAt: 1000,
      },
    },
  })
  expect(await readResearchOrigin(fixtureResult.ctx, selection, signal)).toMatchObject({
    kind: 'call',
    callId: 'submit',
  })
  expect(fixtureResult.reads).toEqual([
    [0, 1],
    [1, 2],
  ])
  await fixtureResult.ctx.fiber.dispose()
})

it('ignores inherited events when no live matching result exists', async () => {
  const inherited = fixture({
    eventsBySession: { original: { inheritedEventCount: 3 } },
  })
  expect(await readResearchOrigin(inherited.ctx, selection, signal)).toEqual({ kind: 'missing' })
  await inherited.ctx.fiber.dispose()
})

it('reports ambiguity when two live results match the same research commit', async () => {
  const event = createEventFactory()
  const events = [
    callEvent(event, 'submit'),
    resultEvent(event, 'submit', 'first'),
    callEvent(event, 'again'),
    resultEvent(event, 'again', 'second'),
  ]
  const sameSession = fixture({
    eventsBySession: { original: { events } },
    serverOrigin: { sessionId: 'original' },
  })
  expect(await readResearchOrigin(sameSession.ctx, selection, signal)).toEqual({
    kind: 'ambiguous',
  })
  await sameSession.ctx.fiber.dispose()
  const bareMeta = { researchCommit: commit }
  const eventsFor = () => {
    const one = createEventFactory()
    return [callEvent(one, 'submit'), resultEvent(one, 'submit', 'first', bareMeta)]
  }
  const acrossSessions = fixture({
    serverOrigin: null,
    eventsBySession: {
      viewer: { events: eventsFor() },
      original: { events: eventsFor() },
    },
  })
  expect(await readResearchOrigin(acrossSessions.ctx, selection, signal)).toEqual({
    kind: 'ambiguous',
  })
  await acrossSessions.ctx.fiber.dispose()
})

it('reports missing when a live result belongs to another origin session', async () => {
  const event = createEventFactory()
  const events = [
    callEvent(event, 'submit'),
    resultEvent(event, 'submit', 'first', {
      researchCommit: commit,
      researchOriginSessionId: 'another-session',
    }),
  ]
  const filtered = fixture({
    eventsBySession: { original: { events } },
    serverOrigin: { sessionId: 'original' },
  })
  expect(await readResearchOrigin(filtered.ctx, selection, signal)).toEqual({ kind: 'missing' })
  await filtered.ctx.fiber.dispose()
})
