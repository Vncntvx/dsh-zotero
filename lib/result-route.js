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
import { isFileAttachmentRef, receiptSchema } from './result-delivery.js';
import { announcedReceipt, attachmentIdOf } from './result-receipt.js';
import { asRecord, parseNonNegativeSafeInteger } from './json.js';
import { SessionLogOffset } from '@deepseek-ai/dsh-session';
import { isEvidenceCardTool } from './sources/tool-card-result.js';
import { errnoCodeOf, errorMessageOf } from './errors.js';
function jsonResult(value, status = 200) {
    return Response.json(value, { status, headers: { 'cache-control': 'no-store' } });
}
function attachmentFrom(blocks, index) {
    const files = blocks.filter((block) => asRecord(block)?.type === 'file');
    const attachment = asRecord(files[index])?.attachment;
    return announcedReceipt(blocks, attachmentIdOf(attachment)) === undefined ? undefined : attachment;
}
export async function readResult(ctx, delivery, request) {
    const query = new URL(request.url).searchParams;
    const rawId = query.get('sessionId')?.trim();
    // Session events number from 1, so a zero `seq` is malformed rather than
    // merely unfound — reject it here like the deliverables route does, where
    // it would otherwise surface as an unclassified 500.
    const seq = parseNonNegativeSafeInteger(query.get('seq'));
    const index = parseNonNegativeSafeInteger(query.get('index'));
    const jobView = query.get('view') === 'scholarly-job';
    if (!rawId || seq === undefined || seq < 1 || index === undefined)
        return new Response('Invalid result coordinates', { status: 400 });
    const sessionId = rawId;
    const sessionSeq = seq;
    try {
        const { target } = await ctx.sessionQuery.readEvent({ sessionId, seq: sessionSeq, before: 0, after: 0 }, request.signal);
        const data = asRecord(target.data);
        const message = asRecord(data?.message);
        const content = message?.content ?? data?.content;
        const blocks = Array.isArray(content) ? content : [];
        const meta = asRecord(data?.meta);
        const resultEvent = target.type === 'tool/result' || target.type === 'tool/ptc-dispatch';
        const callId = target.type === 'tool/result' ? message?.toolCallId : data?.subCallId;
        const validCard = resultEvent &&
            message?.isError !== true &&
            data?.isError !== true &&
            typeof meta?.cardTool === 'string' &&
            isEvidenceCardTool(meta.cardTool) &&
            (target.type !== 'tool/ptc-dispatch' || data?.name === meta.cardTool);
        let attachment = attachmentFrom(blocks, index);
        if (validCard &&
            index === 0 &&
            attachment === undefined &&
            typeof callId === 'string' &&
            isFileAttachmentRef(meta.cardFile)) {
            const receipt = await delivery.scholarlyCardReceipt(sessionId, callId);
            if (receipt === undefined ||
                (receipt.tool === meta.cardTool &&
                    receipt.file.attachmentId === meta.cardFile.attachmentId &&
                    receipt.file.bytes === meta.cardFile.bytes &&
                    receipt.file.name === meta.cardFile.name))
                attachment = meta.cardFile;
        }
        const background = meta?.kind === 'background' || meta?.kind === 'promoted';
        const inspectJob = jobView || (index === 0 && background && validCard);
        if (inspectJob) {
            const env_1 = { stack: [], error: void 0, hasError: false };
            try {
                if (!resultEvent ||
                    index !== 0 ||
                    message?.isError === true ||
                    data?.isError === true ||
                    typeof callId !== 'string')
                    return jsonResult({ status: 'unknown' }, 404);
                if (typeof meta?.jobId !== 'string' ||
                    typeof meta.resultSessionId !== 'string' ||
                    (meta.kind !== 'background' && meta.kind !== 'promoted'))
                    return jsonResult({ status: 'unknown' });
                let receipt;
                try {
                    receipt = await delivery.scholarlyCardReceipt(meta.resultSessionId, callId);
                }
                catch (error) {
                    ctx.logger?.warn?.(`zotero scholarly card receipt lookup failed: ${errorMessageOf(error)}`);
                }
                const observation = __addDisposableResource(env_1, await ctx.sessionQuery.observeSession(sessionId, {
                    signal: request.signal,
                    projectionMode: 'none',
                }), false);
                const jobId = meta.jobId;
                let settled;
                let recorded = receipt?.jobId === jobId &&
                    isEvidenceCardTool(receipt.tool) &&
                    (!validCard || receipt.tool === meta.cardTool) &&
                    (target.type !== 'tool/ptc-dispatch' || receipt.tool === data?.name)
                    ? receipt
                    : undefined;
                for (let end = Number(observation.cursor) + 1; end > 0;) {
                    const start = Math.max(0, end - 256);
                    request.signal.throwIfAborted();
                    const events = await observation.data.readEvents(SessionLogOffset(start), SessionLogOffset(end));
                    for (let i = events.length - 1; i >= 0; i--) {
                        const event = events[i];
                        if (recorded === undefined &&
                            (event.type === 'tool/result' || event.type === 'tool/ptc-dispatch')) {
                            const content = event.type === 'tool/result' ? event.data.message.content : event.data.content;
                            if (Array.isArray(content)) {
                                for (const block of content) {
                                    const candidate = asRecord(block)?.attachment;
                                    if (asRecord(block)?.type !== 'file' || !isFileAttachmentRef(candidate))
                                        continue;
                                    const announced = announcedReceipt(content, attachmentIdOf(candidate));
                                    if (announced?.jobId === jobId &&
                                        announced.callId === callId &&
                                        announced.sessionId === meta.resultSessionId &&
                                        typeof announced.tool === 'string' &&
                                        isEvidenceCardTool(announced.tool) &&
                                        (!validCard || announced.tool === meta.cardTool) &&
                                        (target.type !== 'tool/ptc-dispatch' || announced.tool === data?.name)) {
                                        const parsed = receiptSchema.safeParse(announced);
                                        if (parsed.success) {
                                            recorded = parsed.data;
                                            break;
                                        }
                                    }
                                }
                            }
                        }
                        if (settled === undefined && event.type === 'job/settled') {
                            const job = event.data;
                            if (job.jobId === jobId &&
                                job.owner === meta.resultSessionId &&
                                job.kind === 'scholarly' &&
                                job.toolCall?.callId === callId)
                                settled = job;
                        }
                        if (settled !== undefined && (recorded !== undefined || settled.status !== 'completed'))
                            break;
                    }
                    if (settled !== undefined && (recorded !== undefined || settled.status !== 'completed'))
                        break;
                    end = start;
                }
                if (settled?.status !== 'completed')
                    recorded = undefined;
                if (jobView)
                    return jsonResult({
                        status: settled?.status ?? 'unknown',
                        detail: settled?.detail,
                        hasResult: recorded !== undefined,
                        card: recorded?.facts?.card,
                    });
                attachment = recorded?.file;
            }
            catch (e_1) {
                env_1.error = e_1;
                env_1.hasError = true;
            }
            finally {
                __disposeResources(env_1);
            }
        }
        // An original background acknowledgement is also a durable owning-call coordinate.
        if (!inspectJob &&
            !attachment &&
            index === 0 &&
            resultEvent &&
            typeof meta?.resultSessionId === 'string' &&
            typeof callId === 'string' &&
            ['background', 'promoted'].includes(String(meta.kind))) {
            const receipt = validCard || target.type === 'tool/ptc-dispatch'
                ? await delivery.scholarlyCardReceipt(meta.resultSessionId, callId)
                : await delivery.receipt(meta.resultSessionId, callId);
            if (receipt &&
                receipt.jobId === meta.jobId &&
                (!validCard || receipt.tool === meta.cardTool) &&
                (target.type !== 'tool/ptc-dispatch' || receipt.tool === data?.name)) {
                // A fork may only open results whose settlement it actually inherited.
                if (sessionId !== meta.resultSessionId && isEvidenceCardTool(receipt.tool)) {
                    const url = new URL(request.url);
                    url.searchParams.set('view', 'scholarly-job');
                    const status = await readResult(ctx, delivery, new Request(url, { signal: request.signal }));
                    const outcome = asRecord(await status.json());
                    if (outcome?.status !== 'completed' || outcome.hasResult !== true)
                        return new Response('Result file not found', { status: 404 });
                }
                attachment = receipt.file;
            }
        }
        if (!isFileAttachmentRef(attachment) ||
            !['tool/result', 'tool/ptc-dispatch', 'user/message'].includes(target.type))
            return new Response('Result file not found', { status: 404 });
        const source = ctx.attachments
            .readFileStream(attachment, request.signal)[Symbol.asyncIterator]();
        const stream = new ReadableStream({
            async pull(controller) {
                try {
                    const chunk = await source.next();
                    if (chunk.done)
                        controller.close();
                    else
                        controller.enqueue(chunk.value);
                }
                catch (error) {
                    controller.error(error);
                }
            },
            async cancel() {
                await source.return?.();
            },
        });
        return new Response(stream, {
            headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' },
        });
    }
    catch (error) {
        request.signal.throwIfAborted();
        // A vanished file is a permanent 404; anything else (a permission error,
        // a storage failure) is the server's problem and must not be reported as
        // "the result no longer exists" — the browser would drop the handle.
        const code = errnoCodeOf(error);
        if (code === 'ENOENT' || code === 'ENOTDIR')
            return new Response('Result file not found', { status: 404 });
        ctx.logger?.warn?.(`zotero result route failed: ${errorMessageOf(error)}`);
        return new Response('Result unavailable', { status: 500 });
    }
}
export function registerResultRoute(ctx, delivery) {
    ctx.inject(['connection', 'sessionQuery', 'attachments'], (host) => {
        host.effect(() => host.connection.fetch.register({
            path: '/api/zotero/result',
            methods: ['GET'],
            requestBody: 'buffered',
            fetch: (request) => readResult(host, delivery, request),
        }), 'zotero: result route');
    });
}
//# sourceMappingURL=result-route.js.map