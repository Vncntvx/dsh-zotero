import { workspaceOf } from './support/source-ledger-view.js'
import { resultReceipt } from '../helpers/result-receipts.ts'
import type { ContentBlock } from '@deepseek-ai/dsh-llm'
import { AttachmentId } from '@deepseek-ai/dsh-attachment'
import type { SessionEvent } from '@deepseek-ai/dsh-session'
/**
 * The host-side literature-trail fold: settled Zotero outcomes become a
 * bounded workspace, unrelated and malformed events change nothing, and the
 * projection state survives a JSON round trip.
 * @module tests/host/source-ledger
 */

import { describe, expect, it } from 'vitest'
import { RESULT_RECEIPT_PREFIX } from '../../src/constants.js'

import {
  emptyLedgerState,
  factsOf,
  foldLedgerEvent,
  type SourceLedgerState,
} from '../../src/sources/event-ledger.js'
import { sourceWorkspaceSchema } from '../../src/sources/workspace-schema.js'
import { createSourceLedgerProjection } from '../../src/session-projection/source-ledger.js'
import { projectRetrieveMeta } from '../../src/presentation-meta.js'
import type { FulltextArtifactProvenance } from '../../src/local/fulltext-enhancer.js'
import { createEventFactory } from './support/source-ledger-events.js'

/** Project an evidence result and narrow to its arm; these cases are all evidence. */
function evidenceProjection(
  value: import('../../src/types.js').ZoteroEvidenceRetrieveResult,
  sources: readonly import('../../src/types.js').ZoteroEvidenceSource[] = [],
) {
  const meta = projectRetrieveMeta(value, sources)
  if (meta.mode !== 'evidence') throw new Error('expected an evidence projection')
  return meta
}

/** One committed event as the fold reads it. */
const event = createEventFactory()

const REF = 'zotero://user/0/item/ABCD1234?server=SERVER1'

const SEARCH_META = {
  returned: 1,
  total: 1,
  displayed: 1,
  omitted: 0,
  items: [{ ref: REF, title: 'Attention Is All You Need', creatorSummary: 'Vaswani', year: 2017 }],
}

it.each([
  'zotero_search',
  'zotero_get',
  'zotero_get_batch',
  'zotero_match_references',
  'zotero_retrieve',
])('does not duplicate %s rendered bodies in durable projection state', (name) => {
  const call = event('tool/call', { callId: name, name, arguments: '{}' })
  const large = 'rendered window '.repeat(1000)
  const result = event('tool/result', {
    meta: name === 'zotero_search' ? SEARCH_META : {},
    message: { toolCallId: name, content: [{ type: 'text', text: large }] },
  })
  const state = fold([call, result])
  expect(factsOf(state)).toHaveLength(1)
  expect(factsOf(state)[0]?.content).toEqual([])
  expect(JSON.stringify(state)).not.toContain(large)
  expect(workspaceOf(state)).toEqual(
    workspaceOf(
      fold([
        call,
        event('tool/result', {
          meta: name === 'zotero_search' ? SEARCH_META : {},
          message: { toolCallId: name, content: [] },
        }),
      ]),
    ),
  )
})

/** Fold the event list, starting from the empty state. */
function fold(events: readonly SessionEvent[]): SourceLedgerState {
  return events.reduce((state, entry) => foldLedgerEvent(state, entry), emptyLedgerState())
}

const ARTIFACT: FulltextArtifactProvenance = {
  parser: 'mineru',
  mode: 'free',
  artifactId: 'artifact-ledger',
  fingerprint: 'a'.repeat(64),
  sourceId: 'b'.repeat(64),
  generation: 'c'.repeat(64),
}

/** Replay retrieve presentation facts through the durable event boundary. */
function retrieveState(items: readonly unknown[]): SourceLedgerState {
  return fold([
    event('tool/call', {
      callId: 'artifact-read',
      name: 'zotero_retrieve',
      arguments: JSON.stringify({ ref: REF, query: 'attention' }),
    }),
    event('tool/result', {
      message: { toolCallId: 'artifact-read', content: [] },
      meta: { count: items.length, items, truncated: false, sourceAvailability: {} },
    }),
  ])
}

const FULLTEXT_ITEM = {
  source: 'fulltext',
  sourceRef: REF,
  preview: 'attention evidence',
  previewTruncated: false,
  textFormat: 'markdown',
  artifact: ARTIFACT,
}

describe('the host literature-trail fold', () => {
  it('records one settled Zotero search', () => {
    const state = fold([
      event('tool/call', {
        turn: 1,
        step: 1,
        callId: 'call-1',
        name: 'zotero_search',
        arguments: JSON.stringify({ query: 'attention' }),
      }),
      event('tool/result', {
        turn: 1,
        step: 1,
        message: { toolCallId: 'call-1', content: [{ type: 'text', text: 'ok' }] },
        meta: SEARCH_META,
      }),
    ])

    const workspace = workspaceOf(state)
    expect(workspace.sources).toHaveLength(1)
    expect(workspace.sources[0]?.ref).toBe(REF)
    expect(workspace.sources[0]?.serverIds).toEqual(['SERVER1'])
    expect(workspace.sources[0]?.searches[0]?.query).toBe('attention')
  })

  it('ignores unrelated tools and malformed results without throwing', () => {
    const state = fold([
      event('tool/call', {
        turn: 1,
        step: 1,
        callId: 'call-2',
        name: 'zotero_get',
        arguments: '{not-json',
      }),
      event('tool/result', {
        turn: 1,
        step: 1,
        message: {
          toolCallId: 'call-2', // Deliberately malformed durable input at the corruption boundary.
          content: 'not-an-array' as unknown as ContentBlock[],
          isError: true,
        },
        meta: { title: 'still no crash' },
      }),
      event('tool/call', {
        turn: 1,
        step: 1,
        callId: 'call-3',
        name: 'web_search',
        arguments: '{}',
      }),
      event('tool/result', {
        turn: 1,
        step: 1,
        message: { toolCallId: 'call-3', content: [] },
      }),
    ])
    expect(factsOf(state)).toHaveLength(1)
    expect(() => workspaceOf(state)).not.toThrow()
  })

  it('counts a settled retrieve as one evidence run', () => {
    const state = fold([
      event('tool/call', {
        turn: 1,
        step: 1,
        callId: 'call-4',
        name: 'zotero_retrieve',
        arguments: JSON.stringify({ ref: REF, query: 'attention' }),
      }),
      event('tool/result', {
        turn: 1,
        step: 1,
        message: { toolCallId: 'call-4', content: [{ type: 'text', text: 'passage' }] },
        meta: {
          items: [
            {
              source: 'fulltext',
              sourceRef: REF,
              preview: 'Self-attention relates positions.',
              previewTruncated: false,
            },
          ],
          count: 1,
          coverage: { complete: true },
          sourceAvailability: {},
          truncated: false,
        },
      }),
    ])
    const item = workspaceOf(state).sources[0]
    expect(item?.retrievalSummary?.runCount).toBe(1)
    expect(item?.evidence[0]?.text).toContain('Self-attention')
  })

  it('keeps identical fulltext excerpts at different source offsets distinct after JSON replay', () => {
    const state = retrieveState([
      { ...FULLTEXT_ITEM, start: 0, end: 18 },
      { ...FULLTEXT_ITEM, start: 100, end: 118 },
    ])
    const roundTripped: SourceLedgerState = JSON.parse(JSON.stringify(state))
    const workspace = sourceWorkspaceSchema.parse(workspaceOf(roundTripped))
    const passages = workspace.sources[0]!.evidence
    expect(passages).toHaveLength(2)
    expect(passages.map((entry) => [entry.start, entry.end])).toEqual([
      [0, 18],
      [100, 118],
    ])
    expect(passages.every((entry) => entry.textFormat === 'markdown')).toBe(true)
    expect(passages.map((entry) => entry.artifact)).toEqual([ARTIFACT, ARTIFACT])
  })

  it('keeps absent source offsets absent through presentation and replay', () => {
    const meta = evidenceProjection(
      {
        mode: 'evidence',
        ref: REF,
        evidence: [
          {
            source: 'fulltext',
            sourceRef: REF,
            text: 'attention',
            matchKind: 'lexical',
            textFormat: 'markdown',
            artifact: ARTIFACT,
          },
        ],
        sourcesSkipped: [],
        truncated: false,
        queryTerms: ['attention'],
      },
      ['fulltext'],
    )
    const workspace = sourceWorkspaceSchema.parse(workspaceOf(retrieveState(meta.items)))
    const passage = workspace.sources[0]!.evidence[0]
    expect(passage).toMatchObject({ textFormat: 'markdown', artifact: ARTIFACT })
    expect(passage).not.toHaveProperty('start')
    expect(passage).not.toHaveProperty('end')
  })

  it.each([
    { start: 0 },
    { end: 18 },
    { start: -1, end: 18 },
    { start: 20, end: 18 },
    { start: 0.5, end: 18 },
    { start: 0, end: Number.MAX_SAFE_INTEGER + 1 },
    { start: '0', end: 18 },
  ])('rejects malformed source offsets %j without recording a passage', (offsets) => {
    const workspace = workspaceOf(retrieveState([{ ...FULLTEXT_ITEM, ...offsets }]))
    expect(workspace.sources[0]?.evidence).toEqual([])
  })

  it.each([
    {
      artifact: {
        parser: 'mineru',
        mode: 'free',
        artifactId: ARTIFACT.artifactId,
        fingerprint: ARTIFACT.fingerprint,
        sourceId: ARTIFACT.sourceId,
      },
    },
    { artifact: { ...ARTIFACT, sourceId: '' } },
    { textFormat: 'text' },
    { textFormat: 'html' },
  ])('rejects malformed artifact facts %j without recording a passage', (facts) => {
    const workspace = workspaceOf(retrieveState([{ ...FULLTEXT_ITEM, ...facts }]))
    expect(workspace.sources[0]?.evidence).toEqual([])
  })

  it.each(['annotation', 'note', 'abstract'] as const)(
    'keeps only source-specific coordinates from a projected or replayed %s',
    (source) => {
      const canonical = {
        mode: 'evidence' as const,
        ref: REF,
        evidence: [
          {
            source,
            sourceRef: REF,
            text: 'attention',
            matchKind: 'lexical' as const,
            textFormat: 'markdown' as const,
            artifact: ARTIFACT,
            start: 1,
            end: 10,
          },
        ],
        sourcesSkipped: [],
        truncated: false,
        queryTerms: ['attention'],
      }
      const projected = evidenceProjection(canonical, [source]).items[0]!
      const workspace = sourceWorkspaceSchema.parse(
        workspaceOf(retrieveState([{ ...FULLTEXT_ITEM, source, start: 1, end: 10 }])),
      )
      for (const entry of [projected, workspace.sources[0]!.evidence[0]!]) {
        for (const field of ['textFormat', 'artifact']) expect(entry).not.toHaveProperty(field)
        expect(entry.start).toBe(source === 'note' ? 1 : undefined)
        expect(entry.end).toBe(source === 'note' ? 10 : undefined)
      }
    },
  )

  it('counts an unsettled call that names an item as a running operation', () => {
    const state = fold([
      event('tool/call', {
        turn: 1,
        step: 1,
        callId: 'call-running',
        name: 'zotero_get',
        arguments: JSON.stringify({ ref: REF }),
      }),
    ])
    const item = workspaceOf(state).sources[0]
    expect(item?.operations.running).toBe(1)
  })

  it('drops a call that never settled when the next turn starts', () => {
    const started = fold([
      event('tool/call', {
        turn: 1,
        step: 1,
        callId: 'call-5',
        name: 'zotero_search',
        arguments: '{}',
      }),
    ])
    expect(Object.keys(started.pending)).toHaveLength(1)
    const next = foldLedgerEvent(started, event('turn/start', { turn: 2 }))
    expect(Object.keys(next.pending)).toHaveLength(0)
    expect(factsOf(next)).toHaveLength(0)
    expect(foldLedgerEvent(next, event('turn/start', { turn: 3 })).researchBudget?.turn).toBe(3)
  })

  it('records a nested PTC dispatch', () => {
    const state = fold([
      event('tool/ptc-dispatch-start', {
        rootCallId: 'root-1',
        parentCallId: 'root-1',
        subCallId: 'root-1:ptc:1',
        name: 'zotero_get',
        arguments: { ref: REF },
      }),
      event('tool/ptc-dispatch', {
        rootCallId: 'root-1',
        parentCallId: 'root-1',
        subCallId: 'root-1:ptc:1',
        name: 'zotero_get',
        arguments: { ref: REF },
        isError: false,
        content: [{ type: 'text', text: 'title' }],
        meta: { title: 'Attention Is All You Need' },
      }),
    ])
    expect(factsOf(state)).toHaveLength(1)
    expect(workspaceOf(state).sources[0]?.title).toBe('Attention Is All You Need')
  })

  it('keeps a repeated PTC dispatch for the same subCallId a no-op', () => {
    const settle = {
      rootCallId: 'root-1',
      parentCallId: 'root-1',
      subCallId: 'root-1:ptc:1',
      name: 'zotero_get',
      arguments: { ref: REF },
      isError: false,
      content: [{ type: 'text' as const, text: 'title' }],
      meta: { title: 'Attention Is All You Need' },
    }
    const state = fold([
      event('tool/ptc-dispatch-start', settle),
      event('tool/ptc-dispatch', settle),
      event('tool/ptc-dispatch', settle),
    ])
    expect(factsOf(state)).toHaveLength(1)
  })

  it('records a PTC dispatch that outlives its turn, whose pending was cleared', () => {
    const state = fold([
      event('tool/ptc-dispatch-start', {
        rootCallId: 'root-1',
        parentCallId: 'root-1',
        subCallId: 'root-1:ptc:1',
        name: 'zotero_get',
        arguments: { ref: REF },
      }),
      event('turn/start', { turn: 2 }),
      event('tool/ptc-dispatch', {
        rootCallId: 'root-1',
        parentCallId: 'root-1',
        subCallId: 'root-1:ptc:1',
        name: 'zotero_get',
        arguments: { ref: REF },
        isError: false,
        content: [{ type: 'text', text: 'title' }],
        meta: { title: 'Attention Is All You Need' },
      }),
    ])
    // The late dispatch must still land: the trail records subagent outcomes
    // that outlive the turn which started them.
    expect(factsOf(state)).toHaveLength(1)
    expect(workspaceOf(state).sources[0]?.title).toBe('Attention Is All You Need')
  })

  it('keeps a job_output result only when it carries a durable receipt', () => {
    const receipt = resultReceipt({
      delivery: 'file',
      version: 1,
      tool: 'zotero_export',
      sessionId: 'session',
      callId: 'call-export',
      summary: 'zotero_export: full result persisted.',
      file: { attachmentId: 'attachment-1', name: 'export.json', bytes: 12 },
    })
    const withReceipt = fold([
      event('tool/call', {
        turn: 1,
        step: 1,
        callId: 'call-job-1',
        name: 'job_output',
        arguments: JSON.stringify({ job_id: 'job-1' }),
      }),
      event('tool/result', {
        turn: 1,
        step: 1,
        message: {
          toolCallId: 'call-job-1',
          content: [
            { type: 'text', text: `${RESULT_RECEIPT_PREFIX}${JSON.stringify(receipt)}` },
            {
              type: 'file',
              attachment: {
                attachmentId: AttachmentId('attachment-1'),
                name: 'export.json',
                bytes: 12,
              },
            },
          ],
        },
      }),
    ])
    expect(factsOf(withReceipt)).toHaveLength(1)

    const withoutReceipt = fold([
      event('tool/call', {
        turn: 1,
        step: 1,
        callId: 'call-job-2',
        name: 'job_output',
        arguments: JSON.stringify({ job_id: 'job-2' }),
      }),
      event('tool/result', {
        turn: 1,
        step: 1,
        message: { toolCallId: 'call-job-2', content: [{ type: 'text', text: 'plain' }] },
      }),
    ])
    expect(factsOf(withoutReceipt)).toHaveLength(0)
  })

  it('records one call once when its result is replayed', () => {
    const call = event('tool/call', {
      turn: 1,
      step: 1,
      callId: 'call-dup',
      name: 'zotero_search',
      arguments: JSON.stringify({ query: 'attention' }),
    })
    const result = event('tool/result', {
      turn: 1,
      step: 1,
      message: { toolCallId: 'call-dup', content: [] },
      meta: SEARCH_META,
    })
    const once = fold([call, result])
    const replayed = foldLedgerEvent(once, result)
    expect(replayed).toBe(once)
    expect(factsOf(once)).toHaveLength(1)
  })

  it('keeps the state and the served value JSON-safe', () => {
    const state = fold([
      event('tool/call', {
        turn: 1,
        step: 1,
        callId: 'call-6',
        name: 'zotero_search',
        arguments: JSON.stringify({ query: 'attention' }),
      }),
      event('tool/result', {
        turn: 1,
        step: 1,
        message: { toolCallId: 'call-6', content: [{ type: 'text', text: 'ok' }] },
        meta: SEARCH_META,
      }),
    ])
    const projectionState = { ledger: state }
    const roundTripped = JSON.parse(JSON.stringify(projectionState))
    expect(
      createSourceLedgerProjection().definition.stateSchema.safeParse(roundTripped).success,
    ).toBe(true)
    expect(sourceWorkspaceSchema.safeParse(workspaceOf(state)).success).toBe(true)
  })

  it('folds inherited events from a fork', () => {
    const state = fold([
      event('tool/call', {
        turn: 1,
        step: 1,
        callId: 'call-7',
        name: 'zotero_search',
        arguments: JSON.stringify({ query: 'attention' }),
      }),
      event('tool/result', {
        turn: 1,
        step: 1,
        message: { toolCallId: 'call-7', content: [] },
        meta: SEARCH_META,
      }),
    ])
    const projectionState = { ledger: state }
    expect(
      createSourceLedgerProjection().definition.wire.view(projectionState).sources,
    ).toHaveLength(1)
  })
})
