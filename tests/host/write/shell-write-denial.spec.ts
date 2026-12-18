/** The shell-write static denial as the harness executes it. */

import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { defineTool } from '@deepseek-ai/dsh-tools'
import type { Options } from '../../../src/config.js'
import { ZOTERO_SHELL_WRITE_DENIED } from '../../../src/error-codes.js'
import {
  approvalAsks,
  resetApprovalStub,
  setApprovalOutcome,
  StubApproval,
} from '../../helpers/approval-stub.js'
import { setupHostLane, type HostLane } from '../../helpers/lanes/host-lane.js'

/** Every command the stub body actually ran. */
const ran: string[] = []

/** Every line the stub terminal was handed. */
const typed: string[] = []

/** The three command shapes, built from the lane's own API address. */
const writeOf = (lane: HostLane) =>
  `curl -X POST -d '{"items":[]}' ${lane.mock.baseUrl}/users/0/items`
const readOf = (lane: HostLane) => `curl -s ${lane.mock.baseUrl}/users/0/items?limit=1`
const authorizeOf = (lane: HostLane) =>
  `curl -s -X POST -d '{}' ${lane.mock.baseUrl}/local/authorize`

/** The stub shell: records what it ran. */
function stubBash() {
  return defineTool({
    name: 'bash',
    description: 'stub shell for the denial lane',
    parameters: { command: { type: 'string', required: true } },
    output: {
      schema: { type: 'array', items: { type: 'json' } },
      render: (_args, value) => value as any,
    },
    async execute(args: { command: string }) {
      ran.push(args.command)
      return [{ type: 'text', text: 'ran' }]
    },
  })
}

/** The stub PowerShell: records what it ran. */
function stubPwsh() {
  return defineTool({
    name: 'pwsh',
    description: 'stub PowerShell for the denial lane',
    parameters: { command: { type: 'string', required: true } },
    output: {
      schema: { type: 'array', items: { type: 'json' } },
      render: (_args, value) => value as any,
    },
    async execute(args: { command: string }) {
      ran.push(args.command)
      return [{ type: 'text', text: 'ran' }]
    },
  })
}

/** The stub persistent terminal: records the text it was handed. */
function stubTerminal() {
  return defineTool({
    name: 'terminal_send',
    description: 'stub persistent shell for the denial lane',
    parameters: {
      sessionId: { type: 'string', required: true },
      text: { type: 'string', required: true },
      submit: { type: 'boolean' },
    },
    output: {
      schema: { type: 'array', items: { type: 'json' } },
      render: (_args, value) => value as any,
    },
    async execute(args: { sessionId: string; text: string; submit?: boolean }) {
      typed.push(args.submit === false ? `pending:${args.text}` : args.text)
      return [{ type: 'text', text: 'ok' }]
    },
  })
}

const openLanes: HostLane[] = []

async function bootLane(config: Options): Promise<HostLane> {
  const lane = await setupHostLane(config, {
    compose: async (ctx) => {
      await ctx.plugin(StubApproval)
      ctx.tools.register(stubBash())
      ctx.tools.register(stubPwsh())
      ctx.tools.register(stubTerminal())
    },
  })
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

    const authorize = await runTool(lane, authorizeOf(lane))
    expect(authorize.isError).toBe(true)
    expect(ran).toEqual([])
    expect(approvalAsks).toEqual([])
  })

  it('leaves a read-only command alone', async () => {
    const lane = await bootLane({ writeEnabled: false })
    const result = await runTool(lane, readOf(lane))

    expect(result.isError).toBe(false)
    expect(ran).toEqual([readOf(lane)])
    expect(approvalAsks).toEqual([])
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
  })

  it('keeps the denial attached to the plugin fiber', async () => {
    const lane = await bootLane({ writeEnabled: false })
    const before = await runTool(lane, writeOf(lane))
    expect(before.isError).toBe(true)
    expect(ran).toEqual([])

    await lane.zoteroFiber.dispose()
    const after = await runTool(lane, writeOf(lane))

    // This listener is a scoped static check.
    expect(after.isError).toBe(false)
    expect(ran).toHaveLength(1)
  })

  it('denies direct writes even when plugin write tools are enabled', async () => {
    const lane = await bootLane({ writeEnabled: true })
    const result = await runTool(lane, writeOf(lane))

    expect(result.isError).toBe(true)
    expect(ran).toEqual([])
    expect(approvalAsks).toEqual([])
  })
})
