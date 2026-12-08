/** Host-owned write approval execution context. */
import type { ToolRunContext } from '@deepseek-ai/dsh-tools';
import type { ZoteroWriteRisk } from './types.js';
/**
 * Carries the origin, execution context, and optional review plan for one write.
 *
 * The gate lives at the `ctx.zotero` seam. Agent-initiated writes use the
 * session approval policy (`ctx.approval.request`, where `never` auto-rejects)
 * and plan review; owner-submitted UI writes use host-derived authority.
 * `plan` is the deterministic markdown shown for agent-initiated review. `exec`
 * carries the signal, tool identity, and the agent only when the call was
 * agent-initiated; owner-submitted writes have no agent.
 *
 * Agent approval requests carry `toolName`/`callId` to link the audit pair to
 * the logged tool call. Plan-review intents leave `callId` unset: that field
 * points to a logged invocation whose arguments hold the reviewed plan, while a
 * write tool's arguments hold the note body or tag list.
 */
export interface ZoteroWriteCall {
    /** Omitted for an agent tool run; `owner-submitted` writes carry host-derived authority. */
    readonly source?: 'agent-approved' | 'owner-submitted';
    /** Execution context; agent approval and audit use its agent, name, and optional call ID. */
    readonly exec: Pick<ToolRunContext, 'agent' | 'signal' | 'name'> & Partial<Pick<ToolRunContext, 'callId'>>;
    /** The markdown shown for agent-initiated plan review. */
    readonly plan: string;
    /**
     * Risk label for agent approval prompts. Only deletions set it: a destructive
     * write needs a distinct opening sentence before the plan details.
     */
    readonly risk?: ZoteroWriteRisk;
}
//# sourceMappingURL=write-call.d.ts.map