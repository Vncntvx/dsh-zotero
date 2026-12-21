/** Research-origin guard branches: authorization races, event filters and source mismatches. */
import { SessionSeq } from '@deepseek-ai/dsh-session'
import { expect, it } from 'vitest'
import { readResearchOrigin } from '../../src/research-origin.ts'
import { sourceIdFor } from '../../src/sources/research-index.ts'
import { commit, fixture, selection, signal } from './support/research-origin-fixture.ts'
import { createEventFactory } from './support/source-ledger-events.ts'

const meta = { researchCommit: commit, researchOriginSessionId: 'original' }
const eventsFor = (result = 'original result', eventMeta: unknown = meta) => {
  const event = createEventFactory()
  return [
    event('tool/call', {
      callId: 'submit',
      name: 'zotero_research',
      arguments: '{"action":"record"}',
    }),
    event('tool/result', {
      message: { toolCallId: 'submit', content: [{ type: 'text', text: result }] },
      meta: eventMeta,
    }),
  ]
}

it('denies when authorization is revoked after loading the revision', async () => {
  let checks = 0
  const found = fixture({
    allows: (id) => (id === 'viewer' ? checks++ === 0 : true),
  })
  expect(await readResearchOrigin(found.ctx, selection, signal)).toEqual({ kind: 'denied' })
  await found.ctx.fiber.dispose()
})

it('denies when the current session loses authorization before candidate scanning', async () => {
  let checks = 0
  const found = fixture({
    allows: (id) => (id === 'viewer' ? checks++ <= 1 : true),
  })
  expect(await readResearchOrigin(found.ctx, selection, signal)).toEqual({ kind: 'denied' })
  await found.ctx.fiber.dispose()
})

it('skips candidates that are no longer allowed when the loop reaches them', async () => {
  let checks = 0
  const found = fixture({
    allows: (id) => (id === 'original' ? checks++ === 0 : true),
  })
  expect(await readResearchOrigin(found.ctx, selection, signal)).toEqual({ kind: 'missing' })
  await found.ctx.fiber.dispose()
})

it('denies when target authorization disappears while handling a read error', async () => {
  let checks = 0
  const found = fixture({
    allows: (id) => (id === 'original' ? checks++ <= 1 : true),
    eventsBySession: { original: { readError: new Error('read failed') } },
  })
  expect(await readResearchOrigin(found.ctx, selection, signal)).toEqual({ kind: 'denied' })
  await found.ctx.fiber.dispose()
})

it('denies when target authorization disappears before scanning events', async () => {
  let checks = 0
  const found = fixture({
    allows: (id) => (id === 'original' ? checks++ <= 1 : true),
  })
  expect(await readResearchOrigin(found.ctx, selection, signal)).toEqual({ kind: 'denied' })
  expect(checks).toBe(4)
  await found.ctx.fiber.dispose()
})

it('denies when the session identity changes after a match is found', async () => {
  let checks = 0
  const session = { id: 'viewer', header: { id: 'viewer' } }
  const found = fixture({
    sessions: {
      get: (id) => (id === 'viewer' && checks++ < 5 ? session : undefined),
    },
  })
  expect(await readResearchOrigin(found.ctx, selection, signal)).toEqual({ kind: 'denied' })
  await found.ctx.fiber.dispose()
})

it('denies when legacy confirmation revokes access before returning', async () => {
  let allowViewer = true
  const found = fixture({
    serverOrigin: null,
    eventsBySession: {
      viewer: { events: [] },
      original: { events: eventsFor() },
    },
    allows: (id) => id !== 'viewer' || allowViewer,
    confirm: () => {
      allowViewer = false
    },
  })
  expect(await readResearchOrigin(found.ctx, { ...selection, scope: 'workspace' }, signal)).toEqual(
    { kind: 'denied' },
  )
  expect(found.confirmations()).toBe(1)
  await found.ctx.fiber.dispose()
})

it('skips workspace sessions that are not allowed', async () => {
  const found = fixture({
    workspaceRegistry: { list: () => [{ sessionIds: ['viewer', 'original', 'blocked'] }] },
    allows: (id) => id !== 'blocked',
  })
  expect(await readResearchOrigin(found.ctx, selection, signal)).toMatchObject({ kind: 'call' })
  await found.ctx.fiber.dispose()
})

it('skips live facts whose sequence or call identity misses the recorded coordinate', async () => {
  const events = eventsFor().map((item, index) => ({ ...item, seq: SessionSeq(index) }))
  const mismatch = fixture({
    eventsBySession: { original: { events, cursor: 3 } },
    serverOrigin: {
      sessionId: 'original',
      callId: 'submit',
      event: {
        sessionId: 'original',
        callId: 'submit',
        seq: 2,
        formatVersion: 4,
        settledAt: 2000,
      },
    },
  })
  expect(await readResearchOrigin(mismatch.ctx, selection, signal)).toEqual({ kind: 'missing' })
  await mismatch.ctx.fiber.dispose()
  const otherCall = fixture({
    eventsBySession: { original: { events: eventsFor() } },
    serverOrigin: { sessionId: 'original', callId: 'different' },
  })
  expect(await readResearchOrigin(otherCall.ctx, selection, signal)).toEqual({ kind: 'missing' })
  await otherCall.ctx.fiber.dispose()
})

it('filters non-research tools, mismatched commits and malformed commit metadata', async () => {
  const event = createEventFactory()
  const otherTool = [
    event('tool/call', { callId: 'submit', name: 'zotero_search', arguments: '{}' }),
    event('tool/result', {
      message: { toolCallId: 'submit', content: [{ type: 'text', text: 'search' }] },
      meta,
    }),
  ]
  const toolFiltered = fixture({ eventsBySession: { original: { events: otherTool } } })
  expect(await readResearchOrigin(toolFiltered.ctx, selection, signal)).toEqual({ kind: 'missing' })
  await toolFiltered.ctx.fiber.dispose()
  for (const badMeta of [
    { researchCommit: { ...commit, artifactId: 'other' } },
    { researchCommit: { bad: true } },
  ]) {
    const filtered = fixture({
      eventsBySession: { original: { events: eventsFor('result', badMeta) } },
    })
    expect(await readResearchOrigin(filtered.ctx, selection, signal)).toEqual({ kind: 'missing' })
    await filtered.ctx.fiber.dispose()
  }
})

it('treats a direct coordinate at the same call and result sequence as one event', async () => {
  const event = createEventFactory()
  const events = [
    event('tool/ptc-dispatch', {
      subCallId: 'submit',
      rootCallId: 'root',
      parentCallId: 'root',
      name: 'zotero_research',
      isError: false,
      arguments: { action: 'record' },
      content: [{ type: 'text', text: 'ptc result' }],
      meta: { researchCommit: commit },
    }),
    event('user/message', { text: 'after' }),
  ].map((item, index) => ({ ...item, seq: SessionSeq(index) }))
  const found = fixture({
    eventsBySession: { original: { events, cursor: 1 } },
    serverOrigin: {
      sessionId: 'original',
      callId: 'submit',
      event: {
        sessionId: 'original',
        callId: 'submit',
        seq: 0,
        callSeq: 0,
        formatVersion: 4,
        settledAt: 1000,
      },
    },
  })
  expect(await readResearchOrigin(found.ctx, selection, signal)).toMatchObject({
    kind: 'call',
    callId: 'submit',
    text: expect.stringContaining('ptc result'),
  })
  expect(found.reads).toEqual([[0, 1]])
  await found.ctx.fiber.dispose()
})

it('skips inherited events before a live result and reports missing', async () => {
  const found = fixture({
    eventsBySession: {
      original: { events: eventsFor(), inheritedEventCount: 3 },
    },
    serverOrigin: { sessionId: 'original' },
  })
  expect(await readResearchOrigin(found.ctx, selection, signal)).toEqual({ kind: 'missing' })
  await found.ctx.fiber.dispose()
})

it('denies or budgets when access changes during or after attachment reads', async () => {
  const { RESULT_RECEIPT_PREFIX } = await import('../../src/constants.ts')
  const file = { attachmentId: 'att1', name: 'result.txt', bytes: 10 }
  const receipt = {
    delivery: 'file',
    version: 1,
    tool: 'zotero_research',
    sessionId: 'original',
    callId: 'submit',
    summary: 'saved',
    createdAt: 1000,
    file,
  }
  const build = (options: Parameters<typeof fixture>[0], args = '{"action":"record"}') => {
    const event = createEventFactory()
    const events = [
      event('tool/call', { callId: 'submit', name: 'zotero_research', arguments: args }),
      event('tool/result', {
        message: {
          toolCallId: 'submit',
          content: [
            { type: 'text', text: RESULT_RECEIPT_PREFIX + JSON.stringify(receipt) },
            { type: 'file', attachment: file },
          ] as never,
        },
        meta: { researchCommit: commit },
      }),
    ].map((item, index) => ({ ...item, seq: SessionSeq(index) }))
    return fixture({ ...options, eventsBySession: { original: { events, cursor: 1 } } })
  }
  let allowOriginal = true
  const revoked = build({
    allows: (id) => id === 'viewer' || (id === 'original' && allowOriginal),
    attachments: {
      readFileStream: async function* () {
        allowOriginal = false
        yield new Uint8Array([65])
      },
    },
  })
  expect(await readResearchOrigin(revoked.ctx, selection, signal)).toEqual({ kind: 'denied' })
  await revoked.ctx.fiber.dispose()
  const capped = build({
    attachments: {
      readFileStream: async function* () {
        yield { byteLength: 33 * 1024 * 1024 } as unknown as Uint8Array
      },
    },
  })
  expect(await readResearchOrigin(capped.ctx, selection, signal)).toEqual({ kind: 'budget' })
  await capped.ctx.fiber.dispose()
  const longPayload = new Uint8Array(9001).fill(120)
  const paged = build({
    attachments: {
      readFileStream: async function* () {
        yield longPayload
      },
    },
  })
  const page = await readResearchOrigin(paged.ctx, selection, signal)
  expect(page).toMatchObject({ kind: 'call', nextOffset: 8000 })
  await paged.ctx.fiber.dispose()
  let readCalled = false
  const hugeArgs = JSON.stringify({ action: 'record', blob: 'x'.repeat(9000) })
  const hugePrefix = build(
    {
      attachments: {
        readFileStream: async function* () {
          readCalled = true
          yield new Uint8Array()
        },
      },
    },
    hugeArgs,
  )
  expect(await readResearchOrigin(hugePrefix.ctx, selection, signal)).toMatchObject({
    kind: 'call',
    nextOffset: 8000,
  })
  expect(readCalled).toBe(false)
  await hugePrefix.ctx.fiber.dispose()
  let failAllowed = true
  const failingRevoked = build({
    allows: (id) => id === 'viewer' || (id === 'original' && failAllowed),
    attachments: {
      readFileStream: async function* () {
        failAllowed = false
        throw new Error('failure')
      },
    },
  })
  expect(await readResearchOrigin(failingRevoked.ctx, selection, signal)).toEqual({
    kind: 'denied',
  })
  await failingRevoked.ctx.fiber.dispose()
})

it('filters receipts and evidence mismatches for source-backed reads', async () => {
  const event = createEventFactory()
  const build = (metaValue: unknown, sourceOverrides: Record<string, unknown> = {}) => {
    const events = [
      event('tool/call', {
        callId: 'retrieve-1',
        name: 'zotero_retrieve',
        arguments: '{"ref":"zotero://user/0/item/ABCD1234"}',
      }),
      event('tool/result', {
        message: { toolCallId: 'retrieve-1', content: [{ type: 'text', text: 'result' }] },
        meta: metaValue,
      }),
    ].map((item, index) => ({ ...item, seq: SessionSeq(index) }))
    const id = sourceIdFor('original', 'retrieve-1:0')
    const source = {
      id,
      callId: 'retrieve-1',
      originSessionId: 'original',
      originTool: 'zotero_retrieve',
      event: {
        sessionId: 'original',
        callId: 'retrieve-1',
        seq: 1,
        callSeq: 0,
        formatVersion: 4,
        settledAt: 2000,
      },
      ref: 'zotero://user/0/attachment/ATTACH01',
      kind: 'fulltext',
      text: 'Preview text',
      observedAt: 2000,
      ...sourceOverrides,
    }
    return fixture({
      eventsBySession: { original: { events, cursor: 1 } },
      withSourceRow: true,
      source,
    })
  }
  const items = {
    items: [
      {
        source: 'fulltext',
        sourceRef: 'zotero://user/0/attachment/ATTACH01',
        preview: 'Preview text',
      },
    ],
  }
  for (const overrides of [
    { text: 'Different preview' },
    { ref: 'zotero://user/0/attachment/OTHER001' },
    { kind: 'note' },
    { observedAt: 3000 },
    { start: 0, end: 5 },
    { fingerprint: 'fp' },
    { callId: 'other' },
  ]) {
    const mismatch = build(items, overrides)
    const request = {
      ...selection,
      sourceId: sourceIdFor('original', 'retrieve-1:0'),
      rowId: 'row-1',
    } as const
    expect(await readResearchOrigin(mismatch.ctx, request, signal)).toEqual({ kind: 'missing' })
    await mismatch.ctx.fiber.dispose()
  }
})
