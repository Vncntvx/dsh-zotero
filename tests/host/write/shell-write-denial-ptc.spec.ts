/**
 * A program's nested binding call traverses the same shared invocation
 * pipeline as a model-direct call. A recognized shell write must be refused
 * before that nested body runs, with the Zotero structured identity.
 */

import type { Context } from '@deepseek-ai/cordis'
import { provideWorkingDirectoryFixture } from '@deepseek-ai/dsh-agent-loop-testkit'
import {
  PtcRuntime,
  type PtcRunRequest,
  type PtcRunResult,
  type PtcRunSpec,
} from '@deepseek-ai/dsh-ptc-runtime'
import type { ToolExecutionResult } from '@deepseek-ai/dsh-tools'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { ZOTERO_SHELL_WRITE_DENIED } from '../../../src/error-codes.js'
import { approvalAsks, resetApprovalStub } from '../../helpers/approval-stub.js'
import { openPromptAgents, type PromptAgents } from '../../helpers/ptc-prompt.js'
import {
  bootShellWriteLane,
  ran,
  shellInterceptCount,
  typed,
  writeOf,
} from './support/shell-write-denial.js'

/** The scripted runtime's only job is to invoke its bash binding once. */
class BindingProbeRuntime extends PtcRuntime {
  readonly language = 'typescript'
  readonly isolation = 'binding-probe'
  command = ''
  nestedError: unknown

  constructor(ctx: Context) {
    super(ctx)
    activeRuntime = this
  }

  resolve(request: PtcRunRequest): PtcRunSpec {
    return { ...request, cwd: request.cwd ?? '/', timeoutMs: request.timeoutMs ?? null }
  }

  async run(spec: PtcRunSpec): Promise<PtcRunResult> {
    const bash = spec.bindings[0]?.functions.bash
    if (bash === undefined) throw new Error('the PTC program has no bash binding')
    try {
      await bash({ command: this.command })
    } catch (error) {
      this.nestedError = error
    }
    return { output: [] }
  }
}

let activeRuntime: BindingProbeRuntime | undefined
let lane: Awaited<ReturnType<typeof bootShellWriteLane>> | undefined
let agents: PromptAgents | undefined

beforeEach(() => {
  ran.length = 0
  typed.length = 0
  activeRuntime = undefined
  resetApprovalStub()
})

afterEach(async () => {
  await agents?.dispose()
  await lane?.teardown()
  agents = undefined
  lane = undefined
})

describe('the shell-write denial for a nested PTC binding call', () => {
  it('refuses a recognized write before the nested shell body with Zotero identity', async () => {
    lane = await bootShellWriteLane(
      { writeEnabled: false },
      {
        host: { toolsRoot: 'ptc', ptcRuntime: BindingProbeRuntime },
        beforePlugin: (ctx) => {
          provideWorkingDirectoryFixture(ctx)
        },
      },
    )
    expect(activeRuntime).toBeDefined()
    const runtime = activeRuntime!
    runtime.command = writeOf(lane)
    agents = await openPromptAgents(lane.ctx)
    const scoped = agents.spawn('nested-shell-write')
    Object.assign(scoped.agent.session, {
      id: scoped.agent.id,
      append: () => {},
    })
    const nestedResults: ToolExecutionResult[] = []
    lane.ctx.on('tools/result', (execution, result) => {
      if (execution.name === 'bash') nestedResults.push(result)
    })

    const outer = await lane.runTool(
      'run_code',
      { code: 'await tools.bash({ command: probe })', description: 'Attempt a probe.' },
      scoped.agent,
    )

    expect(outer.isError).toBe(false)
    expect(runtime.nestedError).toBeInstanceOf(Error)
    expect((runtime.nestedError as Error).message).toContain('direct shell writes are denied')
    expect(nestedResults).toHaveLength(1)
    expect(nestedResults[0]).toMatchObject({
      isError: true,
      error: { info: { name: 'ZoteroError', code: ZOTERO_SHELL_WRITE_DENIED } },
    })
    expect(ran).toEqual([])
    expect(typed).toEqual([])
    expect(approvalAsks).toEqual([])
    expect(shellInterceptCount(lane)).toBe(1)
  })
})
