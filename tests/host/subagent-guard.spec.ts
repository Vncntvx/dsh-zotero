/** Execution-time denial of child write calls, independent of listener order. */
import { ToolsService, defineTool } from '@deepseek-ai/dsh-tools'
import { describe, expect, it, vi } from 'vitest'
import { LIBRARY_WRITE_TOOL_NAMES } from '../../src/constants.js'
import ScholarlyService from '../../src/scholarly/service.js'
import { SUBAGENT_WRITE_DENIAL_REASON } from '../../src/subagent-guard.js'
import {
  created,
  diagnosticEvents,
  expectWriteToolsHidden,
  setupLaneWithAgents,
  useSubagentGuardLanes,
} from './support/subagent-guard.js'

useSubagentGuardLanes()

describe('Zotero subagent write guard', () => {
  it.each(LIBRARY_WRITE_TOOL_NAMES)(
    'refuses an out-of-band child call to %s before dispatch',
    async (name) => {
      const setup = await setupLaneWithAgents({ writeEnabled: true })
      await setup.lane.ctx.plugin(ScholarlyService, {})
      const child = setup.spawn('all-write-paths', { delegationDepth: 1 })
      await created(setup.lane, child.agent)
      const result = await setup.lane.runTool(name, {}, child.agent)
      expect(result.isError).toBe(true)
      if (!result.isError) throw new Error('unreachable')
      expect(result.error.message).toBe(SUBAGENT_WRITE_DENIAL_REASON)
      expect(setup.lane.mock.requests).toEqual([])
    },
  )

  it('denies a write call from a tracked child even when the name is supplied', async () => {
    const setup = await setupLaneWithAgents({ writeEnabled: true })
    const child = setup.spawn('denied', { origin: 'subagent', delegationDepth: 1 })
    await created(setup.lane, child.agent)

    const result = await setup.lane.runTool('zotero_create_note', { markdown: 'x' }, child.agent)

    expect(result.isError).toBe(true)
    if (!result.isError) throw new Error('unreachable')
    // The exact reason, because the guard is the only layer that can refuse a
    // call the model reached by name, and the text is what tells it where the
    // write belongs instead.
    expect(result.error.message).toBe(SUBAGENT_WRITE_DENIAL_REASON)
    // Denied before dispatch: nothing reached the Local API.
    expect(setup.lane.mock.requests).toEqual([])
  })

  it('does not deny a write call from a root agent', async () => {
    const setup = await setupLaneWithAgents({ writeEnabled: true })
    const root = setup.spawn('root-caller')
    await created(setup.lane, root.agent)

    const result = await setup.lane.runTool('zotero_create_note', { markdown: 'x' }, root.agent)

    // This lane scripts no write route, so the call fails inside the tool. What
    // the case asserts is that it got that far: the guard passed the root
    // through, and the request would have gone to the library.
    expect(result.isError).toBe(true)
    if (!result.isError) throw new Error('unreachable')
    expect(result.error.message).not.toContain(SUBAGENT_WRITE_DENIAL_REASON)
    expect(setup.lane.mock.requests.length).toBeGreaterThan(0)
  })

  it('collects a restriction failure at agent creation and keeps restricting the rest', async () => {
    const setup = await setupLaneWithAgents({ writeEnabled: true })
    vi.spyOn(ToolsService.prototype, 'restrict').mockImplementationOnce(() => {
      throw new Error('injected restriction failure')
    })
    const first = setup.spawn('first-failure', { origin: 'subagent', delegationDepth: 1 })
    const second = setup.spawn('second-failure', { origin: 'subagent', delegationDepth: 1 })

    await created(setup.lane, first.agent)
    await created(setup.lane, second.agent)

    expectWriteToolsHidden(setup, second.agent)
    expect(diagnosticEvents(setup)).toContain('subagent.restriction.failed')
  })

  it('masks a write tool registered after the child restriction was installed', async () => {
    const setup = await setupLaneWithAgents()
    const child = setup.spawn('late-tool-child', { origin: 'subagent', delegationDepth: 1 })
    await created(setup.lane, child.agent)

    setup.lane.ctx.tools.register(
      defineTool({
        name: 'zotero_create_note',
        description: 'Late write probe.',
        parameters: { markdown: { type: 'string', required: true } },
        output: { schema: { type: 'string' }, render: () => [] },
        execute: async () => 'ok',
      }),
    )

    expectWriteToolsHidden(setup, child.agent)
    const result = await setup.lane.runTool('zotero_create_note', { markdown: 'x' }, child.agent)
    expect(result.isError).toBe(true)
    if (!result.isError) throw new Error('unreachable')
    expect(result.error.message).toBe(SUBAGENT_WRITE_DENIAL_REASON)
  })
})
