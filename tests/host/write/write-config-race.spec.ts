/** An approved write cannot reuse a provider after its transport changes. */

import { expect, it, vi } from 'vitest'
import { ToolCallId } from '@deepseek-ai/dsh-llm'
import { ZOTERO_WRITE_CONFLICT } from '../../../src/errors.js'
import type { ZoteroWriteCall } from '../../../src/write-call.js'
import { commitLive, setupHostLane } from '../../helpers/lanes/host-lane.js'
import { zoteroError } from '../../helpers/provider-harness.js'
import { ApprovingQuestions, StubApproval } from '../../helpers/approval-stub.js'

it.each(['baseUrl', 'provider', 'writeEnabled'] as const)(
  'rejects an approved write when %s changes while approval is pending',
  async (field) => {
    const lane = await setupHostLane(
      { writeEnabled: true },
      {
        compose: async (ctx) => {
          await ctx.plugin(StubApproval)
          await ctx.plugin(ApprovingQuestions)
        },
      },
    )
    try {
      let releaseApproval!: (outcome: 'allowed-once') => void
      const pendingApproval = new Promise<'allowed-once'>((resolve) => {
        releaseApproval = resolve
      })
      const requestApproval = vi
        .spyOn(lane.ctx.get('approval')!, 'request')
        .mockReturnValue(pendingApproval)
      const call: ZoteroWriteCall = {
        exec: {
          signal: new AbortController().signal,
          name: 'zotero_create_note',
          callId: ToolCallId('write-endpoint-race'),
          agent: {} as never,
        },
        plan: '- reviewed plan',
      }

      const write = lane.ctx.zotero.createNote({ markdown: 'x' }, call)
      await vi.waitFor(() => expect(requestApproval).toHaveBeenCalledOnce())
      const changedValue =
        field === 'baseUrl' ? lane.mock.baseUrl : field === 'provider' ? 'missing' : false
      await commitLive(lane, { [field]: changedValue })
      releaseApproval('allowed-once')

      await zoteroError(write, ZOTERO_WRITE_CONFLICT)
      expect(lane.mock.requests).toHaveLength(0)
    } finally {
      await lane.teardown()
    }
  },
)
