/** The shell-write static denial as the harness executes it. */

import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { Options } from '../../../src/config.js'
import { ZOTERO_SHELL_WRITE_DENIED } from '../../../src/error-codes.js'
import { approvalAsks, resetApprovalStub, setApprovalOutcome } from '../../helpers/approval-stub.js'
import type { HostLane } from '../../helpers/lanes/host-lane.js'
import {
  authorizeOf,
  bootShellWriteLane,
  ran,
  readOf,
  shellInterceptCount,
  typed,
  writeOf,
} from './support/shell-write-denial.js'

const openLanes: HostLane[] = []

async function bootLane(config: Options): Promise<HostLane> {
  const lane = await bootShellWriteLane(config)
  openLanes.push(lane)
  return lane
}

function runTool(lane: HostLane, command: string): ReturnType<HostLane['runTool']> {
  return lane.runTool('bash', { command })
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

describe('a statically recognized shell write against the Zotero API', () => {
  it('denies direct writes before the body and without asking for approval', async () => {
    const lane = await bootLane({ writeEnabled: false })
    setApprovalOutcome('allowed-once')
    const result = await runTool(lane, writeOf(lane))

    expect(result.isError).toBe(true)
    if (!result.isError) throw new Error('unreachable')
    expect(result.error.message).toContain('matches a direct-write shape')
    expect(result.error.message).toContain('direct shell writes are denied')
    expect(result.error.message).toContain('zotero_create_note')
    // The refusal is a decision, not a question: it carries its own routable
    // identity rather than borrowing the harness's approval codes.
    expect(result.error.info).toMatchObject({
      name: 'ZoteroError',
      code: ZOTERO_SHELL_WRITE_DENIED,
    })
    expect(ran).toEqual([])
    expect(approvalAsks).toEqual([])
    expect(shellInterceptCount(lane)).toBe(1)

    const authorize = await runTool(lane, authorizeOf(lane))
    expect(authorize.isError).toBe(true)
    expect(ran).toEqual([])
    expect(approvalAsks).toEqual([])
    expect(shellInterceptCount(lane)).toBe(2)
  })

  it('leaves a read-only command alone', async () => {
    const lane = await bootLane({ writeEnabled: false })
    const result = await runTool(lane, readOf(lane))

    expect(result.isError).toBe(false)
    expect(ran).toEqual([readOf(lane)])
    expect(approvalAsks).toEqual([])
    expect(shellInterceptCount(lane)).toBe(0)
  })

  it('denies submitted and buffered terminal text before dispatch', async () => {
    const lane = await bootLane({ writeEnabled: false })
    const text = writeOf(lane)

    const submitted = await lane.runTool('terminal_send', { sessionId: 't1', text })
    const held = await lane.runTool('terminal_send', { sessionId: 't1', text, submit: false })

    expect(submitted.isError).toBe(true)
    expect(held.isError).toBe(true)
    expect(typed).toEqual([])
    expect(approvalAsks).toEqual([])
    expect(shellInterceptCount(lane)).toBe(2)
  })

  it('denies a pwsh write before the PowerShell body and without approval', async () => {
    const lane = await bootLane({ writeEnabled: false })
    const result = await lane.runTool('pwsh', { command: writeOf(lane) })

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

  it('keeps the denial attached to the plugin fiber', async () => {
    const lane = await bootLane({ writeEnabled: false })
    const before = await runTool(lane, writeOf(lane))
    expect(before.isError).toBe(true)
    expect(ran).toEqual([])
    expect(shellInterceptCount(lane)).toBe(1)

    await lane.zoteroFiber.dispose()
    const after = await runTool(lane, writeOf(lane))

    // Both refusal stages are scoped to the plugin fiber.
    expect(after.isError).toBe(false)
    expect(ran).toHaveLength(1)
  })

  it('denies direct writes even when plugin write tools are enabled', async () => {
    const lane = await bootLane({ writeEnabled: true })
    const result = await runTool(lane, writeOf(lane))

    expect(result.isError).toBe(true)
    expect(ran).toEqual([])
    expect(approvalAsks).toEqual([])
    expect(shellInterceptCount(lane)).toBe(1)
  })
})
