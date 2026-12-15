/**
 * Scoped agents and prompt-assembly reads for the PTC policy specs. Each agent
 * owns a scope minted from a context that injects `tools`, so a spec can apply
 * the same `tools.restrict()` mask the host uses for agent and subagent views,
 * capture the step with real `ToolStep.capture()`, and assemble its prompt.
 */

import type { Context } from '@deepseek-ai/cordis'
import type { Agent } from '@deepseek-ai/dsh-agent'
import { createScope, type Scope } from '@deepseek-ai/dsh-scope'
import { SessionId } from '@deepseek-ai/dsh-session'
import type { PromptAssembly } from '@deepseek-ai/dsh-system-prompt'
import { stepToolNames } from '@deepseek-ai/dsh-tool-testkit'
import type { ToolRestriction } from '@deepseek-ai/dsh-tools'
import { ToolStep } from '@deepseek-ai/dsh-tools/pipeline'

/** One scoped agent with the prompt operations a policy spec needs. */
export interface PromptAgent {
  readonly agent: Agent
  readonly scope: Scope
  /** Apply a host tool restriction to this agent's scope. */
  restrict(filter: ToolRestriction): () => void
  /** Capture this agent's current model step. */
  capture(): ToolStep
  /** Assemble the prompt for this step, or a step supplied by the caller. */
  assemble(step?: ToolStep): Promise<PromptAssembly>
}

/** The scoped agents opened by one spec, disposed as a group. */
export interface PromptAgents {
  /** Mint one agent and its scope under the host context. */
  spawn(id: string): PromptAgent
  /** Dispose every scope and its restrictions in reverse creation order. */
  dispose(): Promise<void>
}

/**
 * Open scoped agents for one context. The base context injects `tools`, as the
 * loop's context does, so `agent.ctx.tools.restrict()` resolves inside a scope.
 * @param ctx - the host context carrying `tools` and `systemPrompt`.
 * @returns the agent factory and its scope cleanup.
 */
export async function openPromptAgents(ctx: Context): Promise<PromptAgents> {
  let base: Context | undefined
  await ctx.plugin({
    name: 'testPromptScopeBase',
    inject: ['tools'],
    apply(injected: Context) {
      base = injected
    },
  })
  if (base === undefined) throw new Error('the prompt scope base never activated')
  const baseContext = base
  const scopes: Scope[] = []
  return {
    spawn(id) {
      const sessionId = SessionId(id)
      const agent = {
        id: sessionId,
        session: {
          header: { version: 4, id: sessionId, createdAt: 0, isSeeded: false },
        },
      } as Agent
      const scope = createScope(baseContext, agent)
      Object.defineProperty(agent, 'ctx', { value: scope.ctx, enumerable: true })
      scopes.push(scope)
      const capture = (): ToolStep => ToolStep.capture(ctx.tools, agent)
      return {
        agent,
        scope,
        restrict: (filter) => scope.ctx.tools.restrict(filter),
        capture,
        assemble: (step = capture()) => ctx.systemPrompt.assemble({ toolStep: step, scope: agent }),
      }
    },
    async dispose() {
      for (const scope of scopes.splice(0).reverse()) await scope.dispose()
    },
  }
}

/**
 * Read one named section from an assembly.
 * @param assembly - the assembled prompt.
 * @param name - the section name.
 * @returns the section text, or '' when the assembly has no such section.
 */
export function sectionTextOf(assembly: PromptAssembly, name: string): string {
  return assembly.sections.find((entry) => entry.name === name)?.text ?? ''
}

/**
 * Read the tool names visible to a PTC step's program SDK.
 * @param assembly - the assembled prompt.
 * @returns the SDK binding names, sorted.
 */
export function sdkToolNamesOf(assembly: PromptAssembly): readonly string[] {
  return stepToolNames(assembly)
}
