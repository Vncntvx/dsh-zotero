/**
 * One model-step declaration built over real definitions.
 *
 * Specs about tool-aware prompt sections need the contract the executor gives
 * them: `ToolStep` resolves declarations only for the agent the step was
 * captured for and reports nothing for any other scope. `ToolStep.capture`
 * hands the spec the real object, so trimming and the scope-missing fallback
 * both exercise the production path.
 * @module tests/helpers/tool-step
 */

import type { Agent } from '@deepseek-ai/dsh-agent'
import type { ToolDefinition } from '@deepseek-ai/dsh-tools'
import { ToolStep } from '@deepseek-ai/dsh-tools/pipeline'

/**
 * Capture a step over the given definitions.
 * @param agent - the agent scope the step was captured for.
 * @param definitions - the definitions the step declares.
 * @returns the captured step, honouring the same scope rule as the registry.
 */
export function admittedStep(agent: object, definitions: readonly ToolDefinition[]): ToolStep {
  return ToolStep.capture({ getAll: () => [...definitions] }, agent as Agent)
}
