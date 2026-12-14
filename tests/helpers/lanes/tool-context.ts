/** Minimal host tool runtime shared by independent verification lanes. */
import { Context } from '@deepseek-ai/cordis'
import { MemorySessionDataService } from '@deepseek-ai/dsh-agent-loop-testkit'
import SessionProjectionRegistry from '@deepseek-ai/dsh-session-projection'
import SystemPrompt from '@deepseek-ai/dsh-system-prompt'
import ToolRuntime from '@deepseek-ai/dsh-tools'
import { NativeToolRegistry } from '@deepseek-ai/dsh-tools/pipeline'

/**
 * Mount the host install chain every tool service depends on:
 * `sessionData → sessionProjections → systemPrompt`. The registry requires a
 * session-data provider before it registers prompts or tools.
 */
export async function mountSystemPrompt(ctx: Context): Promise<void> {
  await ctx.plugin(MemorySessionDataService)
  await ctx.plugin(SessionProjectionRegistry)
  await ctx.plugin(SystemPrompt, {})
}

/** The caller owns and must dispose the returned root context. */
export async function bootToolContext(): Promise<Context> {
  const ctx = new Context()
  try {
    await mountSystemPrompt(ctx)
    await ctx.plugin(ToolRuntime, {})
    ctx.tools.setRoot(new NativeToolRegistry())
    return ctx
  } catch (error) {
    await ctx.fiber.dispose()
    throw error
  }
}
