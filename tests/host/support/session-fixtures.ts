import type { Context } from '@deepseek-ai/cordis'
import {
  MemorySessionDataService,
  createUnpublishedSession,
} from '@deepseek-ai/dsh-agent-loop-testkit'
import type { SessionId } from '@deepseek-ai/dsh-session'

/**
 * Create a detached Session for a fixture that only needs a stable id and log.
 * The host requires an in-memory data provider for every Session, so mount one
 * on first use.
 */
export async function createTestSession(ctx: Context, id: SessionId) {
  if (ctx.get('sessionData') === undefined) await ctx.plugin(MemorySessionDataService)
  return createUnpublishedSession(ctx, { id })
}
