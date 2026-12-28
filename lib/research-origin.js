var __addDisposableResource = (this && this.__addDisposableResource) || function (env, value, async) {
    if (value !== null && value !== void 0) {
        if (typeof value !== "object" && typeof value !== "function") throw new TypeError("Object expected.");
        var dispose, inner;
        if (async) {
            if (!Symbol.asyncDispose) throw new TypeError("Symbol.asyncDispose is not defined.");
            dispose = value[Symbol.asyncDispose];
        }
        if (dispose === void 0) {
            if (!Symbol.dispose) throw new TypeError("Symbol.dispose is not defined.");
            dispose = value[Symbol.dispose];
            if (async) inner = dispose;
        }
        if (typeof dispose !== "function") throw new TypeError("Object not disposable.");
        if (inner) dispose = function() { try { inner.call(this); } catch (e) { return Promise.reject(e); } };
        env.stack.push({ value: value, dispose: dispose, async: async });
    }
    else if (async) {
        env.stack.push({ async: true });
    }
    return value;
};
var __disposeResources = (this && this.__disposeResources) || (function (SuppressedError) {
    return function (env) {
        function fail(e) {
            env.error = env.hasError ? new SuppressedError(e, env.error, "An error was suppressed during disposal.") : e;
            env.hasError = true;
        }
        var r, s = 0;
        function next() {
            while (r = env.stack.pop()) {
                try {
                    if (!r.async && s === 1) return s = 0, env.stack.push(r), Promise.resolve().then(next);
                    if (r.dispose) {
                        var result = r.dispose.call(r.value);
                        if (r.async) return s |= 2, Promise.resolve(result).then(next, function(e) { fail(e); return next(); });
                    }
                    else s |= 1;
                }
                catch (e) {
                    fail(e);
                }
            }
            if (s === 1) return env.hasError ? Promise.reject(env.error) : Promise.resolve();
            if (env.hasError) throw env.error;
        }
        return next();
    };
})(typeof SuppressedError === "function" ? SuppressedError : function (error, suppressed, message) {
    var e = new Error(message);
    return e.name = "SuppressedError", e.error = error, e.suppressed = suppressed, e;
});
import { SessionId, SessionLogOffset } from '@deepseek-ai/dsh-session';
import { invalid } from './errors.js';
import { asRecord } from './json.js';
import { stableJson } from './stable-json.js';
import { isFileAttachmentRef } from './result-delivery.js';
import { announcedReceipt, attachmentIdOf } from './result-receipt.js';
import { requireZoteroService } from './service.js';
import { researchOriginRequestSchema } from './wire-schemas.js';
import { appendedFactOf, createEventLedgerCache, emptyLedgerState, foldLocatedLedgerEvent, settledBlockOf, } from './sources/event-ledger.js';
import { ResearchIndex } from './sources/research-index.js';
import { receiptOf } from './sources/receipt.js';
import { researchCommit, } from './sources/research-model.js';
const PAGE_CHARS = 8000;
const READ_EVENTS = 256;
const MAX_EVENTS = 100_000;
const MAX_ATTACHMENT_BYTES = 32 * 1024 * 1024;
const MAX_LEGACY_SESSIONS = 40;
function sameSource(expected, candidate) {
    return (candidate !== undefined &&
        expected.callId === candidate.callId &&
        expected.ref === candidate.ref &&
        expected.kind === candidate.kind &&
        expected.observedAt === candidate.observedAt &&
        expected.text === candidate.text &&
        expected.attachmentRef === candidate.attachmentRef &&
        expected.start === candidate.start &&
        expected.end === candidate.end &&
        expected.fingerprint === candidate.fingerprint);
}
async function callRecord(ctx, event, argsRaw, sessionId, callId, offset, signal, authorized) {
    const data = asRecord(event.data);
    const message = asRecord(data?.message);
    const content = message?.content ?? data?.content;
    const inline = JSON.stringify({ arguments: parseArguments(argsRaw), result: content }, null, 2);
    const file = Array.isArray(content)
        ? content.map(asRecord).find((block) => block?.type === 'file')?.attachment
        : undefined;
    const receipt = Array.isArray(content)
        ? announcedReceipt(content, attachmentIdOf(file))
        : undefined;
    const prefix = `${inline}\n\n`;
    if (!isFileAttachmentRef(file) ||
        receipt?.sessionId !== sessionId ||
        (receipt.callId !== callId &&
            (typeof receipt.jobId !== 'string' ||
                asRecord(parseArguments(argsRaw))?.job_id !== receipt.jobId))) {
        return {
            text: inline.slice(offset, offset + PAGE_CHARS),
            more: offset + PAGE_CHARS < inline.length,
        };
    }
    const attachments = ctx.get('attachments');
    if (attachments === undefined || file.bytes > MAX_ATTACHMENT_BYTES)
        return undefined;
    let text = prefix.slice(offset, offset + PAGE_CHARS + 1);
    if (text.length <= PAGE_CHARS) {
        const decoder = new TextDecoder();
        let at = prefix.length;
        let bytes = 0;
        for await (const chunk of attachments.readFileStream(file, signal)) {
            signal.throwIfAborted();
            if (!authorized())
                return undefined;
            bytes += chunk.byteLength;
            if (bytes > MAX_ATTACHMENT_BYTES)
                return undefined;
            const decoded = decoder.decode(chunk, { stream: true });
            text += decoded.slice(Math.max(0, offset - at), Math.max(0, offset + PAGE_CHARS + 1 - at));
            at += decoded.length;
            if (text.length > PAGE_CHARS)
                break;
        }
        if (text.length <= PAGE_CHARS)
            text += decoder.decode().slice(Math.max(0, offset - at));
    }
    return { text: text.slice(0, PAGE_CHARS), more: text.length > PAGE_CHARS };
}
function parseArguments(text) {
    try {
        return JSON.parse(text);
    }
    catch {
        return text;
    }
}
async function findCall(observation, origin, commit, source, kind, budget, authorized, signal) {
    const location = { sessionId: observation.header.id, formatVersion: observation.header.version };
    const coordinate = origin?.event;
    const knownSeq = coordinate?.sessionId === location.sessionId &&
        coordinate.formatVersion === location.formatVersion
        ? coordinate.seq
        : undefined;
    const callId = origin?.sessionId === location.sessionId ? origin.callId : source?.callId;
    const ceiling = Math.min(Number(observation.cursor) + 1, knownSeq === undefined ? Infinity : knownSeq + 1);
    const callSeq = coordinate?.callSeq;
    const direct = knownSeq !== undefined &&
        knownSeq < ceiling &&
        callSeq !== undefined &&
        callSeq <= knownSeq &&
        callSeq >= observation.inheritedEventCount &&
        (source === undefined || coordinate?.callId === source.callId);
    const count = direct ? (callSeq === knownSeq ? 1 : 2) : ceiling;
    if (count > budget.remaining)
        return { kind: 'budget' };
    budget.remaining -= count;
    const ledgerCache = createEventLedgerCache();
    let ledger = emptyLedgerState();
    const evidence = new ResearchIndex();
    let match;
    let producer;
    for (let offset = 0; offset < count; offset += direct ? 1 : READ_EVENTS) {
        signal.throwIfAborted();
        if (!authorized())
            return { kind: 'denied' };
        const start = direct ? (offset === 0 ? callSeq : knownSeq) : offset;
        const events = await observation.data.readEvents(SessionLogOffset(start), SessionLogOffset(Math.min(ceiling, start + (direct ? 1 : READ_EVENTS))));
        for (const event of events) {
            const next = foldLocatedLedgerEvent(ledger, event, event.seq < observation.inheritedEventCount ? { ...location, inherited: true } : location, ledgerCache);
            const fact = appendedFactOf(ledger, next);
            ledger = next;
            if (fact === undefined || fact.isError)
                continue;
            const block = settledBlockOf(fact);
            if (source &&
                (block.callId === source.callId || receiptOf(block)?.['callId'] === source.callId))
                evidence.apply(block);
            if (event.seq < observation.inheritedEventCount)
                continue;
            const call = {
                event,
                callId: block.callId,
                tool: block.name,
                argsRaw: fact.argsRaw,
                callSeq: block.callSeq,
            };
            if (source &&
                block.callId === source.callId &&
                block.name === source.originTool &&
                (source.producerEvent?.formatVersion !== location.formatVersion ||
                    source.producerEvent.seq === event.seq))
                producer = producer === undefined ? call : null;
            if (knownSeq !== undefined && (event.seq !== knownSeq || block.callId !== coordinate?.callId))
                continue;
            if (source) {
                const receipt = receiptOf(block);
                if ((receipt?.['callId'] ?? block.callId) !== source.callId ||
                    (receipt?.['tool'] ?? block.name) !== source.originTool)
                    continue;
                const reproduced = evidence.source(source.id);
                const exact = reproduced?.event?.seq === event.seq && sameSource(source, reproduced);
                // A legacy source ID may have been prefixed with another Session during a copy.
                const legacy = coordinate === undefined &&
                    [...evidence.sources.values()].filter((candidate) => candidate.event?.seq === event.seq && sameSource(source, candidate)).length === 1;
                if (!exact && !legacy)
                    continue;
            }
            else {
                if (block.name !== 'zotero_research' || (callId !== undefined && callId !== block.callId))
                    continue;
                const meta = asRecord(block.meta);
                if (meta?.researchOriginSessionId !== undefined &&
                    meta.researchOriginSessionId !== location.sessionId)
                    continue;
                const record = researchCommit.safeParse(meta?.researchCommit);
                if (!record.success ||
                    record.data.artifactId !== commit.artifactId ||
                    record.data.revision !== commit.revision ||
                    stableJson(record.data) !== stableJson(commit))
                    continue;
            }
            if (match !== undefined)
                return { kind: 'ambiguous' };
            match = call;
        }
    }
    if (match === undefined)
        return { kind: 'missing' };
    if (kind === 'producer' && producer === null)
        return { kind: 'ambiguous' };
    const target = kind === 'producer' ? producer : match;
    return target == null ? { kind: 'missing' } : { kind: 'match', target };
}
export async function readResearchOrigin(ctx, input, signal) {
    const parsed = researchOriginRequestSchema.safeParse(input);
    if (!parsed.success)
        invalid('Invalid research origin selection.');
    const request = parsed.data;
    const currentId = SessionId(request.sessionId);
    const access = ctx.get('remoteAccess');
    const allowed = (id) => access?.allows({ kind: 'session', id: SessionId(id) }) === true;
    signal.throwIfAborted();
    if (!allowed(currentId))
        return { kind: 'denied' };
    const session = ctx.get('sessions')?.get(currentId);
    if (session === undefined)
        return { kind: 'missing' };
    const service = requireZoteroService(ctx, signal);
    const { index, snapshot } = await service.researchRevision(session, request.scope, request.artifactId, request.revision, signal);
    if (!allowed(currentId))
        return { kind: 'denied' };
    if (snapshot === undefined || ctx.get('sessions')?.get(currentId) !== session)
        return { kind: 'missing' };
    const source = request.sourceId === undefined ? undefined : index?.source(request.sourceId);
    if (request.sourceId !== undefined &&
        (!source ||
            !snapshot.rows
                .get(request.rowId)
                ?.sources?.some(({ sourceId }) => sourceId === request.sourceId)))
        return { kind: 'missing' };
    const origin = source === undefined
        ? snapshot.origin
        : source.originSessionId === undefined
            ? undefined
            : { sessionId: source.originSessionId, callId: source.callId, event: source.event };
    if (origin !== undefined && !allowed(origin.sessionId))
        return { kind: 'denied' };
    const query = ctx.get('sessionQuery');
    if (query === undefined)
        throw new Error('Session history is unavailable.');
    const currentAllowed = () => allowed(currentId) && ctx.get('sessions')?.get(currentId) === session;
    const legacy = origin === undefined || origin.legacy === true;
    const candidates = new Set();
    if (origin !== undefined)
        candidates.add(origin.sessionId);
    if (legacy) {
        candidates.add(currentId);
        const workspace = request.scope === 'workspace'
            ? ctx
                .get('workspaceRegistry')
                ?.list()
                .find(({ sessionIds }) => sessionIds.includes(currentId))
            : undefined;
        if (workspace !== undefined) {
            for (const id of workspace.sessionIds)
                if (allowed(id))
                    candidates.add(id);
        }
        else if (request.scope === 'profile') {
            for (const { header } of await query.listSessions(signal))
                if (allowed(header.id))
                    candidates.add(header.id);
        }
        else if (session.header.parentSession && allowed(session.header.parentSession)) {
            candidates.add(session.header.parentSession);
        }
    }
    if (candidates.size === 0)
        return { kind: 'unrecorded' };
    if (candidates.size > MAX_LEGACY_SESSIONS)
        return { kind: 'budget' };
    const budget = { remaining: MAX_EVENTS };
    let match;
    for (const id of candidates) {
        signal.throwIfAborted();
        if (!currentAllowed())
            return { kind: 'denied' };
        if (!allowed(id))
            continue;
        try {
            const env_1 = { stack: [], error: void 0, hasError: false };
            try {
                const observation = __addDisposableResource(env_1, await query.observeSession(SessionId(id), {
                    signal,
                    projectionMode: 'none',
                }), false);
                const found = await findCall(observation, origin, snapshot.commit, source, request.kind, budget, () => currentAllowed() && allowed(id), signal);
                if (!currentAllowed() || !allowed(id))
                    return { kind: 'denied' };
                if (found.kind === 'missing')
                    continue;
                if (found.kind !== 'match')
                    return found;
                if (match !== undefined)
                    return { kind: 'ambiguous' };
                match = { id, call: found.target, formatVersion: observation.header.version };
            }
            catch (e_1) {
                env_1.error = e_1;
                env_1.hasError = true;
            }
            finally {
                __disposeResources(env_1);
            }
        }
        catch (error) {
            signal.throwIfAborted();
            if (!currentAllowed() || !allowed(id))
                return { kind: 'denied' };
            if (asRecord(error)?.code !== 'SESSION_QUERY_SESSION_NOT_FOUND')
                throw error;
        }
    }
    if (match === undefined)
        return { kind: origin === undefined ? 'unrecorded' : 'missing' };
    const { id, call: target } = match;
    if (!currentAllowed() || !allowed(id))
        return { kind: 'denied' };
    signal.throwIfAborted();
    if (legacy && source === undefined && request.scope !== 'session') {
        await service.confirmLegacyResearchOrigin(session, request.scope, snapshot.commit, {
            sessionId: id,
            callId: target.callId,
            seq: target.event.seq,
            callSeq: target.callSeq,
            formatVersion: match.formatVersion,
            settledAt: target.event.time,
        }, () => !signal.aborted && currentAllowed() && allowed(id));
        signal.throwIfAborted();
        if (!currentAllowed() || !allowed(id))
            return { kind: 'denied' };
    }
    if (request.kind === 'session')
        return { kind: 'session', sessionId: id };
    try {
        const offset = request.offset ?? 0;
        const page = await callRecord(ctx, target.event, target.argsRaw, id, target.callId, offset, signal, () => currentAllowed() && allowed(id));
        signal.throwIfAborted();
        if (!currentAllowed() || !allowed(id))
            return { kind: 'denied' };
        if (page === undefined)
            return { kind: 'budget' };
        return {
            kind: 'call',
            sessionId: id,
            callId: target.callId,
            tool: target.tool,
            seq: target.event.seq,
            time: target.event.time,
            text: page.text,
            ...(page.more ? { nextOffset: offset + PAGE_CHARS } : {}),
        };
    }
    catch (error) {
        signal.throwIfAborted();
        if (!currentAllowed() || !allowed(id))
            return { kind: 'denied' };
        throw error;
    }
}
//# sourceMappingURL=research-origin.js.map