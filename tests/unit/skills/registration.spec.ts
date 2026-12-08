/**
 * Registration without a resolved config: the static catalog registers once,
 * and a repeated volatile update is a no-op rather than a second registration.
 * @module tests/unit/skills/registration
 */
import { Context } from '@deepseek-ai/cordis'
import SkillRegistry from '@deepseek-ai/dsh-skill'
import { afterEach, describe, expect, it, vi } from 'vitest'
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
    const register = vi.spyOn(ctx.skills, 'register')
    registerResearchSkills(ctx, CORE_SOPS.slice(0, 1), [])
    await Promise.resolve()
    expect(register).toHaveBeenCalledTimes(1)
    ctx.emit('loader/volatile-update', [['researchSkills']])
    expect(register).toHaveBeenCalledTimes(1)
  })

  it('treats a missing researchSkills list as an empty selection', async () => {
    ctx = new Context()
    await ctx.plugin(SkillRegistry, {})
    const register = vi.spyOn(ctx.skills, 'register')
    registerResearchSkills(ctx, CORE_SOPS.slice(0, 1), [], () => ({
      researchEnabled: true,
      researchSkills: undefined as never,
    }))
    await Promise.resolve()
    expect(register).not.toHaveBeenCalled()
  })
})
