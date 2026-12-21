/**
 * Scholarly policy visibility under a real PTC root: the section must route
 * the fixed program bindings, and the core policy must classify the scholarly
 * save entry as a write surface in the same step.
 */

import { afterEach, describe, expect, it } from 'vitest'
import { createVolatile } from '@deepseek-ai/cosmokit'
import {
  LIBRARY_WRITE_TOOL_NAMES,
  SCHOLARLY_SAVE_TOOL_NAME,
  ZOTERO_READ_TOOL_NAMES,
  ZOTERO_TOOL_NAMES,
} from '../../src/constants.js'
import {
  WRITE_DISABLED_SENTENCE,
  WRITE_UNAVAILABLE_SENTENCE,
  ZOTERO_UNAVAILABLE_SENTENCE,
  WRITE_POLICY_SENTENCE,
} from '../../src/prompt.js'
import ScholarlyService from '../../src/scholarly/index.js'
import {
  SCHOLARLY_ROUTE_TAIL,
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
  it('projects live scholarly limits through the composed delivery wrapper without replacing bindings', async () => {
    const { host } = await bootScholarlyPtc()
    const agent = agents!.spawn('scholarly-live-limits')
    agent.restrict({ allow: ['scholarly_search', 'scholarly_citations', 'scholarly_read'] })
    const step = agent.capture()
    const before = sectionTextOf(await agent.assemble(step), 'tools:sdk')
    expect(before).toContain('max_chars: 1–12000')
    host.ctx.scholarly.config.maxContentChars = createVolatile(1500)
    host.ctx.scholarly.config.maxResults = createVolatile(7)
    const after = sectionTextOf(await agent.assemble(step), 'tools:sdk')
    expect(after).toContain('max_chars: 1–1500')
    expect(after.match(/clamped to 1–7/g)).toHaveLength(2)
    expect(after).not.toContain('max_chars: 1–12000')
  })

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
      expect(scholarly).toContain('Use zotero_search for the local corpus and scholarly_search')
      expect(scholarly).toContain(SCHOLARLY_ROUTE_TAIL)
      expect(sectionTextOf(assembly, 'tools:sdk')).toContain('limit is clamped to 1–20')
      expect(sectionTextOf(assembly, 'tools:sdk')).toContain('max_chars: 1–12000')
      expect(zotero).toContain(WRITE_POLICY_SENTENCE)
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
      expect(scholarly).toContain('Use zotero_search for the local corpus and scholarly_search')
      expect(scholarly).toContain(SCHOLARLY_ROUTE_TAIL)
      expect(scholarly).not.toContain(SCHOLARLY_SAVE_TOOL_NAME)
      expect(zotero).toContain('Batch known refs with zotero_get_batch')
      expect(zotero).toContain(WRITE_UNAVAILABLE_SENTENCE)
      expect(zotero).not.toContain(ZOTERO_UNAVAILABLE_SENTENCE)
      expect(zotero).not.toContain(SCHOLARLY_SAVE_TOOL_NAME)
      expect(zotero).not.toContain(WRITE_POLICY_SENTENCE)
      expect(rootScholarly).toBe(scholarly)
      expect(rootZotero).toContain(WRITE_POLICY_SENTENCE)
      expect(sdkToolNamesOf(rootAssembly)).toContain(SCHOLARLY_SAVE_TOOL_NAME)
    } finally {
      await fiber.dispose()
    }
  })
})
