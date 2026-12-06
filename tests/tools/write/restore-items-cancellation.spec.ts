import { WRITE_SERVER_ID as SERVER_ID } from '../../helpers/server/keys.js'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { ToolDefinition } from '@deepseek-ai/dsh-tools'
import { setupHostLane, type HostLane } from '../../helpers/lanes/host-lane.js'

const REF = 'zotero://user/0/item/RESTORE1'
let lane: HostLane

beforeEach(async () => {
  lane = await setupHostLane({ writeEnabled: true })
})

afterEach(async () => {
  await lane.teardown()
})

function definition(name: string): ToolDefinition {
  const tool = lane.tool(name)
  if (tool === undefined) throw new Error(`tool ${name} not registered`)
  return tool
}

it('preserves partial restore progress when cancellation interrupts result delivery', async () => {
  const ref = `${REF}?server=${SERVER_ID}`
  vi.spyOn(lane.ctx.zotero, 'restoreItems').mockResolvedValueOnce({
    kind: 'partial',
    restored: [],
    unverified: [
      {
        kind: 'committed-unverified',
        committed: true,
        retryable: false,
        reason: 'receipt-unknown',
        ref,
        serverId: SERVER_ID,
      },
    ],
    failed: [],
  })
  const deferred: { content: readonly { type: string; text?: string }[] }[] = []
  const tool = definition('zotero_restore_items')
  const outcome = await tool.execute({ refs: [REF] }, {
    name: 'zotero_restore_items',
    callId: 'cancelled-restore',
    arguments: { refs: [REF] },
    agent: { id: 'test-session', session: { header: { id: 'test-session' } } },
    signal: AbortSignal.abort(),
    parent: Symbol('parent'),
    token: Symbol('execution'),
    deferContext(message: { content: readonly { type: string; text?: string }[] }) {
      deferred.push(message)
    },
  } as never)
  expect(outcome).toMatchObject({ kind: 'partial' })
  expect(deferred).toHaveLength(1)
  expect(deferred[0]?.content).toContainEqual({
    type: 'text',
    text: expect.stringContaining(`Unverified restore outcome for ${ref}`),
  })
  expect(deferred[0]?.content).toContainEqual({
    type: 'text',
    text: expect.stringContaining('Do not retry; reconcile the item before further action.'),
  })
})
