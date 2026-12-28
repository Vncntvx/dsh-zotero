/**
 * Deny statically recognized direct shell writes against Zotero's Local API.
 *
 * When reached first, the `tools/pre-execute` listener refuses a match before
 * generic approval asks the user and never requests approval itself. A
 * monotonic `ctx.tools.guard()` repeats the same decision after every
 * pre-execute listener and approval, so an earlier policy that ends the
 * waterfall or rewrites the result cannot let a recognized write reach its
 * body. A miss is reused while the configured address is unchanged; a hit is
 * latched for that call and emits at most one diagnostic.
 */
import type { Context } from '@deepseek-ai/cordis';
import type { ResolvedConfig } from './config.js';
import type { DiagnosticsRecorder } from './diagnostics.js';
export declare function installShellWriteDenial(ctx: Context, config: () => ResolvedConfig, diagnostics: DiagnosticsRecorder): void;
//# sourceMappingURL=shell-write-denial.d.ts.map