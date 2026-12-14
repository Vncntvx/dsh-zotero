/** The research tool's call driver and canonical submission for the host lane. */
import type { Agent } from '@deepseek-ai/dsh-agent'
import { createUnpublishedSession } from '@deepseek-ai/dsh-agent-loop-testkit'
import { ToolCallId } from '@deepseek-ai/dsh-llm'
import { SessionId } from '@deepseek-ai/dsh-session'
import type { HostLane } from '../../helpers/lanes/host-lane.js'

/** Issue `zotero_research` through the lane's real tool pipeline. */
export function researchToolDriver(lane: HostLane) {
  let counter = 0
  async function agentFor(id: string) {
    const session = await createUnpublishedSession(lane.ctx, { id: SessionId(id) })
    return { id: session.header.id, session, ctx: lane.ctx } as unknown as Agent
  }
  async function call(agent: Agent | undefined, args: object, log = false) {
    const result = await lane.ctx.tools.execute({
      agent,
      signal: AbortSignal.timeout(1000),
      calls: [
        {
          type: 'tool-call',
          id: ToolCallId(`research-${++counter}`),
          name: 'zotero_research',
          arguments: JSON.stringify(args),
        },
      ],
      ...(log ? { log: { turn: 1, step: 1 } } : {}),
    })
    return result.results[0]!.result
  }
  return { agentFor, call }
}

/** The scoped research protocol an owner records first in these specs. */
export const researchSubmission = {
  action: 'record',
  artifactId: 'q',
  kind: 'ResearchQuestion',
  parents: [],
  inputs: [],
  stage: 'scope',
  status: 'complete',
  gaps: [],
  changes: ['protocol', 'eligibility'].map((rowId) => ({
    op: 'upsert',
    rowId,
    row: {
      text: rowId,
      fields:
        rowId === 'protocol'
          ? {
              question: 'question',
              scope: 'eligibility',
              workflow: 'zotero-systematic-review',
            }
          : {},
    },
  })),
}
