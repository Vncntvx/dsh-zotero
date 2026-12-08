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
import { LIBRARY_WRITE_TOOL_NAMES } from './constants.js';
import { errorMessageOf } from './errors.js';
import { ZOTERO_SUBAGENT_WRITE_DENIED } from './error-codes.js';
/** The model-facing denial. One constant, so a wording change edits one place. */
export const SUBAGENT_WRITE_DENIAL_REASON = 'Zotero write tools are reserved for the root agent. A subagent cannot modify the personal library; return the intended change to the calling agent instead.';
const WRITE_NAME_SET = new Set(LIBRARY_WRITE_TOOL_NAMES);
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
export function createSubagentGuard(ctx, diagnostics) {
    let disposed = false;
    // A denial that must hold regardless of listener order: the tool remains
    // callable by name, so the view-layer restriction alone cannot enforce it.
    const guardDispose = ctx.tools.guard((execution) => {
        if (disposed)
            return undefined;
        if (!WRITE_NAME_SET.has(execution.name))
            return undefined;
        const agent = execution.agent;
        return agent !== undefined && isRestricted(agent)
            ? {
                reason: SUBAGENT_WRITE_DENIAL_REASON,
                info: { name: 'zotero-subagent-guard', code: ZOTERO_SUBAGENT_WRITE_DENIED },
            }
            : undefined;
    });
    const registryInjection = ctx.inject(['agents'], (actx) => {
        const active = new Map();
        const release = (agent) => {
            const dispose = active.get(agent);
            if (dispose === undefined)
                return;
            active.delete(agent);
            dispose();
        };
        const install = (agent) => {
            if (disposed || active.has(agent) || !isRestricted(agent))
                return;
            try {
                const dispose = agent.ctx.tools.restrict({ deny: [...LIBRARY_WRITE_TOOL_NAMES] });
                active.set(agent, dispose);
                // A custom registry may omit `agent/disposed`; the agent's own scope
                // unwind still retires the map entry and lifts the restriction.
                agent.ctx.effect(() => () => release(agent), 'zotero: subagent guard retire');
            }
            catch (error) {
                diagnostics.sink.warn('subagent.restriction.failed', errorMessageOf(error), {
                    agent: agent.id,
                });
            }
        };
        for (const agent of actx.agents.list())
            install(agent);
        const offCreated = actx.on('agent/created', ({ agent }) => {
            install(agent);
            return undefined;
        });
        const offDisposed = actx.on('agent/disposed', ({ agent }) => {
            release(agent);
        });
        return () => {
            offCreated();
            offDisposed();
            const restrictions = [...active];
            active.clear();
            for (const [agent, dispose] of restrictions) {
                try {
                    dispose();
                }
                catch (error) {
                    diagnostics.sink.warn('subagent.restriction.failed', errorMessageOf(error), {
                        agent: agent.id,
                    });
                }
            }
        };
    });
    ctx.effect(() => () => {
        if (disposed)
            return;
        disposed = true;
        guardDispose();
        void registryInjection.dispose();
    }, 'zotero: subagent guard teardown');
}
/** Whether durable session lineage marks the agent as a restricted child. */
function isRestricted(agent) {
    const header = agent.session?.header;
    return header?.origin === 'subagent' || (header?.delegationDepth ?? 0) > 0;
}
//# sourceMappingURL=subagent-guard.js.map