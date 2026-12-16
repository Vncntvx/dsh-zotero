/**
 * The tool surface of the Zotero policy section.
 *
 * A model step sees the tools its agent preset admits. The policy must
 * describe only the calls that step can make: a step that admits no Zotero
 * tool is told that the library is unavailable, and is told neither how to
 * call one nor how to read a result it cannot obtain.
 */
import { expect, it } from 'vitest'
import { admittedStep } from '../../helpers/tool-set.js'
import { setupHostLane, type HostLane } from '../../helpers/lanes/host-lane.js'
import {
  READ_EVIDENCE_SENTENCE,
  RESEARCH_SKILL_SENTENCE,
  ZOTERO_UNAVAILABLE_SENTENCE,
} from '../../../src/prompt.js'

/** The step's admission over the lane's registered definitions. */
function admitted(host: HostLane, agent: object, names: readonly string[]) {
  const definitions = names.map((name) => {
    const definition = host.tool(name)
    if (definition === undefined) throw new Error(`tool ${name} not registered`)
    return definition
  })
  return admittedStep(agent, definitions)
}

/** The assembled Zotero policy section. */
async function policyFor(host: HostLane, agent: object, step: ReturnType<typeof admittedStep>) {
  const assembly = await host.ctx.systemPrompt.assemble({ toolStep: step, scope: agent })
  return assembly.sections.find((entry) => entry.name === 'zotero:policy')?.text ?? ''
}

it('tells a step with no Zotero tool that the library is unavailable instead of calling one', async () => {
  const host = await setupHostLane({ writeEnabled: true })
  try {
    const agent = {}
    const zotero = await policyFor(host, agent, admittedStep(agent, []))
    expect(zotero).toContain(ZOTERO_UNAVAILABLE_SENTENCE)
    expect(zotero).not.toContain(RESEARCH_SKILL_SENTENCE)
    expect(zotero).not.toContain(READ_EVIDENCE_SENTENCE)
  } finally {
    await host.teardown()
  }
})

it('tells a step that admits Zotero tools how to reach the library', async () => {
  const host = await setupHostLane({ writeEnabled: true })
  try {
    const agent = {}
    const zotero = await policyFor(host, agent, admitted(host, agent, ['zotero_search']))
    expect(zotero).toContain(RESEARCH_SKILL_SENTENCE)
    expect(zotero).toContain(READ_EVIDENCE_SENTENCE)
    expect(zotero).not.toContain(ZOTERO_UNAVAILABLE_SENTENCE)
  } finally {
    await host.teardown()
  }
})
