/** Research-origin source matches (including producer kind) and file-backed call records. */
import { RESULT_RECEIPT_PREFIX } from '../../src/constants.ts'
import { SessionSeq } from '@deepseek-ai/dsh-session'
import { expect, it } from 'vitest'
import { readResearchOrigin } from '../../src/research-origin.ts'
import { sourceIdFor } from '../../src/sources/research-index.ts'
import { commit, fixture, selection, signal } from './support/research-origin-fixture.ts'
import { createEventFactory } from './support/source-ledger-events.ts'

function retrieveFixture(options: Parameters<typeof fixture>[0] = {}) {
  const event = createEventFactory()
  const events = [
    event('tool/call', {
      callId: 'retrieve-1',
      name: 'zotero_retrieve',
      arguments: '{"ref":"zotero://user/0/item/ABCD1234"}',
    }),
    event('tool/result', {
      message: {
        toolCallId: 'retrieve-1',
        content: [{ type: 'text', text: 'retrieved passage' }],
      },
      meta: {
        items: [
          {
            source: 'fulltext',
            sourceRef: 'zotero://user/0/attachment/ATTACH01',
            preview: 'Preview text',
          },
        ],
      },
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
  }
  const found = fixture({
    ...options,
    eventsBySession: { original: { events, cursor: 1 } },
    withSourceRow: true,
    source,
  })
  return { ...found, id }
}

it('resolves a source-backed settlement and producer kind from replayed evidence', async () => {
  const found = retrieveFixture()
  const request = { ...selection, sourceId: found.id, rowId: 'row-1' } as const
  expect(await readResearchOrigin(found.ctx, request, signal)).toMatchObject({
    kind: 'call',
    sessionId: 'original',
    callId: 'retrieve-1',
    tool: 'zotero_retrieve',
    text: expect.stringContaining('retrieved passage'),
  })
  expect(
    await readResearchOrigin(found.ctx, { ...request, kind: 'producer' }, signal),
  ).toMatchObject({ kind: 'call', callId: 'retrieve-1' })
  await found.ctx.fiber.dispose()
})

const file = { attachmentId: 'att1', name: 'result.txt', bytes: 11 }
const receipt = (overrides: Record<string, unknown> = {}) => ({
  delivery: 'file',
  version: 1,
  tool: 'zotero_research',
  sessionId: 'original',
  callId: 'submit',
  summary: 'saved',
  createdAt: 1500,
  file,
  ...overrides,
})
const receiptText = (value: Record<string, unknown>) =>
  RESULT_RECEIPT_PREFIX + JSON.stringify(value)

function fileFixture(content: unknown[], options: Parameters<typeof fixture>[0] = {}) {
  const event = createEventFactory()
  const events = [
    event('tool/call', {
      callId: 'submit',
      name: 'zotero_research',
      arguments: '{"action":"record","job_id":"job-1"}',
    }),
    event('tool/result', {
      message: { toolCallId: 'submit', content: content as never },
      meta: { researchCommit: commit },
    }),
  ].map((item, index) => ({ ...item, seq: SessionSeq(index) }))
  return fixture({
    ...options,
    eventsBySession: { original: { events, cursor: 1 } },
  })
}

async function* chunks(...values: Uint8Array[]) {
  for (const value of values) yield value
}

it('reads file-backed call records when the attachment receipt matches', async () => {
  const payload = new TextEncoder().encode('hello world')
  const found = fileFixture(
    [
      { type: 'text', text: receiptText(receipt()) },
      { type: 'file', attachment: file },
    ],
    {
      attachments: {
        readFileStream: (_file, _signal) => chunks(payload),
      },
    },
  )
  const result = await readResearchOrigin(found.ctx, selection, signal)
  expect(result).toMatchObject({ kind: 'call', callId: 'submit' })
  if (result.kind === 'call') {
    expect(result.text).toContain('"action": "record"')
    expect(result.text).toContain('hello world')
    expect(result.nextOffset).toBeUndefined()
  }
  await found.ctx.fiber.dispose()
})

it('falls back to inline records when the receipt names another session or job', async () => {
  for (const value of [
    receipt({ sessionId: 'other' }),
    receipt({ callId: 'other' }),
    receipt({ callId: 'other', jobId: 'other-job' }),
  ]) {
    const found = fileFixture([
      { type: 'text', text: receiptText(value) },
      { type: 'file', attachment: file },
    ])
    const result = await readResearchOrigin(found.ctx, selection, signal)
    expect(result).toMatchObject({ kind: 'call' })
    if (result.kind === 'call') expect(result.text).toContain('Zotero persisted result:')
    await found.ctx.fiber.dispose()
  }
})

it('accepts a job receipt when the call arguments name the same job', async () => {
  const payload = new TextEncoder().encode('job payload')
  const found = fileFixture(
    [
      { type: 'text', text: receiptText(receipt({ callId: 'other', jobId: 'job-1' })) },
      { type: 'file', attachment: file },
    ],
    { attachments: { readFileStream: () => chunks(payload) } },
  )
  const result = await readResearchOrigin(found.ctx, selection, signal)
  expect(result).toMatchObject({ kind: 'call', text: expect.stringContaining('job payload') })
  await found.ctx.fiber.dispose()
})

it('returns budget when attachments are unavailable or the file exceeds the read cap', async () => {
  const content = [
    { type: 'text', text: receiptText(receipt()) },
    { type: 'file', attachment: file },
  ]
  const missing = fileFixture(content)
  expect(await readResearchOrigin(missing.ctx, selection, signal)).toEqual({ kind: 'budget' })
  await missing.ctx.fiber.dispose()
  const oversized = fileFixture(
    [
      { type: 'text', text: receiptText(receipt({ file: { ...file, bytes: 64 * 1024 * 1024 } })) },
      { type: 'file', attachment: { ...file, bytes: 64 * 1024 * 1024 } },
    ],
    { attachments: { readFileStream: () => chunks(new Uint8Array()) } },
  )
  expect(await readResearchOrigin(oversized.ctx, selection, signal)).toEqual({ kind: 'budget' })
  await oversized.ctx.fiber.dispose()
})

it('pages around the receipt prefix and flushes a trailing partial UTF-8 character', async () => {
  const payload = new TextEncoder().encode('é')
  const found = fileFixture(
    [
      { type: 'text', text: receiptText(receipt()) },
      { type: 'file', attachment: file },
    ],
    { attachments: { readFileStream: () => chunks(payload.slice(0, 1)) } },
  )
  const result = await readResearchOrigin(found.ctx, selection, signal)
  expect(result).toMatchObject({ kind: 'call' })
  if (result.kind === 'call') expect(result.text).toContain('\uFFFD')
  await found.ctx.fiber.dispose()
})

it('rethrows stream failures and aborts triggered while reading attachments', async () => {
  const content = [
    { type: 'text', text: receiptText(receipt()) },
    { type: 'file', attachment: file },
  ]
  const failing = fileFixture(content, {
    attachments: {
      readFileStream: async function* () {
        throw new Error('disk failure')
      },
    },
  })
  await expect(readResearchOrigin(failing.ctx, selection, signal)).rejects.toThrow('disk failure')
  await failing.ctx.fiber.dispose()
  const controller = new AbortController()
  const aborted = fileFixture(content, {
    attachments: {
      readFileStream: async function* () {
        controller.abort()
        yield new Uint8Array([1])
      },
    },
  })
  await expect(readResearchOrigin(aborted.ctx, selection, controller.signal)).rejects.toThrow()
  await aborted.ctx.fiber.dispose()
})
