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
import { ZOTERO_SHELL_WRITE_DENIED } from './error-codes.js';
import { detectShellWrite, SHELL_TOOL_NAMES } from './shell-write-detector.js';
export function installShellWriteDenial(ctx, config, diagnostics) {
    // The alias cache lives with the registration and dies with the fiber.
    const aliases = new Map();
    // A decision belongs to one execution identity. A miss is reused only while
    // the configured base URL is unchanged; a hit is latched so a configuration
    // change between pre-execute and the guard cannot turn an already-recognized
    // write into permission.
    const checks = new WeakMap();
    const denialOf = (execution) => {
        if (!SHELL_TOOL_NAMES.has(execution.name))
            return undefined;
        const prior = checks.get(execution);
        if (prior?.denial !== undefined)
            return prior.denial;
        const resolved = config();
        if (prior !== undefined && prior.baseUrl === resolved.baseUrl)
            return undefined;
        const attempt = detectShellWrite(resolved, execution, aliases);
        if (attempt === undefined) {
            checks.set(execution, { baseUrl: resolved.baseUrl, denial: undefined });
            return undefined;
        }
        const denial = {
            reason: attempt.reason,
            // The refusal is a decision, never a question: no approval channel is
            // consulted, so it carries its own routable identity instead of relying
            // on the harness's approval codes.
            info: { name: 'ZoteroError', code: ZOTERO_SHELL_WRITE_DENIED },
        };
        checks.set(execution, { baseUrl: resolved.baseUrl, denial });
        diagnostics.sink.warn('shell.intercepted', attempt.reason, { tool: execution.name });
        return denial;
    };
    ctx.on('tools/pre-execute', async (execution, next) => {
        const denial = denialOf(execution);
        if (denial === undefined)
            return next();
        return { kind: 'deny', ...denial };
    });
    const guardDispose = ctx.tools.guard((execution) => denialOf(execution));
    ctx.effect(() => () => guardDispose(), 'zotero: shell write denial guard teardown');
}
//# sourceMappingURL=shell-write-denial.js.map