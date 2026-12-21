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
import { expect, it } from 'vitest'
import { RESULT_RECEIPT_PREFIX } from '../../src/constants.js'
import { createSourceLedgerProjection } from '../../src/session-projection/source-ledger.js'
import { createEventFactory } from './support/source-ledger-events.js'
import { resultReceipt } from '../helpers/result-receipts.js'
import { setupCompositionLane } from '../helpers/lanes/composition-lane.js'

it('rebuilds scholarly receipts from init and preserves them across a persisted row', async () => {
  // Mounting the composition registers the real projection on the target
  // registry; the assertions below drive the unit contract it registers.
  const lane = await setupCompositionLane()
  try {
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
    const projection = createSourceLedgerProjection()
    const { definition } = projection
    /** The unit contract's pure fold: `init` for the header, then every event from `from`. */
    const fold = (
      sessionHeader: ReturnType<typeof buildSessionHeader>,
      inherited: SessionLogOffset,
      from: number,
    ) => {
      let state = definition.init(sessionHeader, inherited)
      for (const event of events.slice(from)) state = definition.apply(state, event)
      return state
    }
    const prefix = fold(header, zero, 0)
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
    // The persisted-cache version gate is host-owned (`sessionData` returns a
    // row whose `ver` differs from `stateVersion` to `init`); the plugin owns
    // the version it stamps and the schema that must refuse unusable state.
    expect(definition.stateVersion).toBe(9)
    expect(definition.stateSchema.safeParse({ invalid: true }).success).toBe(false)
    const full = fold(header, zero, 0)
    // A persisted row is the state encoded as plain JSON and decoded through the
    // schema; that round trip must preserve every folded fact a consumer reads.
    // (`blockChunks` is the bounded read window, not meaning.)
    const checkpoint = definition.stateSchema.parse(JSON.parse(JSON.stringify(full)))
    expect(checkpoint.ledger.researchJobs).toEqual(full.ledger.researchJobs)
    expect([...projection.researchOf(checkpoint).sources.keys()]).toEqual([
      ...projection.researchOf(full).sources.keys(),
    ])
    expect(definition.stateSchema.parse(prefix).ledger.researchJobs).toHaveProperty([':valid'], {
      callId: 'valid',
      owner,
      kind: 'scholarly',
    })
    const sources = (state: typeof prefix) => [
      ...projection.researchOf(definition.stateSchema.parse(state)).sources.keys(),
    ]
    const sourceId = `source:${owner.length}:${owner}:7:valid:0`
    expect(sources(full)).toEqual([sourceId])
    const child = buildSessionHeader(SessionId('scholarly-child'), { isSeeded: true })
    const fork = fold(child, SessionLogOffset(events.length), 0)
    expect(sources(fork)).toEqual([sourceId])
    // A reopened Session with an empty tail adds nothing: the unit invents no sources.
    const end = SessionLogOffset(events.length)
    expect(sources(fold(child, end, end))).toEqual([])
  } finally {
    await lane.dispose()
  }
})
