/**
 * Per-assembly access to the step's visible tool names.
 *
 * Under a native root `ToolStep.declarations` lists every tool the step can
 * call directly. Under a PTC root the declarations hold only the program entry
 * (`run_code`), while the program bindings rendered into `tools:sdk` come from
 * the selected PTC root for that exact `(agent, step)`. Prompt sections follow
 * the same admission as the schema provider: they merge those step-fixed
 * bindings so policy and SDK describe one surface. Resolving once per assembly
 * keeps the core and scholarly sections from each rebuilding the list.
 *
 * `undefined` means the assembly named no resolvable step (no `toolStep`, or a
 * `toolStep` captured for another agent), so callers keep their full text. An
 * empty set means the step declares none of the caller's tools.
 */

import type { AssembleContext } from '@deepseek-ai/dsh-system-prompt'
import {
  RUN_CODE_NAME,
  type ToolDefinition,
  type ToolStep,
  type ToolsService,
} from '@deepseek-ai/dsh-tools'

/** The PTC root methods that expose one step's fixed program bindings. */
interface StepBindingsRoot {
  declaredBy(toolStep: ToolStep | undefined): boolean
  bindings(scope: ToolStep['agent'], toolStep: ToolStep): readonly ToolDefinition[]
}

/** The private ToolsService selector pinned by DN-62. */
interface BaseRootSelectingTools {
  selectBaseRoot?(this: unknown, scope: ToolStep['agent']): unknown
}

/** One assembly's resolved names; the harness passes the same context to every section. */
const namesByAssembly = new WeakMap<AssembleContext, ReadonlySet<string>>()

/** The explicit failure when the pinned host compatibility shape changes. */
function ptcHostContractError(detail: string): Error {
  return new Error(
    `dsh-zotero: cannot resolve PTC program bindings for run_code (${detail}); the pinned host ToolsService.selectBaseRoot or PTC root contract changed. Recheck the harness pin and DN-62 in docs/development-notes.md.`,
  )
}

/** Whether a selected root exposes the PTC binding methods. */
function isStepBindingsRoot(value: unknown): value is StepBindingsRoot {
  if (typeof value !== 'object' || value === null) return false
  const root = value as Partial<StepBindingsRoot>
  return typeof root.declaredBy === 'function' && typeof root.bindings === 'function'
}

/**
 * Resolve the program binding names fixed for one PTC step.
 * @param step - the step whose declarations include `run_code`.
 * @param tools - the host tool service owning the selected root.
 * @returns the binding names from the selected PTC root.
 */
function ptcBindingNamesOf(step: ToolStep, tools: ToolsService): readonly string[] {
  const selector = (tools as unknown as BaseRootSelectingTools).selectBaseRoot
  if (typeof selector !== 'function') {
    throw ptcHostContractError('ToolsService.selectBaseRoot is missing')
  }
  const root = selector.call(tools, step.agent)
  if (!isStepBindingsRoot(root)) {
    throw ptcHostContractError('the selected root does not expose declaredBy and bindings')
  }
  if (root.declaredBy(step) !== true) {
    throw ptcHostContractError('the selected root does not declare this step')
  }
  return root.bindings(step.agent, step).map((definition) => definition.name)
}

/**
 * The names the step can call, or undefined when the assembly cannot resolve one.
 * @param context - the assembly context the harness passes to every provider.
 * @param tools - the host tool service that owns the selected root.
 * @returns the visible names, cached for this assembly.
 */
export function stepToolNamesOf(
  context: AssembleContext,
  tools: ToolsService,
): ReadonlySet<string> | undefined {
  const step = context.toolStep
  if (step === undefined || step.agent !== context.scope) return undefined
  const cached = namesByAssembly.get(context)
  if (cached !== undefined) return cached
  const names = new Set(step.declarations.map((definition) => definition.name))
  if (names.has(RUN_CODE_NAME)) {
    for (const name of ptcBindingNamesOf(step, tools)) names.add(name)
  }
  namesByAssembly.set(context, names)
  return names
}
