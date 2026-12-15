/**
 * Scholarly policy visibility under a real PTC root: the section must route
 * the fixed program bindings, and the core policy must classify the scholarly
 * save entry as a write surface in the same step.
 */

import { afterEach, describe, expect, it } from 'vitest'
import {
  LIBRARY_WRITE_TOOL_NAMES,
  SCHOLARLY_SAVE_TOOL_NAME,
  ZOTERO_READ_TOOL_NAMES,
  ZOTERO_TOOL_NAMES,
} from '../../src/constants.js'
import {
  WRITE_DISABLED_SENTENCE,
  WRITE_UNAVAILABLE_SENTENCE,
  ZOTERO_READ_ROUTING_SENTENCE,
  ZOTERO_UNAVAILABLE_SENTENCE,
} from '../../src/prompt.js'
import ScholarlyService from '../../src/scholarly/index.js'
import {
  SCHOLARLY_ROUTE_SENTENCE,
  SCHOLARLY_SAVE_SENTENCE,
  SCHOLARLY_TOOL_ROUTING,
  SCHOLARLY_UNANSWERED_SENTENCE,
  SCHOLARLY_UNTRUSTED_SENTENCE,
} from '../../src/scholarly/prompt.js'
import { SCHOLARLY_TOOL_NAMES } from '../../src/scholarly/types.js'
import { setupHostLane, type HostLane } from '../helpers/lanes/host-lane.js'
import {
  openPromptAgents,
  sdkToolNamesOf,
  sectionTextOf,
  type PromptAgents,
} from '../helpers/ptc-prompt.js'

let lane: HostLane | undefined
let agents: PromptAgents | undefined

afterEach(async () => {
  await agents?.dispose()
  await lane?.teardown()
  agents = undefined
  lane = undefined
})

async function bootScholarlyPtc(config: Parameters<typeof setupHostLane>[0] = {}) {
  const host = await setupHostLane(config, { toolsRoot: 'ptc' })
  lane = host
  const fiber = host.ctx.plugin(ScholarlyService, {})
  await fiber
  const scoped = await openPromptAgents(host.ctx)
  agents = scoped
  return { host, scoped, fiber }
}

function scholarlyOf(assembly: Parameters<typeof sdkToolNamesOf>[0]): string {
  return sectionTextOf(assembly, 'scholarly:policy')
}

function zoteroOf(assembly: Parameters<typeof sdkToolNamesOf>[0]): string {
  return sectionTextOf(assembly, 'zotero:policy')
}

describe('scholarly policy under the PTC root', () => {
  it('routes the scholarly bindings and counts the save entry as a write surface', async () => {
    const { fiber } = await bootScholarlyPtc({ writeEnabled: true })
    try {
      const agent = agents!.spawn('root')
      const assembly = await agent.assemble()
      const scholarly = scholarlyOf(assembly)
      const zotero = zoteroOf(assembly)

      expect(assembly.tools.map(({ name }) => name)).toEqual(['run_code'])
      expect(sdkToolNamesOf(assembly)).toEqual(
        [...ZOTERO_TOOL_NAMES, ...SCHOLARLY_TOOL_NAMES].sort(),
      )
      expect(scholarly).toContain(SCHOLARLY_UNANSWERED_SENTENCE)
      expect(scholarly).toContain(SCHOLARLY_UNTRUSTED_SENTENCE)
      expect(scholarly).toContain(SCHOLARLY_TOOL_ROUTING)
      expect(scholarly).toContain(SCHOLARLY_ROUTE_SENTENCE)
      expect(scholarly).toContain('at most 20 papers per search')
      expect(scholarly).toContain('at most 20 citation records')
      expect(scholarly).toContain('at most 12000 characters')
      expect(scholarly).toContain(SCHOLARLY_SAVE_SENTENCE)
      expect(zotero).toContain('Writes (')
      expect(zotero).toContain(SCHOLARLY_SAVE_TOOL_NAME)
      expect(zotero).toContain('Create from closed schema')
      expect(zotero).not.toContain(ZOTERO_UNAVAILABLE_SENTENCE)
      expect(zotero).not.toContain(WRITE_UNAVAILABLE_SENTENCE)
      expect(zotero).not.toContain(WRITE_DISABLED_SENTENCE)
    } finally {
      await fiber.dispose()
    }
  })

  it('keeps scholarly routes while a restricted child loses every write entry', async () => {
    const { fiber } = await bootScholarlyPtc({ writeEnabled: true })
    try {
      const root = agents!.spawn('root')
      const child = agents!.spawn('child')
      child.restrict({ deny: [...LIBRARY_WRITE_TOOL_NAMES] })
      const childAssembly = await child.assemble()
      const rootAssembly = await root.assemble()
      const scholarly = scholarlyOf(childAssembly)
      const zotero = zoteroOf(childAssembly)
      const childNames = sdkToolNamesOf(childAssembly)
      const rootScholarly = scholarlyOf(rootAssembly)
      const rootZotero = zoteroOf(rootAssembly)

      expect(childNames).toEqual(
        [
          ...ZOTERO_READ_TOOL_NAMES,
          ...SCHOLARLY_TOOL_NAMES.filter((name) => name !== SCHOLARLY_SAVE_TOOL_NAME),
        ].sort(),
      )
      for (const name of LIBRARY_WRITE_TOOL_NAMES) expect(childNames).not.toContain(name)
      expect(scholarly).toContain('Scholarly tools:')
      expect(scholarly).toContain('scholarly_search finds papers')
      expect(scholarly).toContain('These tools never touch the local library.')
      expect(scholarly).toContain(SCHOLARLY_ROUTE_SENTENCE)
      expect(scholarly).toContain('at most 20 papers per search')
      expect(scholarly).toContain('at most 20 citation records')
      expect(scholarly).toContain('at most 12000 characters')
      expect(scholarly).not.toContain(SCHOLARLY_SAVE_SENTENCE)
      expect(scholarly).not.toContain(SCHOLARLY_SAVE_TOOL_NAME)
      expect(scholarly).not.toContain(SCHOLARLY_TOOL_ROUTING)
      expect(zotero).toContain(ZOTERO_READ_ROUTING_SENTENCE)
      expect(zotero).toContain(WRITE_UNAVAILABLE_SENTENCE)
      expect(zotero).not.toContain(ZOTERO_UNAVAILABLE_SENTENCE)
      expect(zotero).not.toContain(SCHOLARLY_SAVE_TOOL_NAME)
      expect(zotero).not.toContain('Create from closed schema')
      expect(rootScholarly).toContain(SCHOLARLY_TOOL_ROUTING)
      expect(rootScholarly).toContain(SCHOLARLY_SAVE_SENTENCE)
      expect(rootZotero).toContain(SCHOLARLY_SAVE_TOOL_NAME)
      expect(sdkToolNamesOf(rootAssembly)).toContain(SCHOLARLY_SAVE_TOOL_NAME)
    } finally {
      await fiber.dispose()
    }
  })
})
