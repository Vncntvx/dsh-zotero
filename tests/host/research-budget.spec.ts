import type { Agent } from '@deepseek-ai/dsh-agent'
import { createUnpublishedSession } from '@deepseek-ai/dsh-agent-loop-testkit'
import { ToolCallId } from '@deepseek-ai/dsh-llm'
import { SessionId } from '@deepseek-ai/dsh-session'
import { describe, expect, it } from 'vitest'
import { setupHostLane } from '../helpers/lanes/host-lane.js'
import { composeResearchStorage } from '../helpers/research-storage.js'
import { emptyLedgerState, foldLedgerEvent } from '../../src/sources/event-ledger.js'
import {
  activateBudget,
  isResearchBudgetTool,
  reserveResearchCall,
  resetBudget,
  usageOf,
} from '../../src/sources/research-budget.js'
import { createEventFactory } from './support/source-ledger-events.js'

describe('research budget admission', () => {
  it('classifies discovery and research I/O tools into the cumulative budget', () => {
    const discovery = [
      'zotero_search',
      'zotero_search_parsed',
      'scholarly_search',
      'scholarly_citations',
    ]
    const reads = [
      'zotero_get',
      'zotero_get_batch',
      'zotero_match_references',
      'zotero_retrieve',
      'zotero_browse',
      'zotero_export',
      'zotero_changes',
      'scholarly_get',
      'scholarly_verify',
      'scholarly_read',
      'scholarly_cite',
    ]
    let budget = activateBudget(resetBudget(undefined, 1), 'protocol')!
    for (const [index, name] of [...discovery, ...reads].entries()) {
      expect(isResearchBudgetTool(name)).toBe(true)
      budget = reserveResearchCall(budget, name, name, {
        limit: 8,
        ref: `work-${index}`,
      })!
    }
    expect(usageOf(budget, 'protocol')).toMatchObject({
      searches: 3,
      reads: reads.length,
    })
    expect(budget.admitted[':scholarly_citations']).toBe(false)
  })

  it('budgets PTC dispatch starts and counts distinct targets in batched reads', () => {
    const event = createEventFactory()
    const proposed = (id: string, name: string, arguments_: object) =>
      event('tool/ptc-dispatch-start', {
        rootCallId: 'script',
        parentCallId: 'script',
        subCallId: id,
        name,
        arguments: arguments_,
      })
    const initial = {
      ...emptyLedgerState(),
      researchBudget: activateBudget(resetBudget(undefined, 1), 'one')!,
    }
    const refs = Array.from({ length: 12 }, (_, i) => 'paper-' + i)
    const states = [
      proposed('read', 'zotero_export', { refs }),
      proposed('repeat', 'scholarly_read', { id: refs[0] }),
      proposed('new', 'zotero_get_batch', { refs: ['different'] }),
      proposed('large', 'scholarly_search', { limit: 9 }),
      proposed('small', 'scholarly_citations', { limit: 8 }),
    ]
    const { researchBudget } = states.reduce<ReturnType<typeof emptyLedgerState>>(
      foldLedgerEvent,
      initial,
    )
    expect(researchBudget?.admitted).toEqual({
      ':read': true,
      ':repeat': true,
      ':new': false,
      ':large': false,
      ':small': true,
    })
    expect(usageOf(researchBudget, 'one')).toMatchObject({
      reads: 12,
      searches: 1,
      firstBatchWorks: 12,
    })
    const nextTurn = activateBudget(resetBudget(researchBudget, 2), 'one')!
    const repeated = reserveResearchCall(nextTurn, 'scholarly_read', 'later', {
      id: refs[0],
    })!
    expect(usageOf(repeated, 'one')).toMatchObject({
      reads: 12,
      firstBatchWorks: 1,
    })
    const nextWork = reserveResearchCall(repeated, 'zotero_get', 'new-work', {
      ref: 'paper-12',
    })!
    expect(usageOf(nextWork, 'one')).toMatchObject({
      reads: 13,
      firstBatchWorks: 2,
    })
    expect(reserveResearchCall(researchBudget, 'zotero_export', 'read', { refs })).toBe(
      researchBudget,
    )
    expect(activateBudget(researchBudget, 'two')).toBe(researchBudget)
  })

  it('counts only activated turns, reserves before dispatch and shares the cumulative limit after resume', async () => {
    const lane = await setupHostLane(
      {},
      {
        sessions: 'memory',
        compose: async (ctx) => {
          composeResearchStorage(ctx, [{ id: 'budget-workspace', sessionIds: ['research-budget'] }])
        },
      },
    )
    try {
      const session = await createUnpublishedSession(lane.ctx, {
        id: SessionId('research-budget'),
      })
      const agent = { id: session.header.id, session, ctx: lane.ctx } as unknown as Agent
      let turn = 1
      let nextId = 0
      const start = () => {
        session.append('turn/start', { turn })
        session.append('step/start', { turn, step: 1 })
      }
      const call = (...args: { name: string; arguments: object }[]) =>
        lane.ctx.tools.execute({
          agent,
          signal: AbortSignal.timeout(2000),
          log: { turn, step: 1 },
          calls: args.map((entry) => ({
            type: 'tool-call',
            id: ToolCallId('budget-' + ++nextId),
            name: entry.name,
            arguments: JSON.stringify(entry.arguments),
          })),
        })
      const research = (args: object) => ({ name: 'zotero_research', arguments: args })
      const guide = (activate = false) =>
        research({
          action: 'guide',
          sop: 'zotero-systematic-review',
          protocol: 'q',
          activate,
        })
      const search = (limit: number) => ({
        name: 'zotero_search',
        arguments: { query: 'sample', limit },
      })
      const fold = () => session.snapshotEvents().reduce(foldLedgerEvent, emptyLedgerState())
      start()
      const protocol = await call(
        research({
          action: 'record',
          kind: 'ResearchQuestion',
          artifactId: 'q',
          parents: [],
          inputs: [],
          stage: 'scope',
          status: 'complete',
          gaps: [],
          changes: [
            {
              op: 'upsert',
              rowId: 'protocol',
              row: {
                fields: {
                  workflow: 'zotero-systematic-review',
                  question: 'Which conditions?',
                  scope: 'Local collection',
                  searchLimit: 1,
                },
              },
            },
          ],
        }),
      )
      expect(protocol.results[0]?.result.isError).toBe(false)
      await call(search(8))
      expect(usageOf(fold().researchBudget, 'q')).toMatchObject({ searches: 0, active: false })
      expect((await call(guide(true))).results[0]?.result.isError).toBe(false)
      const capped = await call(search(9), search(8), search(8))
      expect(capped.results.map(({ result }) => result.error?.message ?? '')).toEqual([
        expect.stringContaining('Workflow budget'),
        expect.not.stringContaining('Workflow budget'),
        expect.stringContaining('Workflow budget'),
      ])
      expect(usageOf(fold().researchBudget, 'q')).toMatchObject({ searches: 1, active: true })
      session.append('turn/end', { turn, reason: { kind: 'completed' } })
      expect(usageOf(fold().researchBudget, 'q')).toMatchObject({ searches: 1, active: false })
      turn++
      start()
      expect((await call(guide(true))).results[0]?.result.isError).toBe(false)
      expect((await call(search(8))).results[0]?.result.error?.message).toContain('Workflow budget')
      expect(usageOf(fold().researchBudget, 'q')).toMatchObject({ searches: 1, active: true })
    } finally {
      await lane.teardown()
    }
  })
})
