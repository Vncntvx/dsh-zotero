/**
 * Per-agent write policy for Zotero's global write tools.
 *
 * A child agent must not modify the personal library. The policy is expressed
 * on two public harness surfaces:
 *
 * - `agent.ctx.tools.restrict({ deny })` removes the write tools from that
 *   agent's view, so schema presentation, lookup, and execution agree. `deny`
 *   accepts names before anything registers them, and the layer intersects at
 *   read time, so a write tool registered after this call is still masked.
 * - a plugin-level `ctx.tools.guard()` denies a write call from a tracked
 *   child even when a caller supplies the tool name out of band. Guards are
 *   monotonic: no later listener can turn the denial back into permission.
 *
 * Child identity comes from durable session lineage (`SessionHeader.origin`
 * or a positive `delegationDepth`), not `AgentRegistry.roots()`. Runtime
 * ownership is independent of session lineage, and a resumed fork can still
 * be a runtime root while remaining a child by lineage. The restriction is
 * installed once per child; a configuration flip does not rebuild it.
 *
 * The registry arrives through `ctx.inject(['agents'])`: the Zotero service
 * stays active in compositions without an AgentRegistry, where no child can
 * exist and the injection never fires. When the registry mounts late, the
 * injection lists the agents that already exist and subscribes to later
 * creations; its dispose unsubscribes and lifts every restriction it installed.
 *
 * @module dsh-zotero/subagent-guard
 */
import type { Context } from '@deepseek-ai/cordis';
import type { DiagnosticsRecorder } from './diagnostics.js';
/** The model-facing denial. One constant, so a wording change edits one place. */
export declare const SUBAGENT_WRITE_DENIAL_REASON = "Zotero write tools are reserved for the root agent. A subagent cannot modify the personal library; return the intended change to the calling agent instead.";
/**
 * Track live child agents and keep Zotero's write surface out of their view.
 *
 * Installation and teardown belong to the service fiber: the injection runs
 * only while an AgentRegistry is present, and both the restriction and the
 * registry subscription are released when that injection disposes.
 *
 * @param ctx - the Zotero service context.
 * @param diagnostics - the service's diagnostics recorder.
 */
export declare function createSubagentGuard(ctx: Context, diagnostics: DiagnosticsRecorder): void;
//# sourceMappingURL=subagent-guard.d.ts.map