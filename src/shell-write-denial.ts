/**
 * Deny statically recognized direct shell writes against Zotero's Local API.
 * A matching call is denied; use a write tool for plan review.
 */

import type { Context } from '@deepseek-ai/cordis'
import type { PreToolDecision } from '@deepseek-ai/dsh-tools'
import type { ResolvedConfig } from './config.js'
import type { DiagnosticsRecorder } from './diagnostics.js'
import { ZOTERO_SHELL_WRITE_DENIED } from './error-codes.js'
import { detectShellWrite, SHELL_TOOL_NAMES } from './shell-write-detector.js'

export function installShellWriteDenial(
  ctx: Context,
  config: () => ResolvedConfig,
  diagnostics: DiagnosticsRecorder,
): void {
  // The alias cache lives with the registration and dies with the fiber.
  const aliases = new Map<string, readonly string[]>()
  ctx.on('tools/pre-execute', async (execution, next): Promise<PreToolDecision> => {
    if (!SHELL_TOOL_NAMES.has(execution.name)) return next()
    const attempt = detectShellWrite(config(), execution, aliases)
    if (attempt === undefined) return next()
    diagnostics.sink.warn('shell.intercepted', attempt.reason, { tool: execution.name })
    // The decision is a refusal, never a question: no approval channel is
    // consulted, so the denial carries its own routable identity instead of
    // relying on the harness's approval codes.
    return {
      kind: 'deny',
      reason: attempt.reason,
      info: { name: 'ZoteroError', code: ZOTERO_SHELL_WRITE_DENIED },
    }
  })
}
