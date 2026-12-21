/**
 * Listener order, approval timing, live configuration, and fiber lifetime of
 * the shell-write refusal. The pre-execute refusal keeps the fast path; the
 * final guard must still stop a recognized write after every policy stage.
 */

import type { Context } from '@deepseek-ai/cordis'
import {
  defineTool,
  TOOL_ABORTED_BEFORE_DISPATCH,
  type PreToolDecision,
} from '@deepseek-ai/dsh-tools'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import ZoteroService from '../../../src/index.js'
import type { Options } from '../../../src/config.js'
import { ZOTERO_SHELL_WRITE_DENIED } from '../../../src/error-codes.js'
import { approvalAsks, resetApprovalStub, setApprovalOutcome } from '../../helpers/approval-stub.js'
import { commitLive, type HostLane } from '../../helpers/lanes/host-lane.js'
import { deferred } from '../../helpers/sync.js'
import {
  bootShellWriteLane,
  configuredWriteOf,
  ran,
  readOf,
  shellInterceptCount,
  typed,
  writeOf,
} from './support/shell-write-denial.js'

/** A loopback API address with no listening server; recognized commands never connect. */
const OTHER_BASE = 'http://127.0.0.1:29999/api'

const openLanes: HostLane[] = []

async function bootPolicyLane(
  beforePlugin?: (ctx: Context) => Promise<void> | void,
  config: Options = { writeEnabled: false },
): Promise<HostLane> {
  const lane = await bootShellWriteLane(config, {
    ...(beforePlugin === undefined
      ? {}
      : { beforePlugin: async (ctx: Context) => await beforePlugin(ctx) }),
  })
  openLanes.push(lane)
  return lane
}

function runBash(lane: HostLane, command: string): ReturnType<HostLane['runTool']> {
  return lane.runTool('bash', { command })
}

function commandOf(execution: { arguments: unknown }): string | undefined {
  const value = (execution.arguments as { command?: unknown }).command
  return typeof value === 'string' ? value : undefined
}

beforeEach(() => {
  ran.length = 0
  typed.length = 0
  resetApprovalStub()
})

afterEach(async () => {
  for (const lane of openLanes) await lane.teardown()
  openLanes.length = 0
})

describe('the shell-write denial across host policy stages', () => {
  it('holds when an earlier pre-execute listener ends the waterfall with allow', async () => {
    let wrappers = 0
    const lane = await bootPolicyLane((ctx) => {
      ctx.on('tools/execute', async (_execution, next) => {
        wrappers += 1
        return await next()
      })
      ctx.on('tools/pre-execute', async (): Promise<PreToolDecision> => ({ kind: 'allow' }))
    })
    const result = await runBash(lane, writeOf(lane))

    expect(result.isError).toBe(true)
    if (!result.isError) throw new Error('unreachable')
    expect(result.error.info).toMatchObject({
      name: 'ZoteroError',
      code: ZOTERO_SHELL_WRITE_DENIED,
    })
    expect(wrappers).toBe(0)
    expect(ran).toEqual([])
    expect(approvalAsks).toEqual([])
    expect(shellInterceptCount(lane)).toBe(1)
  })

  it('latches a recognized write when an earlier policy overrides the denial and changes config', async () => {
    let lane!: HostLane
    let outerSaw: PreToolDecision | undefined
    const probe = configuredWriteOf(OTHER_BASE)
    const booted = bootShellWriteLane(
      { writeEnabled: false },
      {
        beforePlugin: async (ctx) => {
          ctx.on('tools/pre-execute', async (execution, next): Promise<PreToolDecision> => {
            const decision = await next()
            if (execution.name !== 'bash' || commandOf(execution) !== probe) return decision
            outerSaw = decision
            await commitLive(lane, { baseUrl: lane.mock.baseUrl })
            return { kind: 'allow' }
          })
        },
      },
    )
    lane = await booted
    openLanes.push(lane)
    await commitLive(lane, { baseUrl: OTHER_BASE })

    const result = await runBash(lane, probe)

    expect(outerSaw).toMatchObject({
      kind: 'deny',
      info: { name: 'ZoteroError', code: ZOTERO_SHELL_WRITE_DENIED },
    })
    expect(result.isError).toBe(true)
    if (!result.isError) throw new Error('unreachable')
    expect(result.error.info).toMatchObject({
      name: 'ZoteroError',
      code: ZOTERO_SHELL_WRITE_DENIED,
    })
    expect(ran).toEqual([])
    expect(approvalAsks).toEqual([])
    expect(shellInterceptCount(lane)).toBe(1)
  })

  it('detects against a newly committed address when the call initially missed', async () => {
    const lane = await bootPolicyLane()
    const probe = configuredWriteOf(OTHER_BASE)
    const entered = deferred<void>()
    const resume = deferred<void>()
    let laterPolicyRan = false
    lane.ctx.on('tools/pre-execute', async (execution, next): Promise<PreToolDecision> => {
      if (execution.name === 'bash' && commandOf(execution) === probe) {
        laterPolicyRan = true
        entered.resolve()
        await resume.promise
      }
      return await next()
    })

    const call = runBash(lane, probe)
    await entered.promise
    try {
      await commitLive(lane, { baseUrl: OTHER_BASE })
    } finally {
      resume.resolve()
    }
    const result = await call

    expect(laterPolicyRan).toBe(true)
    expect(result.isError).toBe(true)
    if (!result.isError) throw new Error('unreachable')
    expect(result.error.info).toMatchObject({
      name: 'ZoteroError',
      code: ZOTERO_SHELL_WRITE_DENIED,
    })
    expect(ran).toEqual([])
    expect(approvalAsks).toEqual([])
    expect(shellInterceptCount(lane)).toBe(1)
  })

  it('still denies after an earlier ask is approved', async () => {
    const lane = await bootPolicyLane((ctx) => {
      ctx.on('tools/pre-execute', async (): Promise<PreToolDecision> => ({
        kind: 'ask',
        reason: 'host confirmation',
      }))
    })
    setApprovalOutcome('allowed-once')

    const result = await runBash(lane, writeOf(lane))

    expect(approvalAsks).toHaveLength(1)
    expect(approvalAsks[0]).toMatchObject({ toolName: 'bash' })
    expect(result.isError).toBe(true)
    if (!result.isError) throw new Error('unreachable')
    expect(result.error.info).toMatchObject({
      name: 'ZoteroError',
      code: ZOTERO_SHELL_WRITE_DENIED,
    })
    expect(ran).toEqual([])
    expect(shellInterceptCount(lane)).toBe(1)
  })

  it('preserves the host rejection when an earlier ask is rejected', async () => {
    const lane = await bootPolicyLane((ctx) => {
      ctx.on('tools/pre-execute', async (): Promise<PreToolDecision> => ({
        kind: 'ask',
        reason: 'host confirmation',
      }))
    })
    setApprovalOutcome('rejected')

    const result = await runBash(lane, writeOf(lane))

    expect(approvalAsks).toHaveLength(1)
    expect(result.isError).toBe(true)
    if (!result.isError) throw new Error('unreachable')
    expect(result.error.info).toMatchObject({
      name: 'ApprovalError',
      code: 'APPROVAL_REJECTED',
    })
    expect(ran).toEqual([])
    expect(shellInterceptCount(lane)).toBe(0)
  })

  it('preserves earlier deny and cancel decisions without scanning or asking', async () => {
    let policy: PreToolDecision = { kind: 'deny', reason: 'host policy refusal' }
    const lane = await bootPolicyLane((ctx) => {
      ctx.on('tools/pre-execute', async (): Promise<PreToolDecision> => policy)
    })

    const denied = await runBash(lane, writeOf(lane))
    expect(denied.isError).toBe(true)
    if (!denied.isError) throw new Error('unreachable')
    expect(denied.error.message).toContain('host policy refusal')
    expect(denied.error.info).toBeUndefined()

    policy = { kind: 'cancel' }
    const cancelled = await runBash(lane, writeOf(lane))
    expect(cancelled.isError).toBe(true)
    if (!cancelled.isError) throw new Error('unreachable')
    expect(cancelled.error.info).toMatchObject({ code: TOOL_ABORTED_BEFORE_DISPATCH })
    expect(ran).toEqual([])
    expect(approvalAsks).toEqual([])
    expect(shellInterceptCount(lane)).toBe(0)
  })

  it('stops a later ask listener once the earlier Zotero listener denies', async () => {
    const lane = await bootPolicyLane()
    let laterPolicyRan = 0
    lane.ctx.on('tools/pre-execute', async (execution, next): Promise<PreToolDecision> => {
      if (execution.name === 'bash') {
        laterPolicyRan += 1
        return { kind: 'ask', reason: 'later confirmation' }
      }
      return await next()
    })

    const result = await runBash(lane, writeOf(lane))

    expect(result.isError).toBe(true)
    if (!result.isError) throw new Error('unreachable')
    expect(result.error.info).toMatchObject({
      name: 'ZoteroError',
      code: ZOTERO_SHELL_WRITE_DENIED,
    })
    expect(laterPolicyRan).toBe(0)
    expect(approvalAsks).toEqual([])
    expect(ran).toEqual([])
    expect(shellInterceptCount(lane)).toBe(1)
  })

  it('leaves a read-only command to the host policy that already allowed it', async () => {
    const lane = await bootPolicyLane((ctx) => {
      ctx.on('tools/pre-execute', async (): Promise<PreToolDecision> => ({ kind: 'allow' }))
    })

    const result = await runBash(lane, readOf(lane))

    expect(result.isError).toBe(false)
    expect(ran).toEqual([readOf(lane)])
    expect(approvalAsks).toEqual([])
    expect(shellInterceptCount(lane)).toBe(0)
  })

  it('leaves an unrelated tool to the host policy and its body', async () => {
    const lane = await bootPolicyLane()
    let bodyRuns = 0
    lane.ctx.tools.register(
      defineTool({
        name: 'probe_unrelated',
        description: 'A non-shell host tool used by the denial spec.',
        parameters: {},
        output: { schema: { type: 'string' }, render: () => [] },
        execute: async () => {
          bodyRuns += 1
          return 'ok'
        },
      }),
    )

    const result = await lane.runTool('probe_unrelated', {})

    expect(result.isError).toBe(false)
    expect(bodyRuns).toBe(1)
    expect(approvalAsks).toEqual([])
    expect(shellInterceptCount(lane)).toBe(0)
  })

  it('unwinds both stages with the plugin fiber and refuses again after remount', async () => {
    const lane = await bootPolicyLane()
    const command = writeOf(lane)
    expect((await runBash(lane, command)).isError).toBe(true)
    expect(ran).toEqual([])
    expect(shellInterceptCount(lane)).toBe(1)

    await lane.zoteroFiber.dispose()
    const unguarded = await runBash(lane, command)
    expect(unguarded.isError).toBe(false)
    expect(ran).toEqual([command])

    const remounted = lane.ctx.plugin(ZoteroService, { baseUrl: lane.mock.baseUrl })
    await remounted
    const denied = await runBash(lane, command)
    expect(denied.isError).toBe(true)
    if (!denied.isError) throw new Error('unreachable')
    expect(denied.error.info).toMatchObject({
      name: 'ZoteroError',
      code: ZOTERO_SHELL_WRITE_DENIED,
    })
    expect(ran).toEqual([command])
    expect(approvalAsks).toEqual([])
    expect(shellInterceptCount(lane)).toBe(1)
  })
})
