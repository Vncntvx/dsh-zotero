import { defineTool, type ToolExecution } from '@deepseek-ai/dsh-tools'
import { createUnpublishedSession } from '@deepseek-ai/dsh-agent-loop-testkit'
import { ToolCallId } from '@deepseek-ai/dsh-llm'
import { SessionId } from '@deepseek-ai/dsh-session'
import { describe, expect, it } from 'vitest'
import { ZoteroJobRunner } from '../../src/job-runner.js'
import { parseReceiptLine } from '../../src/result-receipt.js'
import { resultReceiptKey } from '../../src/result-delivery.js'
import { composeRealJobs } from '../helpers/real-jobs.js'
import { resultStorage } from '../helpers/result-storage.js'
import { setupHostLane } from '../helpers/lanes/host-lane.js'

describe('Scholarly background handoff', () => {
  it.each([true, false])(
    'delivers an owned result with attachment storage enabled=%s',
    async (storage) => {
      let deliveryStorage: ReturnType<typeof resultStorage> | undefined
      const lane = await setupHostLane(
        {},
        {
          sessions: 'memory',
          compose: async (ctx) => {
            if (storage) deliveryStorage = resultStorage(ctx)
          },
        },
      )
      try {
        const { registry, agentOf, settled } = await composeRealJobs(lane.ctx)
        const agent = agentOf('test-session')
        Object.assign(agent, {
          session: await createUnpublishedSession(lane.ctx, { id: SessionId('test-session') }),
        })
        const runner = new ZoteroJobRunner(
          () => registry,
          undefined,
          () => lane.ctx.zotero.researchResultDelivery(),
        )
        const exec = {
          name: 'scholarly_read',
          callId: ToolCallId('source-call'),
          rootCallId: ToolCallId('source-call'),
          agent,
          signal: AbortSignal.timeout(1000),
          arguments: { id: '10.1000/a' },
        } as ToolExecution
        const { id } = runner.start({
          label: exec.name,
          exec,
          kind: 'scholarly',
          run: async () => ({ text: 'Reported result' }),
          renderResult: (value) => value.text,
          deliveryFacts: (value) => ({
            researchSources: [{ kind: 'fulltext', ref: '10.1000/a', text: value.text }],
          }),
        })
        expect((await settled(id, 'test-session')).status).toBe('completed')
        expect(registry.read(id, SessionId('test-session')).result).toBe('Reported result')
        lane.ctx.tools.register(
          defineTool({
            name: 'job_output',
            description: 'Collect a completed job',
            parameters: { job_id: { type: 'string', required: true } },
            output: {
              schema: { type: 'string' },
              render: (_args, value) => [{ type: 'text', text: value }],
            },
            execute: async () => 'Reported result',
          }),
        )
        const result = await lane.runTool('job_output', { job_id: id }, agent)
        expect(result.isError).toBe(false)
        const receipts = result.content.flatMap((block) =>
          block.type === 'text' ? [parseReceiptLine(block.text)].filter(Boolean) : [],
        )
        if (storage) {
          expect(receipts).toEqual([
            expect.objectContaining({
              callId: 'source-call',
              jobId: id,
              tool: 'scholarly_read',
              facts: expect.any(Object),
            }),
          ])
          const index = deliveryStorage!.receipts
          const key = await resultReceiptKey('job', 'test-session', id)
          const record = index.get(key) as Record<string, unknown>
          for (const patch of [
            { sessionId: 'other-session' },
            { jobId: 'other-job' },
            { tool: 'zotero_export' },
            { callId: 'different-producer' },
          ]) {
            index.set(key, { ...record, ...patch })
            const mismatched = await lane.runTool('job_output', { job_id: id }, agent)
            expect(mismatched.content).toEqual([{ type: 'text', text: 'Reported result' }])
          }
        } else {
          expect(receipts).toEqual([])
          expect(result.content).toContainEqual({ type: 'text', text: 'Reported result' })
        }
      } finally {
        await lane.teardown()
      }
    },
  )
})
