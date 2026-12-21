import { SessionSeq } from '@deepseek-ai/dsh-session'
import { expect, it } from 'vitest'
import { readResearchOrigin } from '../../src/research-origin.ts'
import { sourceIdFor } from '../../src/sources/research-index.ts'
import { fixture, selection, signal } from './support/research-origin-fixture.ts'
import { createEventFactory } from './support/source-ledger-events.ts'

it('reports producer ambiguity when one producer settles but two qualify', async () => {
  const event = createEventFactory()
  const items = {
    items: [
      {
        source: 'fulltext',
        sourceRef: 'zotero://user/0/attachment/ATTACH01',
        preview: 'Preview text',
      },
    ],
  }
  const events = [
    event('tool/call', {
      callId: 'retrieve-1',
      name: 'zotero_retrieve',
      arguments: '{"ref":"zotero://user/0/item/ABCD1234"}',
    }),
    event('tool/result', {
      message: { toolCallId: 'retrieve-1', content: [{ type: 'text', text: 'empty' }] },
      meta: { items: [] },
    }),
    event('tool/call', {
      callId: 'retrieve-1',
      name: 'zotero_retrieve',
      arguments: '{"ref":"zotero://user/0/item/ABCD1234"}',
    }),
    event('tool/result', {
      message: { toolCallId: 'retrieve-1', content: [{ type: 'text', text: 'result' }] },
      meta: items,
    }),
  ].map((item, index) => ({ ...item, seq: SessionSeq(index) }))
  const id = sourceIdFor('original', 'retrieve-1:0')
  const found = fixture({
    eventsBySession: { original: { events, cursor: 3 } },
    withSourceRow: true,
    source: {
      id,
      callId: 'retrieve-1',
      originSessionId: 'original',
      originTool: 'zotero_retrieve',
      event: {
        sessionId: 'original',
        callId: 'retrieve-1',
        seq: 3,
        formatVersion: 4,
        settledAt: 4000,
      },
      ref: 'zotero://user/0/attachment/ATTACH01',
      kind: 'fulltext',
      text: 'Preview text',
      observedAt: 4000,
    },
  })
  const request = { ...selection, sourceId: id, rowId: 'row-1', kind: 'producer' } as const
  expect(await readResearchOrigin(found.ctx, request, signal)).toEqual({ kind: 'ambiguous' })
  await found.ctx.fiber.dispose()
})

it('accepts a legacy copied source id only when exactly one replayed candidate matches', async () => {
  const event = createEventFactory()
  const events = [
    event('tool/call', {
      callId: 'retrieve-1',
      name: 'zotero_retrieve',
      arguments: '{"ref":"zotero://user/0/item/ABCD1234"}',
    }),
    event('tool/result', {
      message: { toolCallId: 'retrieve-1', content: [{ type: 'text', text: 'result' }] },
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
  const source = {
    id: 'copied-source',
    callId: 'retrieve-1',
    originTool: 'zotero_retrieve',
    event: {
      sessionId: 'original',
      callId: 'retrieve-1',
      seq: 1,
      formatVersion: 4,
      settledAt: 2000,
    },
    ref: 'zotero://user/0/attachment/ATTACH01',
    kind: 'fulltext',
    text: 'Preview text',
    observedAt: 2000,
  }
  const found = fixture({
    serverOrigin: null,
    eventsBySession: { viewer: { events: [] }, original: { events, cursor: 1 } },
    withSourceRow: true,
    source,
  })
  const request = { ...selection, sourceId: 'copied-source', rowId: 'row-1' } as const
  expect(await readResearchOrigin(found.ctx, request, signal)).toMatchObject({
    kind: 'call',
    callId: 'retrieve-1',
  })
  await found.ctx.fiber.dispose()
})

it('requires the row to reference a known source id', async () => {
  const found = fixture({
    source: undefined,
  })
  const request = { ...selection, sourceId: 'missing-source', rowId: 'row-1' } as const
  expect(await readResearchOrigin(found.ctx, request, signal)).toEqual({ kind: 'missing' })
  await found.ctx.fiber.dispose()
})
