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
import type { AssembleContext } from '@deepseek-ai/dsh-system-prompt';
import { type ToolsService } from '@deepseek-ai/dsh-tools';
/**
 * The names the step can call, or undefined when the assembly cannot resolve one.
 * @param context - the assembly context the harness passes to every provider.
 * @param tools - the host tool service that owns the selected root.
 * @returns the visible names, cached for this assembly.
 */
export declare function stepToolNamesOf(context: AssembleContext, tools: ToolsService): ReadonlySet<string> | undefined;
//# sourceMappingURL=step-tools.d.ts.map