import { afterEach, describe, expect, it } from 'vitest'
import { CORE_SOPS } from '../../src/skills/core.js'
import { SCHOLARLY_SOPS } from '../../src/skills/scholarly.js'
import { skillRegistration } from '../../src/skills/definition.js'
import {
  RESEARCH_COORDINATOR_SKILL,
  RESEARCH_WORKFLOWS,
} from '../../src/skills/research-workflows.js'
import { ZOTERO_TOOL_NAMES } from '../../src/constants.js'
import { PARSED_SEARCH_TOOL } from '../../src/constants.js'
import { readRoutingTextOf, WRITE_POLICY_SENTENCE } from '../../src/prompt.js'
import { scholarlyRoutingTextOf } from '../../src/scholarly/prompt.js'
import { SCHOLARLY_TOOL_NAMES } from '../../src/scholarly/types.js'
import ScholarlyService from '../../src/scholarly/index.js'
import { setupHostLane, type HostLane } from '../helpers/lanes/host-lane.js'
import { bootToolContext } from '../helpers/lanes/tool-context.js'
import { schemasOf } from '../helpers/tool-schemas.js'

let lane: HostLane | undefined

afterEach(async () => {
  await lane?.teardown()
  lane = undefined
})

describe('tool surface and prompt budgets', () => {
  it('bounds each on-demand body independently of the number of installed skills', () => {
    const sops = [...CORE_SOPS, ...SCHOLARLY_SOPS].map(skillRegistration)
    for (const { name, content } of [...sops, ...RESEARCH_WORKFLOWS, RESEARCH_COORDINATOR_SKILL]) {
      expect(Buffer.byteLength(content), name).toBeLessThanOrEqual(6500)
    }
  })

  it('keeps local and combined tool definitions within their UTF-8 budgets', async () => {
    lane = await setupHostLane({ writeEnabled: true })
    const coreSchemas = schemasOf(lane.ctx.tools)
    expect(coreSchemas.map((schema) => schema.name).sort()).toEqual([...ZOTERO_TOOL_NAMES].sort())
    const researchSchema = coreSchemas.find(({ name }) => name === 'zotero_research')
    expect(Buffer.byteLength(JSON.stringify(researchSchema), 'utf8')).toBeLessThanOrEqual(5000)
    const coreBytes = Buffer.byteLength(
      JSON.stringify(coreSchemas.filter(({ name }) => name !== 'zotero_research')),
      'utf8',
    )
    const breakdown = coreSchemas
      .map((schema) => `${schema.name}:${Buffer.byteLength(JSON.stringify(schema), 'utf8')}`)
      .sort((left, right) => Number(right.split(':')[1]) - Number(left.split(':')[1]))
      .slice(0, 8)
      .join(', ')
    expect(
      coreBytes,
      `core tool definitions: ${coreBytes} bytes (${breakdown})`,
    ).toBeLessThanOrEqual(34 * 1024)

    const scholarly = await bootToolContext()
    const fiber = scholarly.plugin(ScholarlyService, {})
    await fiber
    const scholarlySchemas = schemasOf(scholarly.tools)
    const combinedBytes = coreBytes + Buffer.byteLength(JSON.stringify(scholarlySchemas), 'utf8')
    await scholarly.fiber.dispose()
    expect(
      combinedBytes,
      `core + scholarly tool definitions: ${combinedBytes} bytes`,
    ).toBeLessThanOrEqual(40 * 1024)
  })

  it('keeps reusable write policy and routing text within their budgets', () => {
    const writeBytes = Buffer.byteLength(WRITE_POLICY_SENTENCE, 'utf8')
    const names = new Set([...ZOTERO_TOOL_NAMES, ...SCHOLARLY_TOOL_NAMES, PARSED_SEARCH_TOOL])
    const routeBytes = Buffer.byteLength(
      [...readRoutingTextOf(names), ...scholarlyRoutingTextOf(names)].join('\n'),
    )
    expect(writeBytes, `write policy: ${writeBytes} bytes`).toBeLessThanOrEqual(1400)
    expect(routeBytes, `read + scholarly routes: ${routeBytes} bytes`).toBeLessThanOrEqual(1200)
  })
})
