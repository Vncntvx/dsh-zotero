/**
 * Registration without a resolved config: the static catalog registers once,
 * and a repeated volatile update is a no-op rather than a second registration.
 */
import { Context } from '@deepseek-ai/cordis'
import SkillRegistry from '@deepseek-ai/dsh-skill'
import { afterEach, describe, expect, it } from 'vitest'
import { CORE_SOPS } from '../../../src/skills/core.js'
import { registerResearchSkills } from '../../../src/skills/register.js'

let ctx: Context | undefined
afterEach(async () => {
  await ctx?.fiber.dispose()
  ctx = undefined
})

describe('research skill registration without config', () => {
  it('registers the static selection once and ignores a repeated update', async () => {
    ctx = new Context()
    await ctx.plugin(SkillRegistry, {})
    const sop = CORE_SOPS[0]!
    registerResearchSkills(ctx, [sop], [])
    await Promise.resolve()
    expect((await ctx.skills.list()).map(({ name }) => name)).toEqual([sop.name])
    ctx.emit('loader/volatile-update', [['researchSkills']])
    expect((await ctx.skills.list()).map(({ name }) => name)).toEqual([sop.name])
  })

  it('treats a missing researchSkills list as an empty selection', async () => {
    ctx = new Context()
    await ctx.plugin(SkillRegistry, {})
    registerResearchSkills(ctx, CORE_SOPS.slice(0, 1), [], () => ({
      researchEnabled: true,
      researchSkills: undefined as never,
    }))
    await Promise.resolve()
    expect(await ctx.skills.list()).toEqual([])
  })
})
