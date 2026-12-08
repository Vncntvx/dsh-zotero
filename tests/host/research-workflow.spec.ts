import {
  buildSessionHeader,
  SessionId,
  SessionLogOffset,
  SessionSeq,
  type SessionEvent,
  type SessionEventMap,
} from '@deepseek-ai/dsh-session'
import { ToolCallId } from '@deepseek-ai/dsh-llm'
import { JobId } from '@deepseek-ai/dsh-jobs'
import { describe, expect, it } from 'vitest'
import { RESULT_RECEIPT_PREFIX } from '../../src/constants.js'
import { createSourceLedgerProjection } from '../../src/session-projection/source-ledger.js'
import type { ResearchCommit, ResearchRow } from '../../src/sources/research-model.js'
import { createEventFactory } from './support/source-ledger-events.js'
import { resultReceipt } from '../helpers/result-receipts.js'
import { setupCompositionLane } from '../helpers/lanes/composition-lane.js'

const hash = (n: number) => n.toString(16).padStart(64, '0')
const change = (rowId: string, row: ResearchRow) => ({ op: 'upsert' as const, rowId, row })
it('rebuilds scholarly receipts from v7, checkpoint tails and a fork prefix', async () => {
  const lane = await setupCompositionLane()
  try {
    const registry = lane.context.sessionProjections
    const owner = SessionId('scholarly-parent')
    const other = SessionId('scholarly-other')
    const header = buildSessionHeader(owner)
    const zero = SessionLogOffset(0)
    const events: SessionEvent[] = [
      { seq: SessionSeq(0), time: 0, type: 'turn/start', data: { turn: 1 } },
    ]
    const event = createEventFactory()
    const append = (entry: SessionEvent) =>
      events.push({ ...entry, seq: SessionSeq(events.length) })
    const completed = (name: string, patch: Partial<SessionEventMap['job/settled']> = {}) => {
      append(event('tool/call', { callId: name, name: 'scholarly_read', arguments: '{}' }))
      append(
        event('tool/result', {
          message: { toolCallId: name, content: [] },
          meta: { kind: 'background', jobId: name },
        }),
      )
      append({
        type: 'job/settled',
        seq: SessionSeq(0),
        time: 10,
        data: {
          jobId: JobId(name),
          owner,
          kind: 'scholarly',
          label: 'read',
          startedAt: 1,
          finishedAt: 10,
          toolCall: { callId: ToolCallId(name), rootCallId: ToolCallId(name) },
          status: 'completed',
          cause: 'producer',
          producerReported: true,
          ...patch,
        },
      })
    }
    const collect = (name: string, patch: Parameters<typeof resultReceipt>[0] = {}) => {
      const receipt = resultReceipt({
        tool: 'scholarly_read',
        sessionId: owner,
        jobId: name,
        callId: name,
        facts: {
          researchSources: [{ kind: 'fulltext', ref: '10.1000/a', text: 'Result' }],
        },
        ...patch,
      })
      const callId = `collect-${name}`
      append(
        event('tool/call', {
          callId,
          name: 'job_output',
          arguments: JSON.stringify({ job_id: name }),
        }),
      )
      append(
        event('tool/result', {
          message: {
            toolCallId: callId,
            content: [
              { type: 'text', text: RESULT_RECEIPT_PREFIX + JSON.stringify(receipt) },
              { type: 'file', attachment: receipt.file as never },
            ],
          },
        }),
      )
    }
    append(event('tool/call', { callId: 'valid', name: 'scholarly_read', arguments: '{}' }))
    append(event('tool/result', { message: { toolCallId: 'valid', content: [] } }))
    completed('valid')
    const cut = SessionLogOffset(events.length)
    const prefix = registry.restore({}, events, zero, header, zero).checkpoint
    collect('valid')
    completed('wrong-owner')
    collect('wrong-owner', { sessionId: other })
    completed('wrong-producer')
    collect('wrong-producer', { callId: 'another-call' })
    completed('unreported', { producerReported: false })
    collect('unreported')
    completed('unsuccessful', { status: 'failed' })
    collect('unsuccessful')
    completed('disallowed-tool')
    collect('disallowed-tool', { tool: 'unrecognized_tool' })
    const stale = { zoteroSources: { ...prefix.zoteroSources!, ver: 7 } }
    expect(registry.restoreFloor(stale)).toBe(zero)
    const full = registry.restore(stale, events, zero, header, zero)
    const incremental = registry.restore(prefix, events.slice(cut), cut, header, zero)
    expect(full.checkpoint).toEqual(incremental.checkpoint)
    expect(full.snapshot).toEqual(incremental.snapshot)
    const projection = createSourceLedgerProjection()
    expect(
      projection.definition.stateSchema.parse(prefix.zoteroSources?.val).ledger.researchJobs,
    ).toHaveProperty([':valid'], { callId: 'valid', owner, kind: 'scholarly' })
    const sources = (checkpoint: typeof prefix) => [
      ...projection
        .researchOf(projection.definition.stateSchema.parse(checkpoint.zoteroSources?.val))
        .sources.keys(),
    ]
    expect(sources(full.checkpoint)).toEqual(['valid:0'])
    const child = buildSessionHeader(SessionId('scholarly-child'), { isSeeded: true })
    const fork = registry.restore({}, events, zero, child, SessionLogOffset(events.length))
    expect(sources(fork.checkpoint)).toEqual(['valid:0'])
    const end = SessionLogOffset(events.length)
    const reopened = registry.restore(fork.checkpoint, [], end, child, end)
    expect(sources(reopened.checkpoint)).toEqual(['valid:0'])
  } finally {
    await lane.dispose()
  }
})

describe('research handoffs', () => {
  it('only indexes a Scholarly background result when a matching collection settles', () => {
    const event = createEventFactory()
    const projection = createSourceLedgerProjection()
    let state = projection.definition.init({} as never, 0 as never)
    type Event = Parameters<typeof projection.definition.apply>[1]
    const append = (...events: Event[]) => {
      for (const entry of events) state = projection.definition.apply(state, entry)
    }
    const receipt = resultReceipt({
      tool: 'scholarly_read',
      jobId: 'read-job',
      callId: 'producer',
      facts: { researchSources: [{ kind: 'fulltext', ref: '10.1000/a', text: 'Reported result' }] },
    })
    const collect = (callId: string, jobId: string) =>
      append(
        event('tool/call', {
          callId,
          name: 'job_output',
          arguments: JSON.stringify({ job_id: jobId }),
        }),
        event('tool/result', {
          message: {
            toolCallId: callId,
            content: [
              { type: 'text', text: RESULT_RECEIPT_PREFIX + JSON.stringify(receipt) },
              { type: 'file', attachment: receipt.file as never },
            ],
          },
        }),
      )
    append(event('tool/call', { callId: 'producer', name: 'scholarly_read', arguments: '{}' }))
    append(
      event('tool/result', {
        message: { toolCallId: 'producer', content: [] },
        meta: { kind: 'background', jobId: 'read-job' },
      }),
    )
    expect(projection.researchOf(state).sources.size).toBe(0)
    collect('wrong-collection', 'other-job')
    expect(projection.researchOf(state).sources.size).toBe(0)
    collect('premature-collection', 'read-job')
    expect(projection.researchOf(state).sources.size).toBe(0)
    append({
      type: 'job/settled',
      seq: SessionSeq(100),
      time: 100,
      data: {
        jobId: JobId('read-job'),
        owner: SessionId(receipt.sessionId),
        kind: 'scholarly',
        label: 'read',
        startedAt: 1,
        finishedAt: 100,
        toolCall: { callId: ToolCallId('producer'), rootCallId: ToolCallId('producer') },
        status: 'completed',
        cause: 'producer',
        producerReported: true,
      },
    })
    collect('first-collection', 'read-job')
    collect('second-collection', 'read-job')
    expect([...projection.researchOf(state).sources.keys()]).toEqual(['producer:0'])
  })

  it('replays evidence and invalidates only the stages that used the changed screening rows', () => {
    const event = createEventFactory()
    const projection = createSourceLedgerProjection()
    const initial = () => projection.definition.init({} as never, 0 as never)
    let state = initial()
    const log: Parameters<typeof projection.definition.apply>[1][] = []
    const append = (...events: typeof log) => {
      for (const entry of events) {
        log.push(entry)
        state = projection.definition.apply(state, entry)
      }
    }
    const index = () => projection.researchOf(state)
    const settle = (callId: string, name: string, meta: unknown, isError = false) =>
      append(
        event('tool/call', { callId, name, arguments: '{}' }),
        event('tool/result', { message: { toolCallId: callId, content: [], isError }, meta }),
      )
    const commit = (
      patch: Partial<ResearchCommit> &
        Pick<ResearchCommit, 'artifactId' | 'kind' | 'changes' | 'revision'>,
    ): ResearchCommit => ({
      version: 1,
      parents: [],
      inputs: [],
      status: 'complete',
      stage: 'analysis',
      gaps: [],
      ...patch,
    })
    const save = (data: ResearchCommit) => {
      expect(index().validate(data)).toBeUndefined()
      settle(data.revision, 'zotero_research', { researchCommit: data })
    }
    const papers = [
      { id: 'A', endpoint: 'recovery', n: 28, text: 'Recovery was measured in 28 cases.' },
      { id: 'B', endpoint: 'recovery', n: null, text: 'Recovery was the primary endpoint.' },
      { id: 'C', endpoint: 'survival', n: 12, text: 'Twelve patients were followed for survival.' },
    ]
    for (const paper of papers)
      settle(paper.id, 'zotero_retrieve', {
        mode: 'evidence',
        items: [
          {
            source: paper.id === 'B' ? 'abstract' : 'fulltext',
            sourceRef: `zotero://user/0/item/${paper.id.repeat(8)}`,
            preview: paper.text,
            previewTruncated: false,
          },
        ],
      })
    const screening = commit({
      artifactId: 'screening',
      kind: 'LiteratureSet',
      revision: hash(1),
      changes: papers.map(({ id }) =>
        change(id, { fields: { decision: 'include', ruleRevision: 1 } }),
      ),
    })
    const extraction = commit({
      artifactId: 'values',
      kind: 'ExtractionTable',
      revision: hash(2),
      changes: papers.map(({ id, endpoint, n }) =>
        change(id, {
          fields: { endpoint, n, availability: n === null ? 'not-reported' : 'reported' },
          sources: [{ sourceId: `${id}:0` }],
        }),
      ),
    })
    const comparison = commit({
      artifactId: 'comparison',
      kind: 'ClaimEvidenceMap',
      revision: hash(3),
      inputs: [
        { artifactId: 'screening', revision: hash(1), rowIds: ['A', 'B'] },
        { artifactId: 'values', revision: hash(2) },
      ],
      changes: [
        change('recovery', {
          fields: { endpoint: 'recovery' },
          sources: [{ sourceId: 'A:0' }, { sourceId: 'B:0', relation: 'limits' }],
        }),
        change('survival', { fields: { endpoint: 'survival' }, sources: [{ sourceId: 'C:0' }] }),
      ],
    })
    save(screening)
    save(extraction)
    save(comparison)
    expect(index().get('values')?.rows.get('B')?.fields['n']).toBeNull()
    expect(index().get('comparison')?.rows.get('survival')?.sources).toEqual([{ sourceId: 'C:0' }])
    expect(
      index().validate(
        commit({
          ...comparison,
          parents: [hash(3)],
          revision: hash(8),
          changes: [
            change('invalid', { fields: {}, sources: [{ sourceId: 'A:0', quote: 'fabricated' }] }),
          ],
        }),
      ),
    ).toContain('outside the observed text')
    const forkPoint = state
    save(
      commit({
        ...screening,
        parents: [hash(1)],
        revision: hash(4),
        changes: [change('B', { fields: { decision: 'exclude', ruleRevision: 2 } })],
      }),
    )
    expect(index().sources.size).toBe(3)
    expect(index().summaries()).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ id: 'comparison', status: 'needs-review' }),
        expect.objectContaining({ id: 'values', status: 'complete' }),
      ]),
    )
    expect(projection.researchOf(forkPoint).get('screening')?.commit.revision).toBe(hash(1))
    save(
      commit({
        ...comparison,
        parents: [hash(3)],
        revision: hash(5),
        inputs: [
          { artifactId: 'screening', revision: hash(4), rowIds: ['A', 'B'] },
          { artifactId: 'values', revision: hash(2) },
        ],
        changes: [
          change('recovery', { fields: { endpoint: 'recovery' }, sources: [{ sourceId: 'A:0' }] }),
        ],
      }),
    )
    const rebuilt = createSourceLedgerProjection()
    const replay = log.reduce(
      (current, entry) => rebuilt.definition.apply(current, entry),
      initial(),
    )
    expect(rebuilt.researchOf(replay).summaries()).toEqual(index().summaries())
    const page = rebuilt.pageOf(
      replay,
      { kind: 'research', id: 'comparison', revision: hash(5) },
      0,
      20,
    )
    expect(page?.workspace.researchRows?.[0]?.observations.map(({ id }) => id)).toEqual(['A:0'])
    expect(
      log.filter((entry) => entry.type === 'tool/call' && entry.data.name === 'zotero_retrieve'),
    ).toHaveLength(3)
  })

  it('keeps competing successful revisions and ignores failed or duplicate results', () => {
    const event = createEventFactory()
    const projection = createSourceLedgerProjection()
    let state = projection.definition.init({} as never, 0 as never)
    const settle = (n: number, parents: string[], isError = false) => {
      const meta = {
        researchCommit: {
          version: 1,
          artifactId: 'question',
          kind: 'ResearchQuestion',
          stage: 'scope',
          revision: hash(n),
          status: 'complete',
          inputs: [],
          parents,
          gaps: [],
          changes: [change('q', { text: `Question ${n}`, fields: {} })],
        },
      }
      state = projection.definition.apply(
        state,
        event('tool/ptc-dispatch', {
          rootCallId: 'root',
          parentCallId: 'root',
          subCallId: `call-${n}`,
          name: 'zotero_research',
          arguments: {},
          isError,
          content: [],
          meta,
        }),
      )
    }
    settle(1, [])
    settle(2, [hash(1)])
    settle(3, [hash(1)])
    settle(4, [hash(2)], true)
    settle(3, [hash(1)])
    expect(projection.researchOf(state).heads('question')).toEqual([hash(2), hash(3)])
    expect(projection.researchOf(state).get('question')).toBeUndefined()
    settle(5, [hash(2), hash(3)])
    expect(projection.researchOf(state).heads('question')).toEqual([hash(5)])
    expect(projection.researchOf(state).get('question', hash(2))?.rows.get('q')?.text).toBe(
      'Question 2',
    )
  })
})
