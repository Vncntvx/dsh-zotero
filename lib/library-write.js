import { ToolCallId } from '@deepseek-ai/dsh-llm';
import { RemoteError } from '@deepseek-ai/dsh-typert-protocol';
import { SessionId } from '@deepseek-ai/dsh-session';
import { randomUUID } from 'node:crypto';
import { requireZoteroService } from './service.js';
import { classifyDenial } from './library-write-denial.js';
import { ZoteroError, ZOTERO_CAPABILITY_UNAVAILABLE, ZOTERO_WRITE_APPROVAL_UNAVAILABLE, WRITE_APPROVAL_UNAVAILABLE_MESSAGE, ZOTERO_UNEXPECTED, } from './errors.js';
import { asRecord, asString } from './json.js';
export async function requireZoteroWriteSession(ctx, session, action, signal) {
    signal.throwIfAborted();
    const service = requireZoteroService(ctx, signal);
    if (service.config.writeEnabled !== true)
        throw new ZoteroError('Zotero writes are disabled.', ZOTERO_CAPABILITY_UNAVAILABLE);
    const sessionId = SessionId(session);
    const requireAccess = () => {
        if (!ctx.get('remoteAccess')?.allows({ kind: 'session', id: sessionId })) {
            throw new RemoteError('remote-access/denied', 'Zotero writes are not authorized for this session.', { action, reason: 'no-allow' });
        }
    };
    requireAccess();
    const sessions = ctx.get('sessionController');
    const resolved = await sessions?.resolveAgent(sessionId);
    signal.throwIfAborted();
    requireAccess();
    if (resolved === undefined || 'error' in resolved) {
        throw new ZoteroError(WRITE_APPROVAL_UNAVAILABLE_MESSAGE, ZOTERO_WRITE_APPROVAL_UNAVAILABLE);
    }
    if (resolved.agent.status === 'idle') {
        throw new ZoteroError('Zotero write approval requires an active conversation turn. You can make this change in Zotero.', ZOTERO_WRITE_APPROVAL_UNAVAILABLE);
    }
    return { service, agent: resolved.agent };
}
export async function executeZoteroSessionWrite(ctx, session, action, name, args, signal) {
    const { agent } = await requireZoteroWriteSession(ctx, session, action, signal);
    const tools = ctx.get('tools');
    if (tools?.get(name, agent) === undefined) {
        throw new ZoteroError('The requested Zotero write tool is unavailable in this session.', ZOTERO_CAPABILITY_UNAVAILABLE);
    }
    // No retry: even an interrupted or unverified result may already have committed.
    const batch = await tools.execute({
        agent,
        signal,
        calls: [
            {
                type: 'tool-call',
                id: ToolCallId(`zotero-session-${randomUUID()}`),
                name,
                arguments: JSON.stringify(args),
            },
        ],
    });
    const callResult = batch.results[0];
    if (callResult === undefined) {
        throw new ZoteroError('The requested Zotero write tool produced no execution result.', ZOTERO_UNEXPECTED);
    }
    const result = callResult.result;
    const kind = asString(asRecord(result.meta)?.kind);
    const code = result.isError ? result.error.info?.code : undefined;
    const declined = result.isError && classifyDenial(result) === 'declined';
    return {
        kind: declined
            ? 'declined'
            : result.isError
                ? 'failed'
                : kind === 'declined' ||
                    kind === 'restored' ||
                    kind === 'partial' ||
                    kind === 'failed' ||
                    kind === 'committed-unverified'
                    ? kind
                    : 'applied',
        message: result.content.flatMap((part) => (part.type === 'text' ? [part.text] : [])).join('\n'),
        ...(typeof code === 'string' ? { code } : {}),
    };
}
//# sourceMappingURL=library-write.js.map