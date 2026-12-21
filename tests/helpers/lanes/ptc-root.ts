/**
 * A real PTC root for host-lane specs. The pinned `PtcToolRegistry` provides
 * the `run_code` entry, prompt sections, and per-step program bindings; this
 * inert runtime only satisfies the registry's TypeScript runtime contract and
 * never executes a program.
 */

import type { Context } from '@deepseek-ai/cordis'
import {
  PtcRuntime,
  type PtcRunRequest,
  type PtcRunResult,
  type PtcRunSpec,
} from '@deepseek-ai/dsh-ptc-runtime'
import { RUN_CODE_NAME } from '@deepseek-ai/dsh-tools'
import { PtcToolRegistry } from '@deepseek-ai/dsh-tool-registry-ptc'

/** A TypeScript runtime stub: prompt assembly never executes programs. */
class StubPtcRuntime extends PtcRuntime {
  readonly language = 'typescript'
  readonly isolation = 'stub'

  resolve(request: PtcRunRequest): PtcRunSpec {
    return { ...request, cwd: request.cwd ?? '/', timeoutMs: request.timeoutMs ?? null }
  }

  async run(): Promise<PtcRunResult> {
    return {
      output: [],
      error: { kind: 'exception', message: 'the test PTC runtime does not execute programs' },
    }
  }
}

export type PtcRuntimeClass = new (ctx: Context) => PtcRuntime

/**
 * Mount a PTC runtime class and root in the provided context. The caller owns
 * the context lifetime; disposing it unwinds the root selection and prompt
 * sections.
 * @param ctx - the host context whose tool runtime receives the PTC root.
 * @param runtime - runtime service class; omitted mounts the inert stub.
 * @returns the mounted registry for specs that inspect bindings directly.
 */
export async function mountPtcRoot(
  ctx: Context,
  runtime: PtcRuntimeClass = StubPtcRuntime,
): Promise<PtcToolRegistry> {
  await ctx.plugin(runtime)
  const registry = new PtcToolRegistry(ctx, { name: RUN_CODE_NAME })
  registry.mountRoot()
  return registry
}
