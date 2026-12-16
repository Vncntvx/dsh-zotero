/**
 * Deny statically recognized direct shell writes against Zotero's Local API.
 * A matching call is denied; use a write tool for plan review.
 */
import type { Context } from '@deepseek-ai/cordis';
import type { ResolvedConfig } from './config.js';
import type { DiagnosticsRecorder } from './diagnostics.js';
export declare function installShellWriteDenial(ctx: Context, config: () => ResolvedConfig, diagnostics: DiagnosticsRecorder): void;
//# sourceMappingURL=shell-write-denial.d.ts.map