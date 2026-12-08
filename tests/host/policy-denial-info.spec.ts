/**
 * Policy denials carry the same structured identity as tool failures.
 *
 * A guard denial and a pre-execute budget denial are decisions, not thrown
 * errors, so the harness can only persist what the decision carries. Both
 * paths name their code and owner in `info`; the model-facing reason stays
 * unchanged.
 * @module tests/host/policy-denial-info
 */

import { createUnpublishedSession } from '@deepseek-ai/dsh-agent-loop-testkit'
import { ToolCallId } from '@deepseek-ai/dsh-llm'
import { SessionId } from '@deepseek-ai/dsh-session'
import { describe, expect, it } from 'vitest'
import {
  created,
  setupLaneWithAgents,
  useSubagentGuardLanes,
} from './support/subagent-guard.js'
import { setupHostLane } from '../helpers/lanes/host-lane.js'
import { composeResearchStorage } from '../helpers/research-storage.js'
import { ZOTERO_RESEARCH_BUDGET_EXHAUSTED, ZOTERO_SUBAGENT_WRITE_DENIED } from '../../src/error-codes.js'

useSubagentGuardLanes()

describe('policy denial identity', () => {
  it('records the subagent guard code on a denied write', async () => {
    const setup = await setupLaneWithAgents({ writeEnabled: true })
    const child = setup.spawn('denied-info', { delegationDepth: 1 })
    await created(setup.lane, child.agent)

    const result = await setup.lane.runTool('zotero_create_note', { markdown: 'x' }, child.agent)

    expect(result.isError).toBe(true)
    if (!result.isError) throw new Error('unreachable')
    expect(result.error.info).toMatchObject({
      name: 'zotero-subagent-guard',
      code: ZOTERO_SUBAGENT_WRITE_DENIED,
    })
    expect(setup.lane.mock.requests).toEqual([])
  })

  it('records the research budget code on a denied discovery call', async () => {
    const lane = await setupHostLane(
      {},
      {
        sessions: 'memory',
        compose: async (ctx) => {
          composeResearchStorage(ctx, [{ id: 'policy-workspace', sessionIds: ['policy-budget'] }])
        },
      },
    )
    try {
      const session = await createUnpublishedSession(lane.ctx, {
        id: SessionId('policy-budget'),
      })
      const agent = { id: session.header.id, session, ctx: lane.ctx } as never
      let nextId = 0
      session.append('turn/start', { turn: 1 })
      session.append('step/start', { turn: 1, step: 1 })
      const call = (...args: { name: string; arguments: object }[]) =>
        lane.ctx.tools.execute({
          agent,
          signal: AbortSignal.timeout(2000),
          log: { turn: 1, step: 1 },
          calls: args.map((entry) => ({
            type: 'tool-call',
            id: ToolCallId('policy-' + ++nextId),
            name: entry.name,
            arguments: JSON.stringify(entry.arguments),
          })),
        })
      const research = (args: object) => ({ name: 'zotero_research', arguments: args })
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
      await call(
        research({
          action: 'guide',
          sop: 'zotero-systematic-review',
          protocol: 'q',
          activate: true,
        }),
      )

      const denied = await call({
        name: 'zotero_search',
        arguments: { query: 'sample', limit: 9 },
      })

      expect(denied.results[0]?.result.isError).toBe(true)
      expect(denied.results[0]?.result.error?.info).toMatchObject({
        name: 'zotero-research',
        code: ZOTERO_RESEARCH_BUDGET_EXHAUSTED,
      })
      expect(lane.mock.requests).toEqual([])
    } finally {
      await lane.teardown()
    }
  })
})
