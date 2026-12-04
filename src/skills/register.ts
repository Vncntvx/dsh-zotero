import type { Context } from '@deepseek-ai/cordis'
import type { SkillRegistration } from '@deepseek-ai/dsh-skill'
import { skillRegistration, type ResearchSop } from './definition.js'

/** Optional registry: arriving/replaced services rebind with the inject fiber. */
export function registerResearchSkills(
  ctx: Context,
  sops: readonly ResearchSop[],
  workflows: readonly SkillRegistration[] = [],
): void {
  ctx.inject(['skills'], (host) => {
    host.effect(() => {
      const disposers = [...sops.map(skillRegistration), ...workflows].map((definition) =>
        host.skills.register(definition),
      )
      return () => {
        for (const dispose of disposers) dispose()
      }
    }, 'zotero: research skills registration')
  })
}
