/**
 * Shared host lane for the shell-write denial specs: the real pipeline,
 * scripted Local API, approval stub, and recording shell tools.
 */

import type { Context } from '@deepseek-ai/cordis'
import { defineTool } from '@deepseek-ai/dsh-tools'
import type { Options } from '../../../../src/config.js'
import { StubApproval } from '../../../helpers/approval-stub.js'
import {
  setupHostLane,
  type HostLane,
  type HostLaneOptions,
} from '../../../helpers/lanes/host-lane.js'

/** Every command the stub shell and PowerShell bodies actually ran. */
export const ran: string[] = []

/** Every line the stub terminal was handed. */
export const typed: string[] = []

/** The three command shapes, built from the lane's own API address. */
export const writeOf = (lane: HostLane): string =>
  `curl -X POST -d '{"items":[]}' ${lane.mock.baseUrl}/users/0/items`
export const readOf = (lane: HostLane): string =>
  `curl -s ${lane.mock.baseUrl}/users/0/items?limit=1`
export const authorizeOf = (lane: HostLane): string =>
  `curl -s -X POST -d '{}' ${lane.mock.baseUrl}/local/authorize`

/** A write shape anchored only on the configured Local API authority. */
export const configuredWriteOf = (baseUrl: string): string =>
  `curl -s -X POST -d '{}' ${baseUrl}/probe`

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

export interface ShellWriteLaneOptions {
  /** Install listeners in the host composition before the Zotero plugin mounts. */
  readonly beforePlugin?: (ctx: Context) => void | Promise<void>
  /** Additional host-lane assembly, such as the PTC root and its runtime. */
  readonly host?: Omit<HostLaneOptions, 'compose'>
}

/** Boot a real host lane over the scripted Local API and recording shell stubs. */
export async function bootShellWriteLane(
  config: Options = {},
  options: ShellWriteLaneOptions = {},
): Promise<HostLane> {
  return await setupHostLane(config, {
    ...options.host,
    compose: async (ctx) => {
      await ctx.plugin(StubApproval)
      ctx.tools.register(stubBash())
      ctx.tools.register(stubPwsh())
      ctx.tools.register(stubTerminal())
      if (options.beforePlugin !== undefined) await options.beforePlugin(ctx)
    },
  })
}

/** Total retained `shell.intercepted` diagnostics across the live service's ring. */
export function shellInterceptCount(lane: HostLane): number {
  const zotero = lane.ctx.get('zotero')
  return (
    zotero?.diagnostics
      .snapshot()
      .entries.filter((entry) => entry.event === 'shell.intercepted')
      .reduce((total, entry) => total + entry.count, 0) ?? 0
  )
}
