import { ArtifactReads } from './artifact-reads.js';
import { expandRequestTarget } from './artifact-target.js';
import { findInCauseChain } from '../cause-chain.js';
import { randomUUID } from 'node:crypto';
import { constants } from 'node:fs';
import { assertCanonicalDirectory } from '../fs-guards.js';
import { lstat, mkdir, open, readdir, realpath, rm } from 'node:fs/promises';
import { withFileLock, writeFileAtomic } from '@deepseek-ai/dsh-atomic-write';
import { join } from 'node:path';
import { SessionId } from '@deepseek-ai/dsh-session';
import { RemoteError } from '@deepseek-ai/dsh-typert-protocol';
import { JobId, JobError, } from '@deepseek-ai/dsh-jobs';
import { z } from 'zod';
import { LRUCache } from 'lru-cache';
import { dshHomePath } from '@deepseek-ai/dsh-home-paths';
import { resolveSafeDirectory } from './safe-directory.js';
import { ZOTERO_PARSE_JOB_LABEL, ZOTERO_PARSE_PHASE_LABELS, ZOTERO_REBUILD_INDEX_JOB_LABEL, } from '../constants.js';
import { errorMessageOf, ZoteroError, ZOTERO_ENRICHMENT_JOBS_UNAVAILABLE, ZOTERO_ENRICHMENT_CREDENTIAL_UNRESOLVED, ZOTERO_ENRICHMENT_OPERATION_CONFLICT, ZOTERO_ENRICHMENT_OUTPUT_INVALID, ZOTERO_ENRICHMENT_TASK_FAILED, ZOTERO_INVALID_ARGUMENT, ZOTERO_JOBS_LIMIT_REACHED, ZOTERO_NOT_FOUND, ZOTERO_PROVIDER_UNAVAILABLE, ZOTERO_SERVER_MISMATCH, } from '../errors.js';
import { raceWithSignal } from '../race-signal.js';
import { zoteroDocumentArtifactRequestSchema, zoteroDocumentParseReceiptRequestSchema, zoteroParseReceiptStateSchema, zoteroStartDocumentParseRequestSchema, } from '../wire-schemas.js';
import { resolveEnrichmentConfig } from './config.js';
import { PARSE_TOTAL_TIMEOUT_MS } from './limits.js';
import { MineruHttpError, sanitizedErrorDetail } from './transport.js';
import { isMineruApiHost } from './hosts.js';
import { parseDigest, parseTargetOf, resolveParseTarget, safeParseText, } from './parse-target.js';
export const PARSE_JOB_KIND = 'zotero-enrichment';
/**
 * One completion-notice waiter's lifetime, and the cadence at which its
 * successor is armed. These are slices, not job bounds: a queued reparse waits
 * for its lane predecessor, downloads its source, and parses, so the job can
 * outlive any single wait. A successor is armed while the current waiter is
 * still live, so at least one waiter is registered for the job's whole actual
 * lifetime.
 */
export const PARSE_NOTICE_WAIT_MS = PARSE_TOTAL_TIMEOUT_MS;
const PARSE_NOTICE_REARM_MS = PARSE_TOTAL_TIMEOUT_MS / 2;
export const PARSE_CANCELLED_MESSAGE = 'Document parsing was cancelled.';
export const PARSE_FAILED_MESSAGE = 'Document parsing failed. Retry the operation to resume its generation.';
/**
 * The failed receipt's line: the request's own reason, not only its code.
 *
 * A bare "parsing failed" makes a security rejection, a MinerU task error, and
 * a filesystem failure indistinguishable in the dialog and in the persisted
 * record. The detail is bounded to 256 characters with addresses and bearer
 * tokens reduced, so a signed upload URL or a credential cannot cross the
 * durable receipt boundary. An empty message still falls back to the fixed
 * line, and cancellation keeps its own fixed line.
 */
function failureMessageOf(error) {
    return sanitizedErrorDetail(errorMessageOf(error)) ?? PARSE_FAILED_MESSAGE;
}
const digest = z.string().regex(/^[a-f0-9]{64}$/);
const recordSchema = z
    .object({
    version: z.literal(2),
    owner: digest,
    operationId: z.uuid(),
    binding: digest,
    sourceId: digest,
    targetLabel: z.string().min(1).max(256),
    mode: z.enum(['free', 'pro']),
    action: z.enum(['parse', 'reparse']),
    generation: z.uuid(),
    jobId: z.string().min(1).max(256),
    state: zoteroParseReceiptStateSchema,
})
    .strict();
/** Receipts use a stable state root; artifact outputDir changes cannot move them. */
export class DiskParseJobPersistence {
    root;
    constructor(root = async (_config, create) => await resolveSafeDirectory({
        configured: '',
        defaultRoot: dshHomePath('zotero-receipts'),
        create,
        readOnly: !create,
        allowMissing: !create,
        privateOwner: true,
        errorCode: ZOTERO_ENRICHMENT_OUTPUT_INVALID,
        label: 'enrichment receipt directory',
    })) {
        this.root = root;
    }
    async directory(config, create) {
        const root = await realpath(await this.root(config, create));
        const dir = join(root, 'parse-jobs');
        if (create)
            await mkdir(dir, { mode: 0o700 }).catch((error) => {
                if (error.code !== 'EEXIST')
                    throw error;
            });
        await assertCanonicalDirectory(dir, () => {
            throw new Error('Unsafe parsing receipt directory');
        });
        return dir;
    }
    async read(config, key) {
        try {
            return await this.readAt(await this.directory(config, false), key);
        }
        catch (error) {
            if (error.code === 'ENOENT')
                return undefined;
            throw error;
        }
    }
    /** One receipt read against an already validated directory, so a scan validates once. */
    async readAt(dir, key) {
        try {
            const path = join(dir, `${key}.json`);
            const file = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW);
            try {
                const info = await file.stat();
                if (!info.isFile() || info.size > 65536)
                    throw new Error('Invalid parsing receipt file');
                const buffer = Buffer.alloc(65537);
                let size = 0;
                while (size < buffer.length) {
                    const read = await file.read(buffer, size, buffer.length - size, size);
                    if (read.bytesRead === 0)
                        break;
                    size += read.bytesRead;
                }
                if (size > 65536)
                    throw new Error('Oversized parsing receipt');
                return JSON.parse(buffer.subarray(0, size).toString('utf8'));
            }
            finally {
                await file.close();
            }
        }
        catch (error) {
            if (error.code === 'ENOENT')
                return undefined;
            throw error;
        }
    }
    async write(config, key, value) {
        const dir = await this.directory(config, true);
        const path = join(dir, `${key}.json`);
        // The upstream atomic replacement carries the receipt's 0600 bits through
        // the rename; the directory identity is re-checked before the commit so a
        // moved output dir can never receive the receipt.
        if ((await this.directory(config, false)) !== dir)
            throw new Error('Parsing receipt directory changed');
        await writeFileAtomic(path, JSON.stringify(value), { mode: 0o600, dirMode: 0o700 });
    }
    generationDirectory(dir, generation) {
        return join(dir, 'by-generation', z.uuid().parse(generation));
    }
    async markGeneration(dir, generation, key) {
        const generationDir = this.generationDirectory(dir, generation);
        await mkdir(generationDir, { recursive: true, mode: 0o700 });
        await writeFileAtomic(join(generationDir, `${key}.json`), '', {
            mode: 0o600,
            dirMode: 0o700,
        });
    }
    async underLock(config, dir, operation) {
        if ((await this.directory(config, false)) !== dir)
            throw new Error('Parsing receipt directory changed');
        return await withFileLock(join(dir, 'receipts'), operation, { waitMs: 60_000 });
    }
    async get(config, owner, operationId) {
        const value = await this.read(config, parseDigest(JSON.stringify([owner, operationId])));
        if (value === undefined)
            return undefined;
        const record = recordSchema.parse(value);
        if (record.owner !== owner || record.operationId !== operationId)
            throw new Error('Parsing receipt identity mismatch');
        return record;
    }
    async put(config, record) {
        const value = recordSchema.parse(record);
        const dir = await this.directory(config, true);
        const key = parseDigest(JSON.stringify([value.owner, value.operationId]));
        await this.underLock(config, dir, async () => {
            const previous = await this.readAt(dir, key);
            const oldGeneration = previous === undefined ? undefined : recordSchema.parse(previous).generation;
            if (oldGeneration !== value.generation)
                await this.markGeneration(dir, value.generation, `job-${key}`);
            await this.write(config, key, value);
            if (oldGeneration !== undefined && oldGeneration !== value.generation)
                await rm(join(this.generationDirectory(dir, oldGeneration), `job-${key}.json`), {
                    force: true,
                });
        });
    }
    async generation(config, source) {
        const value = await this.read(config, `source-${source}`);
        return value === undefined
            ? undefined
            : z.object({ generation: z.uuid() }).strict().parse(value).generation;
    }
    async putGeneration(config, source, generation) {
        const nextGeneration = z.uuid().parse(generation);
        const dir = await this.directory(config, true);
        const key = `source-${source}`;
        await this.underLock(config, dir, async () => {
            const previous = await this.readAt(dir, key);
            const oldGeneration = previous === undefined
                ? undefined
                : z.object({ generation: z.uuid() }).strict().parse(previous).generation;
            if (oldGeneration !== nextGeneration)
                await this.markGeneration(dir, nextGeneration, key);
            await this.write(config, key, { generation: nextGeneration });
            if (oldGeneration !== undefined && oldGeneration !== nextGeneration)
                await rm(join(this.generationDirectory(dir, oldGeneration), `${key}.json`), {
                    force: true,
                });
        });
    }
    async deleteByGeneration(config, generation) {
        const wanted = z.uuid().parse(generation);
        let dir;
        try {
            dir = await this.directory(config, false);
        }
        catch (error) {
            if (error.code === 'ENOENT')
                return 0;
            throw error;
        }
        return await this.underLock(config, dir, async () => {
            const generationDir = this.generationDirectory(dir, wanted);
            let names;
            try {
                names = (await readdir(generationDir)).filter((name) => name.endsWith('.json'));
            }
            catch (error) {
                if (error.code === 'ENOENT')
                    return 0;
                throw error;
            }
            let removed = 0;
            for (const name of names) {
                const marker = join(generationDir, name);
                const info = await lstat(marker);
                if (info.isSymbolicLink() || !info.isFile())
                    continue;
                const markerKey = name.slice(0, -5);
                if (markerKey.startsWith('job-')) {
                    const key = markerKey.slice(4);
                    const value = recordSchema.safeParse(await this.readAt(dir, key));
                    if (value.success && value.data.generation === wanted) {
                        await rm(join(dir, `${key}.json`), { force: true });
                        removed++;
                    }
                }
                else if (markerKey.startsWith('source-')) {
                    const key = markerKey;
                    const value = z
                        .object({ generation: z.uuid() })
                        .strict()
                        .safeParse(await this.readAt(dir, key));
                    if (value.success && value.data.generation === wanted) {
                        await rm(join(dir, `${key}.json`), { force: true });
                        removed++;
                    }
                }
                await rm(marker, { force: true });
            }
            await rm(generationDir, { recursive: true, force: true });
            return removed;
        });
    }
}
function mineruBlocksBatch(error) {
    return (findInCauseChain(error, (cause) => cause instanceof MineruHttpError &&
        isMineruApiHost(cause.host) &&
        [401, 403, 429].includes(cause.status)
        ? cause
        : undefined) !== undefined);
}
function batchView(batch, offset = 0) {
    return {
        operationId: batch.id,
        state: batch.state,
        total: batch.total,
        parsed: batch.parsed,
        reused: batch.reused,
        failed: batch.failures.length,
        skipped: batch.skipped,
        ...(batch.current === undefined ? {} : { current: batch.current }),
        ...(batch.error === undefined ? {} : { error: batch.error }),
        failures: batch.failures.slice(offset, offset + 25),
    };
}
function parseWire(schema, input) {
    const parsed = schema.safeParse(input);
    if (!parsed.success)
        throw new ZoteroError('Invalid document parsing request.', ZOTERO_INVALID_ARGUMENT);
    return parsed.data;
}
function snapshotKey(config) {
    return parseDigest(JSON.stringify([config.mode, config.mineruTokenRef, config.outputDir]));
}
function cancelled() {
    return new DOMException(PARSE_CANCELLED_MESSAGE, 'AbortError');
}
/** No tools are dispatched. Jobs are admitted against a live session and the real registry. */
export class EnrichmentParseJobs {
    ctx;
    deps;
    reads;
    closed = false;
    disposal;
    operations = new Map();
    batches = new Map();
    activeBatches = new Set();
    batchListeners = new Map();
    batchStreams = new AbortController();
    activeRebuild;
    rebuildResults = new LRUCache({ max: 64 });
    removingGenerations = new Set();
    owned = new Set();
    admissions = new Map();
    shared = new Map();
    tails = new Map();
    generations = new LRUCache({ max: 256 });
    /** Live completion-notice cadences; teardown clears every one of them. */
    noticeCadences = new Set();
    constructor(ctx, deps) {
        this.ctx = ctx;
        this.deps = deps;
        this.reads = new ArtifactReads({
            policy: () => this.config().artifactReader,
            owner: async (id, signal, currentCtx) => {
                await this.owner(SessionId(id), 'documentArtifact', signal, currentCtx);
                const peer = currentCtx.invocation?.peer;
                const agent = currentCtx.get('agents')?.get(SessionId(id));
                if (peer === undefined || agent === undefined)
                    throw new ZoteroError('Document reading requires a live invocation.', ZOTERO_INVALID_ARGUMENT);
                return { peer, agent };
            },
            candidate: async (request, signal) => {
                const config = this.config();
                const resolved = await this.expand(request.target, config, signal);
                const target = await resolveParseTarget(parseTargetOf(resolved.target), this.deps.resolveAttachment, signal);
                signal.throwIfAborted();
                return await this.deps.displayCandidate(target.input, config, signal, target.targetLabel, resolved.record);
            },
            metadata: async (request, signal) => await this.deps.metadata(this.config(), request, signal),
            probe: async (request, signal) => await this.deps.probe(this.config(), request, signal),
        });
        ctx.on('agent/disposed', ({ agent }) => {
            this.reads.retireAgent(agent);
            if (this.activeRebuild?.owner === agent.session.id)
                this.activeRebuild.cancel();
            this.rebuildResults.delete(agent.session.id);
            const batch = this.batches.get(agent.session.id);
            if (batch?.owner === agent) {
                this.stopBatch(batch);
                this.batches.delete(agent.session.id);
                this.publishBatch(agent.session.id);
            }
        });
        ctx.on('workspace/session-activity', async ({ sessionId }, next) => {
            const activities = await next();
            const batch = this.batches.get(sessionId);
            if (batch?.state !== 'running' && batch?.state !== 'stopping')
                return activities;
            const child = batch.operation?.record.jobId;
            const item = { id: batch.id, label: `Zotero · MinerU (${batch.total} PDFs)` };
            const jobs = activities.find((activity) => activity.kind === 'job');
            if (jobs === undefined)
                return [...activities, { kind: 'job', items: [item] }];
            return activities.map((activity) => activity === jobs
                ? { ...jobs, items: [...(jobs.items ?? []).filter(({ id }) => id !== child), item] }
                : activity);
        }, { prepend: true });
        const stopForSession = (sessionId) => {
            const batch = this.batches.get(sessionId);
            if (batch !== undefined)
                this.stopBatch(batch);
        };
        ctx.on('workspace/session-stop', ({ sessionIds }) => {
            for (const sessionId of sessionIds)
                stopForSession(sessionId);
        });
        // A new batch can enter while the archive's durable write is pending.
        ctx.on('workspace/session-archived', ({ sessionId }) => stopForSession(sessionId));
        ctx.on('workspace/session-deleted', ({ sessionIds }) => {
            for (const sessionId of sessionIds) {
                const batch = this.batches.get(sessionId);
                this.batches.delete(sessionId);
                this.rebuildResults.delete(sessionId);
                if (batch !== undefined)
                    this.stopBatch(batch);
                if (this.activeRebuild?.owner === sessionId)
                    this.activeRebuild.cancel();
                this.publishBatch(sessionId);
            }
        });
    }
    open() {
        if (this.closed)
            throw new ZoteroError('Document parsing component is closed.', ZOTERO_PROVIDER_UNAVAILABLE);
    }
    authorize(sessionId, method, currentCtx = this.ctx) {
        if (currentCtx.get('remoteAccess')?.allows({ kind: 'session', id: sessionId }) === true)
            return;
        throw new RemoteError('remote-access/denied', 'Document parsing is not authorized for this session.', {
            action: `zotero/${method}`,
            reason: 'no-allow',
        });
    }
    async recoverCommittedRecord(config, record) {
        if (record.state.kind !== 'pending')
            return record;
        const recovered = await this.deps.recover?.(config, record);
        if (recovered === undefined)
            return record;
        const receipt = {
            operationId: record.operationId,
            generation: record.generation,
            sourceId: record.sourceId,
            targetLabel: record.targetLabel,
            mode: record.mode,
            cached: recovered.cached,
            artifactId: recovered.artifactId,
            fingerprint: recovered.fingerprint,
            format: recovered.format,
            characterCount: recovered.characterCount,
            preview: recovered.preview,
            ...(recovered.pageCount === undefined ? {} : { pageCount: recovered.pageCount }),
        };
        const completed = { ...record, state: { kind: 'completed', receipt } };
        await this.deps.persistence.put(config, completed);
        return completed;
    }
    config() {
        return Object.freeze({ ...resolveEnrichmentConfig(this.deps.config()) });
    }
    async expand(target, config, signal) {
        signal.throwIfAborted();
        if (target.kind !== 'artifact')
            return { target };
        const store = await this.deps.store(config);
        return await expandRequestTarget(target, store);
    }
    /** Drain a generation before deletion, reserving it until storage cleanup finishes. */
    async discardGeneration(generation, remove) {
        this.assertGenerationAvailable(generation);
        this.removingGenerations.add(generation);
        for (const admission of this.admissions.values())
            admission.revoked.add(generation);
        try {
            const operations = [...this.owned].filter((operation) => operation.record.generation === generation);
            const flights = [...this.shared.values()].filter((shared) => shared.generation === generation);
            for (const operation of operations)
                operation.cancel();
            for (const flight of flights)
                flight.controller.abort(cancelled());
            await Promise.allSettled([
                ...operations.map((operation) => operation.done),
                ...flights.map((flight) => flight.promise),
            ]);
            for (const [key, operation] of this.operations)
                if (operation.record.generation === generation) {
                    this.operations.delete(key);
                    this.owned.delete(operation);
                }
            for (const [source, value] of this.generations)
                if (value === generation)
                    this.generations.delete(source);
            for (const [key, shared] of this.shared)
                if (shared.generation === generation)
                    this.shared.delete(key);
            return await remove();
        }
        finally {
            this.removingGenerations.delete(generation);
        }
    }
    assertGenerationAvailable(generation, revoked) {
        if (this.removingGenerations.has(generation) || revoked?.has(generation))
            throw new ZoteroError('This parsed artifact generation was removed or is being removed.', ZOTERO_ENRICHMENT_OPERATION_CONFLICT);
    }
    /** Invalidate open document leases bound to one artifact. */
    retireArtifact(artifactId) {
        this.reads.retireArtifact(artifactId);
    }
    /** Session-only authorization for the management endpoints. */
    authorizeManagement(sessionId, method, currentCtx = this.ctx) {
        this.open();
        this.authorize(SessionId(sessionId), method, currentCtx);
    }
    async owner(sessionId, method, signal, currentCtx) {
        this.open();
        this.authorize(sessionId, method, currentCtx);
        const registry = currentCtx.get('jobs');
        const controller = currentCtx.get('sessionController');
        if (registry === undefined || controller === undefined) {
            throw new ZoteroError('Document parsing requires jobs and a session controller.', ZOTERO_ENRICHMENT_JOBS_UNAVAILABLE);
        }
        const resolved = await controller.resolveAgent(sessionId);
        signal.throwIfAborted();
        this.open();
        this.authorize(sessionId, method, currentCtx);
        if ('error' in resolved ||
            resolved.agent.id !== sessionId ||
            resolved.agent.session.id !== sessionId ||
            currentCtx.get('agents')?.get(sessionId) !== resolved.agent) {
            throw new ZoteroError('Document parsing requires a live session Agent.', ZOTERO_ENRICHMENT_JOBS_UNAVAILABLE);
        }
        return { registry, agent: resolved.agent };
    }
    checkBatchOwner(batch, currentCtx) {
        const sessionId = batch.owner.session.id;
        if (currentCtx.get('agents')?.get(sessionId) !== batch.owner ||
            currentCtx.get('workspaceRegistry')?.archivedSessionIds.includes(sessionId)) {
            this.stopBatch(batch);
        }
        batch.controller.signal.throwIfAborted();
    }
    publishBatch(sessionId) {
        const batch = this.batches.get(sessionId);
        if (batch !== undefined)
            batch.revision++;
        for (const wake of this.batchListeners.get(sessionId) ?? [])
            wake();
    }
    stopBatch(batch) {
        if (batch.state !== 'running')
            return;
        batch.state = 'stopping';
        batch.controller.abort(cancelled());
        if (this.batches.get(batch.owner.session.id) === batch)
            this.publishBatch(batch.owner.session.id);
    }
    async startDocumentParse(input, signal, currentCtx = this.ctx) {
        const { operation, replay } = await this.getOrStart(input, signal, currentCtx, 'startDocumentParse', this.config());
        const completed = operation.record.state.kind === 'completed' ? operation.record.state.receipt : undefined;
        return {
            operationId: input.operationId,
            generation: operation.record.generation,
            jobId: operation.record.jobId,
            status: completed !== undefined
                ? 'completed'
                : replay || operation.replayed === true
                    ? 'joined'
                    : 'started',
            ...(completed !== undefined ? { receipt: completed } : {}),
        };
    }
    async startBatchParse(session, operationId, binding, select, signal, currentCtx) {
        const owner = SessionId(session);
        const { agent } = await this.owner(owner, 'startBatchParse', signal, currentCtx);
        const previous = this.batches.get(owner);
        if (previous?.id === operationId && previous.binding === binding)
            return batchView(previous);
        if (currentCtx.get('agents')?.get(owner) !== agent ||
            currentCtx.get('workspaceRegistry')?.archivedSessionIds.includes(owner)) {
            throw new ZoteroError('The session can no longer start a parsing batch.', ZOTERO_ENRICHMENT_OPERATION_CONFLICT);
        }
        if (previous?.id === operationId ||
            previous?.state === 'running' ||
            previous?.state === 'stopping')
            throw new ZoteroError('Another batch owns this session or operation id.', ZOTERO_ENRICHMENT_OPERATION_CONFLICT);
        const config = this.config();
        const targets = select();
        const batch = {
            owner: agent,
            id: operationId,
            binding,
            revision: 0,
            startedAt: Date.now(),
            total: targets.length,
            state: 'running',
            parsed: 0,
            reused: 0,
            skipped: 0,
            failures: [],
            controller: new AbortController(),
            done: Promise.resolve(),
        };
        this.batches.set(owner, batch);
        this.publishBatch(owner);
        this.activeBatches.add(batch);
        batch.done = this.runBatch(batch, owner, targets, config, currentCtx).finally(() => {
            this.activeBatches.delete(batch);
        });
        return batchView(batch);
    }
    indexRebuildStatus(sessionId, root) {
        const rebuild = this.rebuildResults.get(SessionId(sessionId));
        return rebuild?.root === root ? rebuild.result : undefined;
    }
    async startIndexRebuild(session, root, rebuild, signal, currentCtx) {
        const owner = SessionId(session);
        const { registry } = await this.owner(owner, 'rebuildParsedIndex', signal, currentCtx);
        if (this.activeRebuild !== undefined) {
            if (this.activeRebuild.owner === owner && this.activeRebuild.root === root)
                return { jobId: this.activeRebuild.result.jobId };
            throw new ZoteroError('A parsed index rebuild is already running.', ZOTERO_PROVIDER_UNAVAILABLE);
        }
        const authorize = () => this.authorizeManagement(session, 'rebuildParsedIndex', currentCtx);
        let jobId;
        try {
            jobId = registry.start({
                kind: 'zotero-index',
                label: ZOTERO_REBUILD_INDEX_JOB_LABEL,
                owner,
                run: (job) => {
                    const controller = new AbortController();
                    const entry = {
                        owner,
                        root,
                        result: { jobId: job.id, state: 'running' },
                        cancel: () => {
                            entry.result = { jobId: job.id, state: 'stopping' };
                            controller.abort(cancelled());
                        },
                        done: Promise.resolve().then(async () => {
                            try {
                                await rebuild(controller.signal, authorize, (done, total) => job.updateProgress(`Rebuilding full-text search · ${done}/${total}`));
                                entry.result = { jobId: job.id, state: 'completed' };
                                return { status: 'completed' };
                            }
                            catch (error) {
                                if (controller.signal.aborted) {
                                    entry.result = { jobId: job.id, state: 'cancelled' };
                                    return { status: 'killed' };
                                }
                                const message = failureMessageOf(error);
                                entry.result = { jobId: job.id, state: 'failed', error: message };
                                return { status: 'failed', detail: message };
                            }
                            finally {
                                this.activeRebuild = undefined;
                            }
                        }),
                    };
                    this.activeRebuild = entry;
                    this.rebuildResults.set(owner, entry);
                    return { cancel: entry.cancel, done: entry.done };
                },
            });
        }
        catch (error) {
            const code = error instanceof JobError && error.code === 'JOB_LIMIT_REACHED'
                ? ZOTERO_JOBS_LIMIT_REACHED
                : ZOTERO_ENRICHMENT_JOBS_UNAVAILABLE;
            throw new ZoteroError('Could not start the parsed index rebuild job.', code, { cause: error });
        }
        this.holdNotice(registry, jobId, owner);
        return { jobId };
    }
    batchParseStatus(session, offset, currentCtx, operationId) {
        this.authorizeManagement(session, 'batchParseStatus', currentCtx);
        const batch = this.batches.get(SessionId(session));
        if (operationId !== undefined && batch?.id !== operationId)
            throw new ZoteroError('No matching parsing batch belongs to this session.', ZOTERO_NOT_FOUND);
        return batch === undefined ? null : batchView(batch, offset);
    }
    async *watchBatchParse(session, signal, currentCtx) {
        this.authorizeManagement(session, 'watchBatchParse', currentCtx);
        const lifetime = AbortSignal.any([signal, this.batchStreams.signal]);
        const sessionId = SessionId(session);
        const listeners = this.batchListeners.get(sessionId) ?? new Set();
        let wake;
        const notify = () => wake();
        listeners.add(notify);
        this.batchListeners.set(sessionId, listeners);
        try {
            while (!lifetime.aborted) {
                const changed = new Promise((resolve) => {
                    wake = resolve;
                });
                this.authorizeManagement(session, 'watchBatchParse', currentCtx);
                const batch = this.batches.get(sessionId);
                if (batch === undefined)
                    yield { batch: null };
                else {
                    const { failures: _failures, current, ...summary } = batchView(batch);
                    yield {
                        batch: {
                            ...summary,
                            revision: batch.revision,
                            startedAt: batch.startedAt,
                            ...(batch.finishedAt === undefined ? {} : { finishedAt: batch.finishedAt }),
                            ...(current === undefined ? {} : { current: { title: current.title } }),
                        },
                    };
                }
                await raceWithSignal(changed, lifetime);
            }
        }
        catch (error) {
            if (!lifetime.aborted)
                throw error;
        }
        finally {
            listeners.delete(notify);
            if (listeners.size === 0)
                this.batchListeners.delete(sessionId);
        }
    }
    cancelBatchParse(session, operationId, currentCtx) {
        this.authorizeManagement(session, 'cancelBatchParse', currentCtx);
        const batch = this.batches.get(SessionId(session));
        if (batch === undefined || batch.id !== operationId)
            throw new ZoteroError('No matching parsing batch belongs to this session.', ZOTERO_NOT_FOUND);
        this.stopBatch(batch);
        return batchView(batch);
    }
    async runBatch(batch, sessionId, targets, config, currentCtx) {
        const { signal } = batch.controller;
        try {
            for (const target of targets) {
                this.checkBatchOwner(batch, currentCtx);
                this.authorize(sessionId, 'startBatchParse', currentCtx);
                batch.current = target;
                this.publishBatch(sessionId);
                let code;
                let message;
                let blocked = false;
                try {
                    const { operation } = await this.getOrStart({
                        sessionId,
                        operationId: randomUUID(),
                        action: 'parse',
                        target: { kind: 'attachment', ref: target.ref },
                    }, signal, currentCtx, 'startBatchParse', config, batch);
                    await operation.done;
                    const state = operation.record.state;
                    if (state.kind === 'completed') {
                        if (state.receipt.cached)
                            batch.reused += 1;
                        else
                            batch.parsed += 1;
                        continue;
                    }
                    if (state.kind !== 'failed')
                        signal.throwIfAborted();
                    code = state.kind === 'pending' ? ZOTERO_ENRICHMENT_TASK_FAILED : state.code;
                    message = state.kind === 'pending' ? PARSE_FAILED_MESSAGE : state.message;
                    blocked = operation.batchBlocked === true;
                }
                catch (error) {
                    signal.throwIfAborted();
                    if (error instanceof RemoteError)
                        throw error;
                    code = error instanceof ZoteroError ? error.code : ZOTERO_ENRICHMENT_TASK_FAILED;
                    message = failureMessageOf(error);
                }
                finally {
                    if (batch.operation !== undefined)
                        await batch.operation.done;
                    delete batch.operation;
                }
                batch.failures.push({ target, code, message });
                signal.throwIfAborted();
                if (blocked ||
                    code === ZOTERO_ENRICHMENT_CREDENTIAL_UNRESOLVED ||
                    code === ZOTERO_SERVER_MISMATCH ||
                    code === ZOTERO_JOBS_LIMIT_REACHED ||
                    code === ZOTERO_ENRICHMENT_JOBS_UNAVAILABLE)
                    throw new Error(message);
            }
            batch.state = signal.aborted ? 'cancelled' : 'completed';
        }
        catch (error) {
            batch.state = signal.aborted ? 'cancelled' : 'failed';
            if (!signal.aborted)
                batch.error = failureMessageOf(error);
        }
        finally {
            delete batch.current;
            batch.skipped = batch.total - batch.parsed - batch.reused - batch.failures.length;
            batch.finishedAt = Date.now();
            if (this.batches.get(sessionId) === batch)
                this.publishBatch(sessionId);
        }
    }
    async getOrStart(input, signal, currentCtx, method, config, batch) {
        signal.throwIfAborted();
        this.open();
        const parsed = parseWire(zoteroStartDocumentParseRequestSchema, input);
        const resolved = await this.expand(parsed.target, config, signal);
        const request = { ...parsed, target: resolved.target };
        const target = parseTargetOf(request.target);
        const sessionId = SessionId(request.sessionId);
        if (batch !== undefined)
            this.checkBatchOwner(batch, currentCtx);
        const { registry } = await this.owner(sessionId, method, signal, currentCtx);
        const key = parseDigest(JSON.stringify([sessionId, request.operationId]));
        const binding = parseDigest(JSON.stringify([target.target, snapshotKey(config)]));
        const existing = this.operations.get(key);
        const admission = this.admissions.get(key);
        if ((existing !== undefined &&
            (existing.record.binding !== binding ||
                (request.action !== 'retry' && existing.record.action !== request.action))) ||
            (admission !== undefined &&
                (admission.binding !== binding ||
                    (request.action !== 'retry' && admission.action !== request.action)))) {
            throw new ZoteroError('The operation id is already bound to another parsing request.', ZOTERO_ENRICHMENT_OPERATION_CONFLICT);
        }
        const retry = request.action === 'retry' &&
            existing !== undefined &&
            (existing.record.state.kind === 'failed' || existing.record.state.kind === 'cancelled');
        const replay = !retry && (existing !== undefined || admission !== undefined);
        let operation;
        if (existing !== undefined && !retry)
            operation = existing;
        else if (admission !== undefined)
            operation = await raceWithSignal(admission.task, signal);
        else {
            const revoked = new Set(this.removingGenerations);
            const task = this.admit(request, target, config, binding, registry, signal, currentCtx, method, retry ? existing : undefined, revoked, batch).then((operation) => {
                this.assertGenerationAvailable(operation.record.generation, revoked);
                return operation;
            });
            this.admissions.set(key, { binding, action: request.action, task, revoked });
            try {
                operation = await task;
                this.operations.set(key, operation);
                this.trimTerminal();
            }
            finally {
                this.admissions.delete(key);
            }
        }
        this.open();
        this.assertGenerationAvailable(operation.record.generation);
        this.authorize(sessionId, method, currentCtx);
        return { operation, replay };
    }
    async admit(request, target, config, binding, registry, signal, currentCtx, method, retry, revoked, batch) {
        const owner = parseDigest(request.sessionId);
        let saved = retry?.record ?? (await this.deps.persistence.get(config, owner, request.operationId));
        signal.throwIfAborted();
        this.open();
        this.authorize(SessionId(request.sessionId), method, currentCtx);
        if (saved !== undefined) {
            if (saved.binding !== binding ||
                (request.action !== 'retry' && request.action !== saved.action)) {
                throw new ZoteroError('The operation id is already bound to another parsing request.', ZOTERO_ENRICHMENT_OPERATION_CONFLICT);
            }
        }
        else if (request.action === 'retry') {
            throw new ZoteroError('Retry requires a previous parsing operation in this session.', ZOTERO_NOT_FOUND);
        }
        if (saved !== undefined && retry === undefined)
            saved = await this.recoverCommittedRecord(config, saved);
        if (saved !== undefined && (request.action !== 'retry' || saved.state.kind === 'completed')) {
            this.assertGenerationAvailable(saved.generation, revoked);
            // A process restart never resumes a task as a side effect of RPC replay.
            const state = saved.state.kind === 'pending'
                ? {
                    kind: 'cancelled',
                    code: ZOTERO_ENRICHMENT_TASK_FAILED,
                    message: PARSE_CANCELLED_MESSAGE,
                }
                : saved.state;
            return {
                replayed: true,
                record: { ...saved, state },
                owner: SessionId(request.sessionId),
                config,
                registry,
                cancel() { },
                done: Promise.resolve({ status: state.kind === 'completed' ? 'completed' : 'killed' }),
            };
        }
        const source = parseDigest(JSON.stringify([target.sourceId, config.mode, snapshotKey(config)]));
        const previous = saved?.generation ??
            this.generations.get(source) ??
            (await this.deps.persistence.generation(config, source));
        signal.throwIfAborted();
        this.open();
        this.authorize(SessionId(request.sessionId), method, currentCtx);
        const generation = request.action === 'reparse' ? randomUUID() : (previous ?? randomUUID());
        this.assertGenerationAvailable(generation, revoked);
        if (batch !== undefined)
            this.checkBatchOwner(batch, currentCtx);
        let operation;
        let jobId;
        try {
            jobId = registry.start({
                kind: PARSE_JOB_KIND,
                label: ZOTERO_PARSE_JOB_LABEL,
                owner: SessionId(request.sessionId),
                outputLimitBytes: 16384,
                run: (job) => {
                    const controller = new AbortController();
                    const cancel = () => {
                        if (!controller.signal.aborted)
                            controller.abort(cancelled());
                    };
                    if (batch !== undefined)
                        signal.addEventListener('abort', cancel, { once: true });
                    const record = {
                        version: 2,
                        owner,
                        operationId: request.operationId,
                        binding,
                        sourceId: target.sourceId,
                        targetLabel: target.targetLabel,
                        mode: config.mode,
                        generation,
                        action: saved?.action ?? (request.action === 'reparse' ? 'reparse' : 'parse'),
                        jobId: job.id,
                        state: { kind: 'pending', jobId: job.id, generation },
                    };
                    const ready = Promise.resolve().then(async () => await this.deps.persistence.put(config, record));
                    const shared = this.reserve(source, target, config, generation, request.action, ready);
                    const effective = {
                        ...record,
                        generation: shared.generation,
                        state: { kind: 'pending', jobId: job.id, generation: shared.generation },
                    };
                    // Install the waiter before the first asynchronous receipt write, so
                    // cancellation during admission revokes it synchronously as well.
                    const check = () => {
                        try {
                            this.open();
                            this.authorize(SessionId(request.sessionId), method, currentCtx);
                            if (batch !== undefined)
                                this.checkBatchOwner(batch, currentCtx);
                            if (currentCtx.get('agents')?.get(SessionId(request.sessionId)) === undefined)
                                throw cancelled();
                        }
                        catch (error) {
                            controller.abort(error);
                        }
                    };
                    let phase;
                    const waiter = {
                        check,
                        report(next) {
                            phase = next;
                            job.updateProgress(ZOTERO_PARSE_PHASE_LABELS[next]);
                        },
                    };
                    const waiting = this.wait(shared, waiter, controller.signal).then((value) => ({ value }), (error) => ({ error }));
                    const done = Promise.resolve()
                        .then(async () => {
                        try {
                            await ready;
                            if (shared.generation !== record.generation)
                                await this.deps.persistence.put(config, effective);
                            const outcome = await waiting;
                            if ('error' in outcome)
                                throw outcome.error;
                            const value = outcome.value;
                            const receipt = this.receipt(request.operationId, shared.generation, config, value.target, value.result);
                            const completed = { kind: 'completed', receipt };
                            await this.deps.persistence.put(config, { ...effective, state: completed });
                            operation.record = { ...effective, state: completed };
                            return { status: 'completed', result: JSON.stringify(receipt) };
                        }
                        catch (error) {
                            // Publication can reject after cancellation. Its actual failure
                            // remains a failure; an already-aborted signal cannot replace it.
                            const wasCancelled = error instanceof Error && error.name === 'AbortError';
                            if (method === 'startBatchParse')
                                operation.batchBlocked = mineruBlocksBatch(error);
                            controller.abort(error);
                            await waiting;
                            const state = {
                                kind: wasCancelled ? 'cancelled' : 'failed',
                                code: error instanceof ZoteroError ? error.code : ZOTERO_ENRICHMENT_TASK_FAILED,
                                message: wasCancelled ? PARSE_CANCELLED_MESSAGE : failureMessageOf(error),
                            };
                            operation.record = { ...effective, state };
                            try {
                                await this.deps.persistence.put(config, operation.record);
                            }
                            catch (error) {
                                const detail = sanitizedErrorDetail(errorMessageOf(error));
                                this.ctx.logger?.warn?.(`parse job receipt persistence: ${detail ?? 'unknown failure'}`);
                            }
                            return { status: wasCancelled ? 'killed' : 'failed', detail: state.message };
                        }
                    })
                        .finally(() => {
                        if (batch !== undefined)
                            signal.removeEventListener('abort', cancel);
                        this.owned.delete(operation);
                        this.trimTerminal();
                    });
                    operation = {
                        record: effective,
                        get phase() {
                            return phase;
                        },
                        owner: SessionId(request.sessionId),
                        config,
                        registry,
                        cancel,
                        done,
                    };
                    if (batch !== undefined)
                        batch.operation = operation;
                    this.owned.add(operation);
                    return { cancel, done };
                },
            });
        }
        catch (error) {
            // A full job registry is an actionable refusal, not an unavailable
            // session: the user can cancel an unused job and retry. Every other
            // start failure keeps the unavailable answer with its cause attached.
            if (error instanceof JobError && error.code === 'JOB_LIMIT_REACHED') {
                throw new ZoteroError('Document parsing is already running at this session’s job limit. Cancel an unused background job and retry.', ZOTERO_JOBS_LIMIT_REACHED, { cause: error });
            }
            throw new ZoteroError('Document parsing jobs are unavailable for this session.', ZOTERO_ENRICHMENT_JOBS_UNAVAILABLE, { cause: error });
        }
        this.holdNotice(registry, jobId, SessionId(request.sessionId));
        return operation;
    }
    /**
     * Keep this panel-owned job's completion out of the agent inbox.
     *
     * The harness announces every settled owned job to its session and wakes an
     * idle agent with a follow-up turn. That notice is meant for work the model
     * started: a panel parse has no user request behind it, and `job_output`
     * returns only the receipt, so the wake spends a turn hunting a host artifact
     * it cannot read. A settlement that released a live `wait` is reported as
     * already delivered (`awaited`), which the completion reporter skips, so the
     * host — the actual owner of the receipt — holds a waiter for as long as the
     * job runs.
     *
     * A single bounded wait cannot cover the job: a queued reparse waits on its
     * lane predecessor and then downloads and parses, so the job lifetime has no
     * constant upper bound. Successors are therefore armed while their
     * predecessor is still live (`PARSE_NOTICE_REARM_MS < PARSE_NOTICE_WAIT_MS`).
     * Node runs due timers in expiry order and drains microtasks between
     * callbacks, so a successor overdue with its predecessor still registers
     * first; every settlement therefore releases at least one waiter. The steady
     * state is two waiters and one interval, and settlement clears both.
     *
     * The settled record itself stays in place: the panel reads its terminal row
     * to fetch the receipt, and removing it would strand the dialog.
     */
    holdNotice(registry, jobId, owner) {
        let cadence;
        const stop = () => {
            if (cadence === undefined)
                return;
            clearInterval(cadence);
            this.noticeCadences.delete(cadence);
            cadence = undefined;
        };
        const watch = async () => {
            try {
                const view = await registry.wait(jobId, PARSE_NOTICE_WAIT_MS, owner);
                if (view.status === 'completed' || view.status === 'failed' || view.status === 'killed')
                    stop();
            }
            catch {
                /* A vanished job or a disposed registry has nothing left to announce. */
                stop();
            }
        };
        cadence = setInterval(() => void watch(), PARSE_NOTICE_REARM_MS);
        cadence.unref();
        this.noticeCadences.add(cadence);
        void watch();
    }
    reserve(source, target, config, proposed, action, ready) {
        const current = this.shared.get(source);
        if (action !== 'reparse' &&
            current !== undefined &&
            !current.controller.signal.aborted &&
            (action !== 'retry' || current.generation === proposed))
            return current;
        const generation = proposed;
        const controller = new AbortController();
        const waiters = new Set();
        const lane = parseDigest(JSON.stringify([target.sourceId, config.outputDir]));
        const predecessor = this.tails.get(lane) ?? Promise.resolve();
        let entry;
        const promise = Promise.resolve()
            .then(async () => {
            await ready;
            await predecessor;
            controller.signal.throwIfAborted();
            this.open();
            this.generations.set(source, generation);
            await this.deps.persistence.putGeneration(config, source, generation);
            if (this.generations.get(source) !== generation)
                throw cancelled();
            controller.signal.throwIfAborted();
            for (const waiter of [...waiters])
                waiter.check();
            controller.signal.throwIfAborted();
            const onProgress = (phase) => {
                if (entry.phase === phase)
                    return;
                entry.phase = phase;
                for (const waiter of waiters)
                    waiter.report(phase);
            };
            onProgress('acquiring');
            const resolved = await resolveParseTarget(target, this.deps.resolveAttachment, controller.signal);
            for (const waiter of [...waiters])
                waiter.check();
            controller.signal.throwIfAborted();
            const result = await this.deps.execute({
                input: resolved.input,
                config,
                generation,
                isCurrentGeneration: async () => this.generations.get(source) === generation &&
                    (await this.deps.persistence.generation(config, source)) === generation,
                signal: controller.signal,
                onProgress,
            });
            return { result, target: resolved };
        })
            .then((value) => {
            entry.settled = true;
            return value;
        }, (error) => {
            entry.settled = true;
            throw error;
        });
        const tail = promise
            .then(() => { }, () => { })
            .finally(() => {
            entry.settled = true;
            if (this.shared.get(source) === entry)
                this.shared.delete(source);
            if (this.tails.get(lane) === tail)
                this.tails.delete(lane);
        });
        entry = { generation, controller, waiters, promise, settled: false };
        // Reserve the generation at request admission so a newer reparse
        // supersedes an older in-flight retry before it can publish.
        this.generations.set(source, generation);
        this.shared.set(source, entry);
        this.tails.set(lane, tail);
        return entry;
    }
    /** An independent waiter leaves synchronously; the last one awaits real shared cleanup. */
    async wait(shared, waiter, signal) {
        shared.waiters.add(waiter);
        const leave = () => {
            shared.waiters.delete(waiter);
            if (shared.waiters.size !== 0)
                return false;
            if (!shared.settled && !shared.controller.signal.aborted)
                shared.controller.abort(cancelled());
            return true;
        };
        let cancelledLast = false;
        const abort = () => {
            cancelledLast = leave();
        };
        signal.addEventListener('abort', abort, { once: true });
        try {
            if (signal.aborted)
                abort();
            signal.throwIfAborted();
            if (shared.phase !== undefined)
                waiter.report(shared.phase);
            return await raceWithSignal(shared.promise, signal);
        }
        catch (error) {
            // The last cancellation waits through publication: a successfully
            // committed artifact is reported honestly even if abort raced its rename.
            if (signal.aborted && cancelledLast)
                return await shared.promise;
            throw error;
        }
        finally {
            signal.removeEventListener('abort', abort);
            if (leave())
                await shared.promise.then(() => { }, () => { });
        }
    }
    receipt(operationId, generation, config, target, result) {
        if (result.provenance.generation !== generation ||
            result.artifact.meta.generation !== generation ||
            result.provenance.sourceId !== result.artifact.meta.sourceId) {
            throw new ZoteroError('The parsed artifact does not match the admitted generation.', ZOTERO_ENRICHMENT_TASK_FAILED);
        }
        const pageCount = result.artifact.meta.pageCount;
        return {
            operationId,
            generation,
            sourceId: result.provenance.sourceId,
            targetLabel: target.targetLabel,
            mode: config.mode,
            cached: result.cached,
            artifactId: result.cacheKey,
            fingerprint: result.artifact.meta.contentFingerprint,
            format: 'markdown',
            characterCount: result.artifact.markdown.length,
            preview: safeParseText(result.artifact.markdown, 4096),
            ...(pageCount !== undefined && Number.isSafeInteger(pageCount) && pageCount > 0
                ? { pageCount }
                : {}),
        };
    }
    async documentArtifact(input, signal, currentCtx = this.ctx) {
        const request = parseWire(zoteroDocumentArtifactRequestSchema, input);
        return await this.reads.request(request, signal, currentCtx);
    }
    async documentParseReceipt(input, signal, currentCtx = this.ctx) {
        signal.throwIfAborted();
        this.open();
        const request = parseWire(zoteroDocumentParseReceiptRequestSchema, input);
        const sessionId = SessionId(request.sessionId);
        this.authorize(sessionId, 'documentParseReceipt', currentCtx);
        const key = parseDigest(JSON.stringify([sessionId, request.operationId]));
        const active = this.operations.get(key);
        let record = active?.record ??
            (await this.deps.persistence.get(this.config(), parseDigest(sessionId), request.operationId));
        signal.throwIfAborted();
        this.open();
        this.authorize(sessionId, 'documentParseReceipt', currentCtx);
        if (record === undefined)
            throw new ZoteroError('No parsing operation belongs to this session.', ZOTERO_NOT_FOUND);
        if (active === undefined && record.state.kind === 'pending') {
            record = await this.recoverCommittedRecord(this.config(), record);
            if (record.state.kind === 'completed')
                return record.state;
        }
        if (record.state.kind === 'pending' && active === undefined) {
            return {
                kind: 'cancelled',
                code: ZOTERO_ENRICHMENT_TASK_FAILED,
                message: PARSE_CANCELLED_MESSAGE,
            };
        }
        if (record.state.kind === 'pending' && active?.phase !== undefined)
            return { ...record.state, phase: active.phase };
        return record.state;
    }
    trimTerminal() {
        if (this.operations.size <= 256)
            return;
        for (const [key, operation] of this.operations) {
            if (!this.owned.has(operation) && operation.record.state.kind !== 'pending')
                this.operations.delete(key);
            if (this.operations.size <= 256)
                break;
        }
    }
    /** Stop admission synchronously, abort owned waiters, and wait for their actual cleanup. */
    dispose() {
        if (this.disposal !== undefined)
            return this.disposal;
        this.closed = true;
        // Every completion-notice cadence stops now: a pending registry wait can
        // outlive admission, and a timer that keeps re-arming after teardown
        // would keep the process alive with nothing left to announce.
        for (const cadence of this.noticeCadences)
            clearInterval(cadence);
        this.noticeCadences.clear();
        const rebuild = this.activeRebuild;
        rebuild?.cancel();
        this.batchStreams.abort();
        for (const batch of this.activeBatches)
            this.stopBatch(batch);
        for (const operation of this.owned) {
            if (operation.record.state.kind !== 'pending')
                continue;
            operation.cancel();
            try {
                operation.registry.kill(JobId(operation.record.jobId), operation.owner, 'enrichment disposed');
            }
            catch {
                /* Local cancellation above remains authoritative. */
            }
        }
        for (const entry of this.shared.values())
            if (!entry.controller.signal.aborted)
                entry.controller.abort(cancelled());
        this.disposal = (async () => {
            await this.reads.dispose();
            await Promise.allSettled([...this.admissions.values()].map(({ task }) => task));
            await Promise.allSettled([...this.owned].map(({ done }) => done));
            await Promise.allSettled([...this.activeBatches].map(({ done }) => done));
            this.batches.clear();
            await rebuild?.done;
            this.rebuildResults.clear();
            await Promise.allSettled(this.tails.values());
        })();
        return this.disposal;
    }
}
//# sourceMappingURL=parse-jobs.js.map