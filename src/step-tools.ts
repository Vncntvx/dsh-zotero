/**
 * Per-assembly access to the step's declared tool names.
 *
 * Prompt sections follow the same admission the schema provider uses. The
 * harness passes `AssembleContext.toolStep`, the entries one model step
 * declared; the section reads `toolStep.declarations`, so presentation,
 * lookup, and execution share one source. Resolving it once per assembly keeps
 * the core and scholarly sections from each rebuilding the declaration list.
 *
 * `undefined` means the assembly named no resolvable step (no `toolStep`, or a
 * `toolStep` captured for another agent), so callers keep their full text. An
 * empty set means the step declares none of the caller's tools.
 *
 * @module dsh-zotero/step-tools
 */

import type { AssembleContext } from '@deepseek-ai/dsh-system-prompt'
// Type-only: brings the `AssembleContext.toolStep` merge here.
import type {} from '@deepseek-ai/dsh-tools'

/** One assembly's resolved names; the harness passes the same context to every section. */
const namesByAssembly = new WeakMap<AssembleContext, ReadonlySet<string>>()

/**
 * The names the step declares, or undefined when the assembly cannot resolve one.
 * @param context - the assembly context the harness passes to every provider.
 * @returns the declared names, cached for this assembly.
 */
export function stepToolNamesOf(context: AssembleContext): ReadonlySet<string> | undefined {
  const step = context.toolStep
  if (step === undefined || step.agent !== context.scope) return undefined
  const cached = namesByAssembly.get(context)
  if (cached !== undefined) return cached
  const names = new Set(step.declarations.map((definition) => definition.name))
  namesByAssembly.set(context, names)
  return names
}
