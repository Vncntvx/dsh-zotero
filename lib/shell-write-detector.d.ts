/**
 * Deny statically recognized direct shell writes against Zotero's Local API.
 * The scanner preserves quoted payloads and escaped separators, resolves literal
 * assignments, and joins raw socket pipelines. Addresses are canonicalized before
 * comparing ports, including short, numeric and mapped loopback spellings.
 *
 * This is a static detector. Script files, computed endpoints, environment values
 * absent from the command, and arbitrary binaries require the harness's execution
 * boundary; no shell text scanner can prove their network effects. run_code stays
 * outside this tool-name contract. Every terminal_send text is inspected because
 * a later Enter can execute text that was buffered without submit.
 */
import type { ToolExecution } from '@deepseek-ai/dsh-tools';
import { type ResolvedConfig } from './config.js';
/**
 * The tools whose command text this detector can read. `terminal_send` types
 * into a persistent shell, so its `text` is command text when the call submits
 * it; `run_code` is deliberately absent — its program can assemble any request
 * at runtime, exactly like `python -c`, and the module docs own that limit.
 */
export declare const SHELL_TOOL_NAMES: ReadonlySet<string>;
/**
 * Decide whether one tool call is a shell write against Zotero's own API.
 *
 * Total and synchronous by contract: it runs in the `tools/pre-execute`
 * listener and the final execution guard before every tool body, so anything
 * but a plain value return would fail calls it was never meant to touch.
 * Non-shell tools, missing or non-string commands, and every read-only shape
 * answer `undefined`.
 * @param config - the live config fields the rule reads.
 * @param execution - the call about to run; only its name and arguments are read.
 * @param aliases - the owner's alias cache; a caller without one recomputes.
 * @returns the denial reason, or `undefined` to leave the call alone.
 */
export declare function detectShellWrite(config: Pick<ResolvedConfig, 'baseUrl'>, execution: Pick<ToolExecution, 'name' | 'arguments'>, aliases?: Map<string, readonly string[]>): {
    readonly reason: string;
} | undefined;
//# sourceMappingURL=shell-write-detector.d.ts.map