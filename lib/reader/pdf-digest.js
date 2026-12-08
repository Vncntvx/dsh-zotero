import { once } from 'node:events';
import { Worker } from 'node:worker_threads';
import { RemoteError } from '@deepseek-ai/dsh-typert-protocol';
import { ZOTERO_FILE_UNREADABLE, ZoteroError } from '../errors.js';
const CHUNK_BYTES = 1024 * 1024;
function tooLargeLimit(error) {
    if (typeof error !== 'object' || error === null || !('details' in error))
        return undefined;
    const details = error.details;
    if (typeof details !== 'object' || details === null || !('limit' in details))
        return undefined;
    const limit = details.limit;
    return Number.isSafeInteger(limit) && typeof limit === 'number' && limit > 0 ? limit : undefined;
}
export async function readerPdfDigest(ctx, request, signal) {
    signal.throwIfAborted();
    const peer = ctx.invocation?.peer;
    const gateway = ctx.get('typertGateway');
    if (peer === undefined || gateway === undefined)
        throw new RemoteError('remote-access/denied', 'PDF bytes are unavailable in this session.', {
            action: 'workspaceFiles/readBytes',
            reason: 'no-allow',
        });
    const { path, absolutePath, version, length, sessionId } = request;
    const changed = () => new ZoteroError('The PDF changed while opening.', ZOTERO_FILE_UNREADABLE);
    const active = new AbortController();
    const lifetime = AbortSignal.any([signal, peer.signal, active.signal]);
    lifetime.throwIfAborted();
    let chunkBytes = CHUNK_BYTES;
    const read = async (offset) => {
        for (;;) {
            lifetime.throwIfAborted();
            const size = offset === length ? 1 : Math.min(length - offset, chunkBytes);
            let value;
            try {
                value = await gateway.invoke({
                    namespace: 'workspaceFiles',
                    method: 'readBytes',
                    args: {
                        workspaceFileScopeId: sessionId,
                        path,
                        options: { range: { offset, length: size } },
                    },
                    peer,
                    signal: lifetime,
                });
            }
            catch (error) {
                if (size === 1 ||
                    !(error instanceof RemoteError) ||
                    error.code !== 'workspace-file/too-large')
                    throw error;
                const limit = tooLargeLimit(error);
                if (limit === undefined || size <= limit)
                    throw error;
                chunkBytes = limit;
                continue;
            }
            lifetime.throwIfAborted();
            const row = value;
            const expected = offset === length ? 0 : size;
            if (row?.absolutePath !== absolutePath ||
                row.version !== version ||
                row.offset !== offset ||
                (row.bytes !== undefined && row.bytes !== length) ||
                !(row.data instanceof Uint8Array) ||
                row.data.length !== expected ||
                typeof row.eof !== 'boolean' ||
                (expected === 0 ? row.eof !== true : row.eof && offset + expected !== length) ||
                (row.bytes !== undefined && row.eof !== offset + expected >= length))
                throw changed();
            return row.data;
        }
    };
    let bytes = await read(0);
    const entry = new URL(import.meta.url.endsWith('.ts') ? './pdf-digest-worker.ts' : './pdf-digest-worker.js', import.meta.url);
    // Acknowledging each window before reusing this buffer bounds both heaps.
    const window = new Uint8Array(new SharedArrayBuffer(bytes.length));
    const worker = new Worker(entry, {
        execArgv: [],
        name: 'zotero-reader-digest',
        workerData: window,
    });
    let digested = false;
    const exited = new Promise((resolve) => {
        worker.once('exit', (code) => {
            if (!digested || code !== 0)
                active.abort(new Error('PDF digest worker exited'));
            resolve();
        });
    });
    worker.on('error', (error) => active.abort(error));
    const send = async (length) => {
        lifetime.throwIfAborted();
        const response = once(worker, 'message', { signal: lifetime });
        worker.postMessage(length);
        const [value] = await response;
        return value;
    };
    try {
        for (let offset = 0;;) {
            offset += bytes.length;
            window.set(bytes);
            if ((await send(bytes.length)) !== null)
                throw new Error('Invalid PDF digest acknowledgement');
            if (offset === length)
                break;
            bytes = await read(offset);
        }
        const result = await send(0);
        if (typeof result !== 'string' || !/^sha256:[0-9a-f]{64}$/.test(result))
            throw new Error('Invalid PDF digest');
        digested = true;
        await exited;
        await read(length);
        lifetime.throwIfAborted();
        return result;
    }
    finally {
        active.abort();
        if (!digested)
            await worker.terminate();
    }
}
//# sourceMappingURL=pdf-digest.js.map