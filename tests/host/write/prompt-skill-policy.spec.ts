import { renderPrompt, type PromptAssembly } from '@deepseek-ai/dsh-system-prompt'
import { defineTool } from '@deepseek-ai/dsh-tools'
import { afterEach, describe, expect, it } from 'vitest'
import { admittedStep } from '../../helpers/tool-set.js'
import { setupHostLane, type HostLane } from '../../helpers/lanes/host-lane.js'
import {
  RESEARCH_SKILL_SENTENCE,
  WRITE_DISABLED_SENTENCE,
  ZOTERO_UNAVAILABLE_SENTENCE,
} from '../../../src/prompt.js'

let lane: HostLane | undefined

afterEach(async () => {
  if (lane !== undefined) await lane.teardown()
  lane = undefined
})

function policyOf(assembly: PromptAssembly): string {
  return assembly.sections.find((entry) => entry.name === 'zotero:policy')?.text ?? ''
}

describe('the Zotero policy skill guidance', () => {
  it('tells an unknown-tools off step the library is unavailable rather than writes are off', async () => {
    lane = await setupHostLane({})
    const agent = {}
    const assembly = await lane.ctx.systemPrompt.assemble({
      toolStep: admittedStep(agent, []),
      scope: agent,
    })
    const text = policyOf(assembly)
    expect(text).toContain(ZOTERO_UNAVAILABLE_SENTENCE)
    expect(text).not.toContain(WRITE_DISABLED_SENTENCE)
    expect(text).not.toContain(RESEARCH_SKILL_SENTENCE)
    expect(renderPrompt(assembly)).toContain(ZOTERO_UNAVAILABLE_SENTENCE)
  })

  it('adds the research sentence only when the step admits the skill tool alongside reads', async () => {
    lane = await setupHostLane({ writeEnabled: true })
    const agent = {}
    const search = lane.tool('zotero_search')
    const create = lane.tool('zotero_create_note')
    if (!search || !create) throw new Error('expected registered Zotero tools')
    const withoutSkill = policyOf(
      await lane.ctx.systemPrompt.assemble({
        toolStep: admittedStep(agent, [search, create]),
        scope: agent,
      }),
    )
    expect(withoutSkill).not.toContain(RESEARCH_SKILL_SENTENCE)

    const skill = defineTool({
      name: 'skill',
      description: 'Skill probe.',
      parameters: {},
      output: { schema: { type: 'string' }, render: () => [] },
      execute: async () => 'ok',
    })
    const withSkill = policyOf(
      await lane.ctx.systemPrompt.assemble({
        toolStep: admittedStep(agent, [search, create, skill]),
        scope: agent,
      }),
    )
    expect(withSkill).toContain(RESEARCH_SKILL_SENTENCE)
  })
})
