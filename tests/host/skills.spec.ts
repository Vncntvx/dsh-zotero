import SkillRegistry from '@deepseek-ai/dsh-skill'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { CORE_SOPS } from '../../src/skills/core.js'
import {
  RESEARCH_COORDINATOR_SKILL,
  RESEARCH_WORKFLOWS,
} from '../../src/skills/research-workflows.js'
import { EXTERNAL_AUTHORIZATION_RULE } from '../../src/skills/definition.js'
import { SCHOLARLY_SOPS } from '../../src/skills/scholarly.js'
import ScholarlyService from '../../src/scholarly/service.js'
import { type HostLane, setupHostLane } from '../helpers/lanes/host-lane.js'
import { commitLive } from '../helpers/lanes/host-lane.js'

let lane: HostLane | undefined
const coreResearchSkills = [...RESEARCH_WORKFLOWS, RESEARCH_COORDINATOR_SKILL]
afterEach(async () => {
  await lane?.ctx.fiber.dispose()
  await lane?.teardown()
  lane = undefined
})

describe('core research skills', () => {
  it('keeps the Scholarly catalog when core is removed and removes it with its component', async () => {
    lane = await setupHostLane(
      {},
      {
        compose: async (ctx) => {
          await ctx.plugin(SkillRegistry, {})
        },
      },
    )
    const scholarly = lane.ctx.plugin(ScholarlyService, {})
    await scholarly
    expect(await lane.ctx.skills.list()).toHaveLength(
      CORE_SOPS.length + SCHOLARLY_SOPS.length + coreResearchSkills.length,
    )
    await lane.zoteroFiber.dispose()
    expect(await lane.ctx.skills.list()).toHaveLength(SCHOLARLY_SOPS.length)
    await scholarly.dispose()
    expect(await lane.ctx.skills.list()).toEqual([])
  })
  it('registers only core summaries and loads complete instructions on demand', async () => {
    lane = await setupHostLane(
      {},
      {
        compose: async (ctx) => {
          await ctx.plugin(SkillRegistry, {})
        },
      },
    )
    const catalog = await lane.ctx.skills.list()
    expect(catalog.map(({ name }) => name).sort()).toEqual(
      [...CORE_SOPS, ...coreResearchSkills].map(({ name }) => name).sort(),
    )
    for (const summary of catalog) {
      expect(summary.description.length).toBeLessThan(300)
      expect(summary.invocation).toEqual({ modelInvocable: true, userInvocable: false })
      expect(summary).not.toHaveProperty('content')
      const loaded = await lane.ctx.skills.get(summary.name)
      if (loaded?.metadata?.workflow !== true) {
        expect(loaded?.content).toContain('## Phase 1:')
        expect(loaded?.content).toContain('## Failure modes and termination')
      }
      expect(loaded?.metadata?.component).toBe('core')
    }
    expect(lane.mock.requests).toEqual([])
  })

  it('keeps SOP bodies out of the system prompt', async () => {
    lane = await setupHostLane(
      {},
      {
        compose: async (ctx) => {
          await ctx.plugin(SkillRegistry, {})
        },
      },
    )
    const assembly = await lane.ctx.systemPrompt.assemble()
    for (const section of assembly.sections) {
      expect(section.text).not.toContain('## Execution contract')
      expect(section.text).not.toContain('## Phase 1:')
    }
  })

  it('withdraws every skill with the Zotero service fiber', async () => {
    lane = await setupHostLane(
      {},
      {
        compose: async (ctx) => {
          await ctx.plugin(SkillRegistry, {})
        },
      },
    )
    await lane.zoteroFiber.dispose()
    expect(await lane.ctx.skills.list()).toEqual([])
    expect(await lane.ctx.skills.get('zotero-evidence-synthesis')).toBeUndefined()
  })

  it('updates selected research skills live and includes workflow stage SOPs', async () => {
    lane = await setupHostLane(
      {},
      {
        compose: async (ctx) => {
          await ctx.plugin(SkillRegistry, {})
        },
      },
    )
    await commitLive(lane, { researchSkills: ['systematic-review'] })
    const names = (await lane.ctx.skills.list()).map(({ name }) => name)
    expect(names).toContain('zotero-systematic-review')
    expect(names).toContain('zotero-targeted-search')
    expect(names).toContain('zotero-literature-screening')
    expect(names).toContain('zotero-review-synthesis')
    expect(names).not.toContain('zotero-research-proposal')

    await commitLive(lane, { researchEnabled: false })
    expect(await lane.ctx.skills.list()).toEqual([])
    expect(lane.tool('zotero_research'), 'zotero_research stays available').toBeDefined()
    await commitLive(lane, { researchEnabled: true })
    expect((await lane.ctx.skills.list()).map(({ name }) => name)).toContain(
      'zotero-systematic-review',
    )
  })

  it('selects none when researchSkills is explicitly empty', async () => {
    lane = await setupHostLane(
      {},
      {
        compose: async (ctx) => {
          await ctx.plugin(SkillRegistry, {})
        },
      },
    )
    await commitLive(lane, { researchSkills: [] })
    expect(await lane.ctx.skills.list()).toEqual([])
  })

  it('keeps an optional stage SOP unselected until it is chosen explicitly', async () => {
    lane = await setupHostLane(
      {},
      {
        compose: async (ctx) => {
          await ctx.plugin(SkillRegistry, {})
        },
      },
    )
    await commitLive(lane, { researchSkills: ['research-proposal'] })
    let names = (await lane.ctx.skills.list()).map(({ name }) => name)
    expect(names).toContain('zotero-research-proposal')
    expect(names).toContain('zotero-deep-reading')
    expect(names).toContain('zotero-research-gap-hypothesis')
    expect(names).not.toContain('zotero-contradictory-evidence')

    await commitLive(lane, {
      researchSkills: ['research-proposal', 'contradictory-evidence'],
    })
    names = (await lane.ctx.skills.list()).map(({ name }) => name)
    expect(names).toContain('zotero-contradictory-evidence')
  })

  it('re-registers only when the research selection changes', async () => {
    lane = await setupHostLane(
      {},
      {
        compose: async (ctx) => {
          await ctx.plugin(SkillRegistry, {})
        },
      },
    )
    const register = vi.spyOn(lane.ctx.skills, 'register')
    await commitLive(lane, { researchSkills: ['paper-digest'] })
    const calls = register.mock.calls.length
    expect(calls).toBeGreaterThan(0)
    await commitLive(lane, { researchSkills: ['paper-digest'] })
    expect(register.mock.calls.length).toBe(calls)
  })

  it('rolls back a partial registration and leaves no new skill behind', async () => {
    lane = await setupHostLane(
      {},
      {
        compose: async (ctx) => {
          await ctx.plugin(SkillRegistry, {})
        },
      },
    )
    await commitLive(lane, { researchSkills: [] })
    const register = lane.ctx.skills.register.bind(lane.ctx.skills)
    let calls = 0
    vi.spyOn(lane.ctx.skills, 'register').mockImplementation((definition) => {
      calls += 1
      if (calls === 2) throw new Error('registration failed')
      return register(definition)
    })
    await expect(
      commitLive(lane, { researchSkills: ['paper-digest', 'evidence-synthesis'] }),
    ).rejects.toThrow('one or more listeners of event "loader/volatile-update" failed')
    expect((await lane.ctx.skills.list()).map(({ name }) => name)).not.toContain(
      'zotero-paper-digest',
    )
  })

  it('restores the previous skill selection after an update fails and retries it', async () => {
    lane = await setupHostLane(
      {},
      {
        compose: async (ctx) => {
          await ctx.plugin(SkillRegistry, {})
        },
      },
    )
    await commitLive(lane, { researchSkills: ['paper-digest'] })
    const register = lane.ctx.skills.register.bind(lane.ctx.skills)
    let fail = true
    const spy = vi.spyOn(lane.ctx.skills, 'register').mockImplementation((definition) => {
      if (fail) {
        fail = false
        throw new Error('temporary registration failure')
      }
      return register(definition)
    })
    await expect(commitLive(lane, { researchSkills: ['evidence-synthesis'] })).rejects.toThrow(
      'one or more listeners of event "loader/volatile-update" failed',
    )
    expect((await lane.ctx.skills.list()).map(({ name }) => name)).toContain('zotero-paper-digest')
    expect((await lane.ctx.skills.list()).map(({ name }) => name)).not.toContain(
      'zotero-evidence-synthesis',
    )

    await commitLive(lane, { researchSkills: ['evidence-synthesis'] })
    spy.mockRestore()
    const names = (await lane.ctx.skills.list()).map(({ name }) => name)
    expect(names).toContain('zotero-evidence-synthesis')
    expect(names).not.toContain('zotero-paper-digest')
  })

  it('aggregates a failed registration and a failed restore', async () => {
    lane = await setupHostLane(
      {},
      {
        compose: async (ctx) => {
          await ctx.plugin(SkillRegistry, {})
        },
      },
    )
    await commitLive(lane, { researchSkills: ['paper-digest'] })
    vi.spyOn(lane.ctx.skills, 'register').mockImplementation(() => {
      throw new Error('registration failed')
    })
    await expect(commitLive(lane, { researchSkills: ['evidence-synthesis'] })).rejects.toThrow(
      'one or more listeners of event "loader/volatile-update" failed',
    )
  })

  it('supports a missing registry and registers when it arrives later', async () => {
    lane = await setupHostLane()
    expect(lane.ctx.get('zotero')).toBeDefined()
    expect(lane.ctx.get('skills')).toBeUndefined()
    await lane.ctx.plugin(SkillRegistry, {})
    expect(await lane.ctx.skills.list()).toHaveLength(CORE_SOPS.length + coreResearchSkills.length)
  })

  it('rebinds cleanly when the registry is replaced', async () => {
    lane = await setupHostLane()
    const first = lane.ctx.plugin(SkillRegistry, {})
    await first
    expect(await lane.ctx.skills.list()).toHaveLength(CORE_SOPS.length + coreResearchSkills.length)
    await first.dispose()
    await lane.ctx.plugin(SkillRegistry, {})
    expect(await lane.ctx.skills.list()).toHaveLength(CORE_SOPS.length + coreResearchSkills.length)
  })

  it('exposes only core SOPs and pins conditional external recipes without Scholarly', async () => {
    lane = await setupHostLane(
      {},
      {
        compose: async (ctx) => {
          await ctx.plugin(SkillRegistry, {})
        },
      },
    )
    const names = (await lane.ctx.skills.list()).map(({ name }) => name).sort()
    expect(names).toEqual([...CORE_SOPS, ...coreResearchSkills].map(({ name }) => name).sort())
    for (const { name } of SCHOLARLY_SOPS) expect(await lane.ctx.skills.get(name)).toBeUndefined()
    expect(lane.ctx.tools.get('scholarly_save_to_zotero')).toBeUndefined()
    for (const sop of CORE_SOPS) {
      const loaded = await lane.ctx.skills.get(sop.name)
      expect(loaded?.content).toContain(EXTERNAL_AUTHORIZATION_RULE)
    }
  })
})
