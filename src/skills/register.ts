import type { Context } from '@deepseek-ai/cordis'
import type { SkillRegistration } from '@deepseek-ai/dsh-skill'
import { skillRegistration, type ResearchSop } from './definition.js'
import { workflowSops } from './research-stages.js'
import type { ResolvedConfig } from '../config.js'

/**
 * Register the research SOPs and workflows selected by `config`. A volatile
 * `researchSkills` change re-registers the selection; when registration fails,
 * the previous selection is restored. Without `config`, every SOP and workflow
 * is registered.
 *
 * The registry is optional: an arriving or replaced `skills` service rebinds
 * through the inject fiber.
 */
export function registerResearchSkills(
  ctx: Context,
  sops: readonly ResearchSop[],
  workflows: readonly SkillRegistration[] = [],
  config?: () => Pick<ResolvedConfig, 'researchEnabled' | 'researchSkills'>,
): void {
  ctx.inject(['skills'], (host) => {
    let disposers: (() => void)[] = []
    let registeredDefinitions: readonly SkillRegistration[] = []
    let lastSignature: string | undefined
    let staticRegistered = false

    const registerAll = (definitions: readonly SkillRegistration[]): void => {
      const next: (() => void)[] = []
      try {
        for (const definition of definitions) next.push(host.skills.register(definition))
      } catch (error) {
        for (let index = next.length - 1; index >= 0; index -= 1) next[index]?.()
        throw error
      }
      disposers = next
      registeredDefinitions = definitions
    }

    const clear = (): void => {
      for (const dispose of disposers) dispose()
      disposers = []
      registeredDefinitions = []
    }

    const sync = (): void => {
      const current = config?.()
      if (current?.researchEnabled === false) {
        clear()
        lastSignature = undefined
        staticRegistered = false
        return
      }
      if (current === undefined) {
        if (staticRegistered) return
        registerAll([...sops.map(skillRegistration), ...workflows])
        staticRegistered = true
        return
      }
      const selected = new Set(current.researchSkills ?? [])
      const signature = [...selected].sort().join(',')
      if (signature === lastSignature) return
      const coordinatorSelected = selected.has('research-workflow')
      const selectedWorkflows = workflows.filter((skill) =>
        selected.has(skill.name.replace(/^zotero-/, '')),
      )
      const requiredSops = new Set(
        selectedWorkflows.flatMap((skill) =>
          workflowSops(skill.name)
            .filter((stage) => !stage.optional)
            .map((stage) => stage.sop),
        ),
      )
      const selectedSops = sops.filter(
        (skill) =>
          coordinatorSelected ||
          selected.has(skill.name.replace(/^zotero-/, '')) ||
          requiredSops.has(skill.name.replace(/^zotero-/, '')),
      )
      const selectedSkills = [...selectedSops.map(skillRegistration), ...selectedWorkflows]
      const previousDefinitions = registeredDefinitions
      clear()
      try {
        registerAll(selectedSkills)
      } catch (registrationError) {
        try {
          registerAll(previousDefinitions)
        } catch (restoreError) {
          throw new AggregateError(
            [registrationError, restoreError],
            'Research Skill registration failed and the previous selection could not be restored.',
          )
        }
        throw registrationError
      }
      lastSignature = signature
    }
    host.effect(() => {
      sync()
      const off = ctx.on('loader/volatile-update', sync)
      return () => {
        off()
        clear()
      }
    }, 'zotero: research skills registration')
  })
}
