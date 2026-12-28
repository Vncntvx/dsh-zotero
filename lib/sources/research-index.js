import { validateResearchRows } from './research-validation.js';
import { asRecord } from '../json.js';
import { serverIdOf } from './evidence-match.js';
import { evidenceItemsOf } from './presenters.js';
import { receiptOf } from './receipt.js';
import { getBatchMetaOf, getMetaOf, matchReferencesMetaOf, retrieveMetaOf, searchMetaOf, } from './decoders.js';
import { RESEARCH_MAX_ROWS, researchCommit, researchKind, researchSource, researchSearchAttempt, } from './research-model.js';
export const SCHOLARLY_RESEARCH_TOOLS = [
    'scholarly_search',
    'scholarly_get',
    'scholarly_citations',
    'scholarly_verify',
    'scholarly_read',
];
const scholarlyTools = new Set(SCHOLARLY_RESEARCH_TOOLS);
function eventOf(block) {
    if (block.location === undefined || block.location.inherited)
        return undefined;
    return {
        ...block.location,
        callId: block.callId,
        seq: block.seq,
        settledAt: block.time,
        ...(block.callSeq === undefined ? {} : { callSeq: block.callSeq }),
    };
}
function titleKey(source) {
    return JSON.stringify([source.originSessionId, source.serverId, source.ref]);
}
/**
 * Build the canonical source ID from the origin session and the producer's
 * call-local ID. The length prefixes keep pairs distinct; an already canonical
 * ID passes through unchanged.
 */
export function sourceIdFor(originSessionId, sourceId) {
    const prefix = `source:${originSessionId.length}:${originSessionId}:`;
    return sourceId.startsWith(prefix) ? sourceId : `${prefix}${sourceId.length}:${sourceId}`;
}
export class ResearchIndex {
    artifacts = new Map();
    artifactOrder = [];
    /** Artifact identities named by a persisted record the current format rejects. */
    unsupported = new Map();
    unsupportedOrder = [];
    sources = new Map();
    searches = new Map();
    scopes = new Map();
    backgroundAcks = new Map();
    absorbedCalls = new Set();
    observedSources = new Map();
    titles = new Map();
    revision = 0;
    sessionId;
    get size() {
        return this.artifacts.size;
    }
    bindSession(sessionId, assignOrigins = true) {
        if (this.sessionId === sessionId)
            return;
        this.sessionId = sessionId;
        if (!assignOrigins)
            return;
        const sources = [...this.sources.values()];
        this.sources.clear();
        for (const source of sources) {
            this.addSource({ ...source, originSessionId: source.originSessionId ?? sessionId });
            this.rememberSourceAlias(source.id, sourceIdFor(source.originSessionId ?? sessionId, source.id));
        }
        for (const [id, attempt] of this.searches)
            if (attempt.sessionId === undefined)
                this.searches.set(id, { ...attempt, sessionId });
    }
    addSource(source, sessionId = this.sessionId) {
        const originSessionId = source.originSessionId ?? sessionId ?? undefined;
        const normalized = originSessionId === undefined
            ? source
            : {
                ...source,
                id: sourceIdFor(originSessionId, source.id),
                originSessionId,
            };
        this.sources.set(normalized.id, normalized);
        const title = normalized.title ?? (normalized.kind === 'metadata' ? normalized.text : undefined);
        if (title !== undefined) {
            const key = titleKey(normalized);
            const existing = this.titles.get(key);
            this.titles.set(key, existing === undefined || existing === title ? title : null);
        }
    }
    source(id) {
        return this.sources.get(id) ?? this.sources.get(this.observedSources.get(id) ?? '');
    }
    restoreSource(source) {
        this.addSource(source, null);
        if (source.originSessionId !== undefined)
            this.rememberSourceAlias(source.id, sourceIdFor(source.originSessionId, source.id));
    }
    rememberSourceAlias(id, canonical) {
        if (id === canonical)
            return;
        const previous = this.observedSources.get(id);
        this.observedSources.set(id, previous === undefined || previous === canonical ? canonical : null);
    }
    titleOf(source) {
        if (source.title)
            return source.title;
        const ownTitle = source.kind === 'metadata' ? source.text : undefined;
        if (ownTitle)
            return ownTitle;
        if (!(source.serverId || /^10\.\d{4,9}\//u.test(source.ref.replace(/^doi:/iu, ''))))
            return undefined;
        return this.titles.get(titleKey(source)) ?? undefined;
    }
    restore(commit, sources = [], searches = [], originSessionId, seq = 0, scope, origin) {
        for (const source of sources)
            this.addSource(source);
        for (const attempt of searches)
            this.searches.set(attempt.callId, attempt);
        if (scope !== undefined)
            this.scopes.set(commit.artifactId, scope);
        this.add(commit, seq, origin ?? (originSessionId === undefined ? undefined : { sessionId: originSessionId }));
    }
    /**
     * Restore pending commits in dependency order, counting each dependency
     * once, so long ancestral chains restore in linear time.
     * @returns true when every pending commit was restored; false when ancestry
     * is missing, cyclic, or invalid.
     */
    restoreCommits(pending) {
        const keyOf = (artifactId, revision) => JSON.stringify([artifactId, revision]);
        const pendingRevisions = new Set(pending.map(({ commit }) => keyOf(commit.artifactId, commit.revision)));
        const dependents = new Map();
        const unresolved = new Uint32Array(pending.length);
        const ready = [];
        for (let index = 0; index < pending.length; index += 1) {
            const { commit } = pending[index];
            const dependencies = new Set([
                ...commit.parents.map((revision) => [commit.artifactId, revision]),
                ...commit.inputs.map((input) => [input.artifactId, input.revision]),
            ]);
            for (const [artifactId, revision] of dependencies) {
                if (this.get(artifactId, revision) !== undefined)
                    continue;
                unresolved[index] += 1;
                const dependencyKey = keyOf(artifactId, revision);
                if (!pendingRevisions.has(dependencyKey))
                    continue;
                const waiting = dependents.get(dependencyKey) ?? [];
                waiting.push(index);
                dependents.set(dependencyKey, waiting);
            }
            if (unresolved[index] === 0)
                ready.push(index);
        }
        const restored = new Set();
        for (let cursor = 0; cursor < ready.length; cursor += 1) {
            const entry = pending[ready[cursor]];
            this.restore(entry.commit, [], [], entry.originSessionId, entry.seq, entry.scope, entry.origin);
            const restoredKey = keyOf(entry.commit.artifactId, entry.commit.revision);
            if (this.get(entry.commit.artifactId, entry.commit.revision) === undefined)
                continue;
            if (restored.has(restoredKey))
                continue;
            restored.add(restoredKey);
            for (const dependent of dependents.get(restoredKey) ?? []) {
                unresolved[dependent] -= 1;
                if (unresolved[dependent] === 0)
                    ready.push(dependent);
            }
        }
        return restored.size === pendingRevisions.size;
    }
    mergeObservations(other) {
        for (const source of other.sources.values())
            this.restoreSource(source);
        for (const [id, canonical] of other.observedSources) {
            if (canonical === null)
                this.observedSources.set(id, null);
            else
                this.rememberSourceAlias(id, canonical);
        }
        for (const [id, attempt] of other.searches)
            this.searches.set(id, attempt);
    }
    mergeArtifacts(other, scope) {
        this.mergeObservations(other);
        const pending = [...other.artifacts.values()].flatMap(({ revisions }) => [...revisions.values()].map(({ commit, seq, origin }) => ({
            commit,
            seq,
            ...(origin === undefined ? {} : { origin }),
            scope: scope ?? other.scopes.get(commit.artifactId),
        })));
        this.restoreCommits(pending);
    }
    originSessionId(id, revision) {
        return this.get(id, revision)?.origin?.sessionId;
    }
    apply(block) {
        if (!('content' in block))
            return;
        if (block.name === 'job_output' && block.args.text('job_id') === undefined)
            return;
        const receipt = receiptOf(block);
        if (block.name === 'job_output' &&
            (receipt === null || receipt['jobId'] !== block.args.text('job_id')))
            return;
        if (receipt !== null && block.name !== 'job_output' && receipt['callId'] !== block.callId)
            return;
        const meta = asRecord(receipt?.['facts'] ?? block.meta);
        const tool = receipt?.['tool'] ?? block.name;
        if (typeof tool !== 'string')
            return;
        const event = eventOf(block);
        const isBackgroundAck = block.name === tool &&
            scholarlyTools.has(tool) &&
            (meta?.['kind'] === 'background' || meta?.['kind'] === 'promoted') &&
            typeof meta['jobId'] === 'string';
        if (!block.isError && isBackgroundAck) {
            this.backgroundAcks.set(block.callId, {
                tool,
                jobId: meta['jobId'],
                query: block.args.text('query'),
                event,
            });
            return;
        }
        if (block.name === 'job_output' && scholarlyTools.has(tool)) {
            const origin = typeof receipt?.['callId'] === 'string'
                ? this.backgroundAcks.get(receipt['callId'])
                : undefined;
            if (origin?.tool !== tool || origin.jobId !== receipt?.['jobId'])
                return;
        }
        if (tool === 'zotero_research') {
            if (block.isError)
                return;
            if (block.location === undefined && typeof meta?.['researchOriginSessionId'] === 'string')
                this.bindSession(meta['researchOriginSessionId']);
            const parsed = researchCommit.safeParse(meta?.['researchCommit']);
            if (parsed.success) {
                const sessionId = event?.sessionId ?? meta?.['researchOriginSessionId'];
                if (meta?.['researchScope'] === 'session' ||
                    meta?.['researchScope'] === 'workspace' ||
                    meta?.['researchScope'] === 'profile')
                    this.scopes.set(parsed.data.artifactId, meta['researchScope']);
                this.add(parsed.data, block.seq, typeof sessionId === 'string'
                    ? { sessionId, callId: block.callId, ...(event === undefined ? {} : { event }) }
                    : undefined);
            }
            else {
                // An unsupported or corrupt persisted record stays visible as a
                // needs-review artifact.
                this.noteUnsupported(meta?.['researchCommit']);
            }
            return;
        }
        const callId = typeof receipt?.['callId'] === 'string' ? receipt['callId'] : block.callId;
        if ((tool === 'zotero_search' ||
            tool === 'zotero_search_parsed' ||
            tool === 'scholarly_search' ||
            tool === 'scholarly_citations') &&
            !this.searches.has(callId) &&
            (block.isError || meta?.['jobId'] === undefined)) {
            const returned = meta?.['researchReturned'] ?? meta?.['returned'];
            const query = this.backgroundAcks.get(callId)?.query ?? block.args.text('query');
            const parsedAttempt = researchSearchAttempt.safeParse({
                id: callId,
                callId,
                tool,
                failed: block.isError,
                ...(typeof returned === 'number' && { returned }),
                ...(query && { query }),
                ...((event?.sessionId ?? this.sessionId) && {
                    sessionId: event?.sessionId ?? this.sessionId,
                }),
                observedAt: block.time,
            });
            if (parsedAttempt.success)
                this.searches.set(callId, parsedAttempt.data);
            this.revision++;
        }
        if (block.isError || meta === undefined || this.absorbedCalls.has(callId))
            return;
        const rows = [];
        if (tool === 'zotero_retrieve' || tool === 'zotero_search_parsed') {
            const read = retrieveMetaOf(meta);
            if (read.kind === 'fulltext') {
                const { item, sourceLabel, attachmentRef, start, end, artifact } = read.fulltextRead;
                const text = typeof meta['researchPreview'] === 'string' ? meta['researchPreview'] : undefined;
                rows.push({
                    kind: 'fulltext',
                    ref: item?.ref ?? attachmentRef ?? sourceLabel,
                    title: item?.title?.slice(0, 500),
                    text,
                    attachmentRef,
                    start,
                    end,
                    truncated: text === undefined || text.length < end - start,
                    fingerprint: artifact?.fingerprint,
                    artifactId: artifact?.artifactId,
                    previewEnd: text === undefined ? undefined : start + text.length,
                });
            }
            for (const entry of evidenceItemsOf(meta) ?? []) {
                rows.push({
                    kind: entry.source,
                    ref: entry.sourceRef,
                    text: entry.preview,
                    truncated: entry.previewTruncated,
                    attachmentRef: entry.attachmentRef,
                    pageLabel: entry.pageLabel,
                    position: entry.position,
                    start: entry.start,
                    end: entry.end,
                    fingerprint: entry.artifact?.fingerprint,
                    artifactId: entry.artifact?.artifactId,
                    previewEnd: entry.start === undefined ? undefined : entry.start + entry.preview.length,
                });
            }
        }
        else if (tool === 'zotero_search') {
            for (const row of searchMetaOf(meta).rows ?? []) {
                rows.push({ kind: 'metadata', ref: row.ref, text: row.title.slice(0, 4000) });
            }
        }
        else if (tool === 'zotero_get') {
            const { title } = getMetaOf(meta);
            const ref = typeof meta['ref'] === 'string' ? meta['ref'] : block.args.text('ref');
            if (ref !== undefined) {
                if (title !== null)
                    rows.push({ kind: 'metadata', ref, text: title.slice(0, 4000) });
                const abstract = asRecord(meta['researchAbstract']);
                if (typeof abstract?.['text'] === 'string' && abstract['text'])
                    rows.push({
                        kind: 'abstract',
                        ref,
                        text: abstract['text'],
                        truncated: abstract['truncated'],
                    });
            }
        }
        else if (tool === 'zotero_get_batch') {
            for (const [ref, row] of getBatchMetaOf(meta, []).rows ?? [])
                if (row.status === 'ok')
                    rows.push({ kind: 'metadata', ref, text: row.title?.slice(0, 4000) });
        }
        else if (tool === 'zotero_match_references') {
            for (const row of matchReferencesMetaOf(meta).items ?? [])
                for (const candidate of [...row.selected, ...row.candidates])
                    rows.push({
                        kind: 'metadata',
                        ref: candidate.ref,
                        text: candidate.title.slice(0, 4000),
                        identityStatus: row.status,
                    });
        }
        else if (tool === 'zotero_resolve_ambiguity' &&
            meta['kind'] === 'references' &&
            Array.isArray(meta['items'])) {
            for (const raw of meta['items']) {
                const item = asRecord(raw);
                if (item?.status === 'selected' &&
                    item.selection === 'user' &&
                    typeof item.ref === 'string')
                    rows.push({ kind: 'metadata', ref: item.ref, identityStatus: 'user-designated' });
            }
        }
        else if (scholarlyTools.has(tool) && Array.isArray(meta['researchSources'])) {
            rows.push(...meta['researchSources'].slice(0, RESEARCH_MAX_ROWS));
        }
        if (rows.length === 0)
            return;
        this.absorbedCalls.add(callId);
        for (const [at, row] of rows.entries()) {
            const sourceRow = asRecord(row);
            const attachmentRef = sourceRow?.['attachmentRef'];
            const ref = sourceRow?.['ref'];
            const originSessionId = event?.sessionId ??
                receipt?.['sessionId'] ??
                (block.location?.inherited ? undefined : this.sessionId);
            const parsed = researchSource.safeParse({
                ...sourceRow,
                id: `${callId}:${at}`,
                callId,
                ...(typeof originSessionId === 'string' ? { originSessionId } : {}),
                ...(event === undefined ? {} : { event }),
                ...(block.name === 'job_output' &&
                    this.backgroundAcks.get(callId)?.event && {
                    producerEvent: this.backgroundAcks.get(callId)?.event,
                }),
                originTool: tool,
                ...(typeof attachmentRef === 'string' || typeof ref === 'string'
                    ? {
                        serverId: serverIdOf(typeof attachmentRef === 'string' ? attachmentRef : ref),
                    }
                    : {}),
                observedAt: block.time,
            });
            if (parsed.success) {
                this.addSource(parsed.data, block.location?.inherited ? null : this.sessionId);
                if (parsed.data.originSessionId !== undefined)
                    this.rememberSourceAlias(parsed.data.id, sourceIdFor(parsed.data.originSessionId, parsed.data.id));
            }
        }
        this.revision++;
    }
    history(id) {
        return this.historyPage(id, 0, Number.MAX_SAFE_INTEGER).items;
    }
    historyPage(id, offset, limit) {
        const artifact = this.artifacts.get(id);
        const total = artifact?.revisionOrder.length ?? 0;
        const start = Math.max(0, total - offset - limit);
        const end = Math.max(0, total - offset);
        const items = [];
        if (artifact !== undefined) {
            for (let at = end - 1; at >= start; at -= 1) {
                const snapshot = artifact.revisions.get(artifact.revisionOrder[at]);
                const { commit, seq } = snapshot;
                items.push({
                    revision: commit.revision,
                    parents: commit.parents,
                    status: commit.status,
                    gaps: commit.gaps,
                    seq,
                    ...(snapshot.origin === undefined ? {} : { origin: snapshot.origin }),
                });
            }
        }
        return { items, total };
    }
    isCurrentInput(input) {
        const original = this.get(input.artifactId, input.revision);
        const latest = this.get(input.artifactId);
        return (original !== undefined &&
            latest !== undefined &&
            !this.stale(latest) &&
            this.sameInput(input, original, latest));
    }
    validateRows(value, gate, sop) {
        return validateResearchRows(value, this.rowsFor(value), this, gate, sop);
    }
    get(id, revision) {
        const artifact = this.artifacts.get(id);
        if (artifact === undefined)
            return undefined;
        const selected = revision ?? (artifact.heads.size === 1 ? [...artifact.heads][0] : undefined);
        return selected === undefined ? undefined : artifact.revisions.get(selected);
    }
    heads(id) {
        return [...(this.artifacts.get(id)?.heads ?? [])].sort();
    }
    rowsFor(value) {
        const rows = new Map();
        for (const parent of [...value.parents].sort()) {
            for (const [id, row] of this.get(value.artifactId, parent)?.rows ?? [])
                rows.set(id, row);
        }
        for (const change of value.changes) {
            if (change.op === 'upsert')
                rows.set(change.rowId, change.row);
            else
                rows.delete(change.rowId);
        }
        return rows;
    }
    validate(value, replay = false) {
        const heads = this.heads(value.artifactId);
        if (new Set(value.parents).size !== value.parents.length)
            return 'Duplicate parent revisions.';
        if (heads.length > 0 && value.parents.length === 0 && !replay)
            return 'Supply the current parent revision.';
        if (heads.length > 1 &&
            !replay &&
            JSON.stringify([...value.parents].sort()) !== JSON.stringify(heads)) {
            return 'Resolve the conflict using every current head as a parent.';
        }
        if (heads.length === 1 &&
            !replay &&
            (value.parents.length !== 1 || value.parents[0] !== heads[0]))
            return 'The parent revision changed.';
        if (heads.length === 0 && value.parents.length !== 0)
            return 'Unknown parent revision.';
        const existing = this.artifacts.get(value.artifactId)?.revisions.values().next().value;
        if (existing !== undefined && existing.commit.kind !== value.kind)
            return 'Artifact kind cannot change.';
        if (!replay && existing !== undefined && existing.commit.stage !== value.stage)
            return 'Artifact stage cannot change.';
        const inputIds = new Set();
        const resolved = new Set(value.changes.map(({ rowId }) => rowId));
        if (resolved.size !== value.changes.length)
            return 'Each row may change only once per commit.';
        const parentRows = value.parents.map((id) => this.get(value.artifactId, id)?.rows);
        if (parentRows.includes(undefined))
            return 'Unknown parent revision.';
        if (parentRows.length > 1) {
            const rowIds = new Set(parentRows.flatMap((rows) => [...(rows?.keys() ?? [])]));
            for (const id of rowIds) {
                if (!resolved.has(id) &&
                    new Set(parentRows.map((rows) => JSON.stringify(rows?.get(id)))).size > 1) {
                    return `Resolve conflicting row ${id} explicitly.`;
                }
            }
        }
        for (const input of value.inputs) {
            if (!replay &&
                (inputIds.has(input.artifactId) ||
                    (input.rowIds &&
                        (input.rowIds.length === 0 || new Set(input.rowIds).size !== input.rowIds.length))))
                return 'Use unique artifact inputs and nonempty unique row selections.';
            inputIds.add(input.artifactId);
            if (input.artifactId === value.artifactId)
                return 'Express prior versions through parents.';
            const upstream = this.get(input.artifactId, input.revision);
            if (upstream === undefined || input.rowIds?.some((id) => !upstream.rows.has(id))) {
                return 'An upstream revision or row is unavailable in this session.';
            }
            if (!replay && !this.isCurrentInput(input))
                return 'An upstream revision is stale or conflicted. Inspect current heads.';
        }
        for (const change of value.changes) {
            if (change.op !== 'upsert')
                continue;
            const seenLinks = new Set();
            for (const link of change.row.sources ?? []) {
                if (!replay && seenLinks.has(link.sourceId))
                    return 'Each row may use a source ID only once.';
                seenLinks.add(link.sourceId);
                const source = this.source(link.sourceId);
                if (source === undefined)
                    return `Unknown local source ${link.sourceId}.`;
                if (link.quote !== undefined &&
                    (source.kind === 'metadata' ||
                        source.kind === 'citation' ||
                        source.kind === 'check' ||
                        !source.text?.includes(link.quote)))
                    return `Quote is outside the observed text of ${link.sourceId}.`;
            }
        }
        const rows = this.rowsFor(value);
        if (value.status === 'complete' && rows.size === 0)
            return 'Complete artifacts require output rows.';
        if (value.status === 'partial' && (rows.size === 0 || value.gaps.length === 0))
            return 'Partial artifacts require output rows and gaps.';
        if (value.status === 'skipped' &&
            value.gaps.length === 0 &&
            (value.inputs.length === 0 || !replay))
            return 'A skipped stage requires a substitute or reason.';
        if (!replay &&
            (value.status === 'blocked' || value.status === 'waiting-user') &&
            value.gaps.length === 0)
            return 'A blocked or waiting stage requires a reason.';
        if (!replay)
            return this.validateRows(value);
        return undefined;
    }
    noteUnsupported(value, origin) {
        const record = asRecord(value);
        const id = typeof record?.['artifactId'] === 'string' ? record['artifactId'] : undefined;
        if (id === undefined || this.artifacts.has(id) || this.unsupported.has(id))
            return;
        const kind = researchKind.safeParse(record?.['kind']);
        const stage = typeof record?.['stage'] === 'string' && record['stage'].length > 0
            ? record['stage']
            : undefined;
        if (!kind.success || stage === undefined)
            return;
        this.unsupported.set(id, { kind: kind.data, stage, origin });
        this.unsupportedOrder.push(id);
        this.revision++;
    }
    add(commit, seq, origin) {
        // Reject a persisted record outside the current version at restore time.
        if (commit.version !== 2) {
            this.noteUnsupported(commit, origin);
            return;
        }
        if (this.get(commit.artifactId, commit.revision) || this.validate(commit, true) !== undefined)
            return;
        if (this.unsupported.delete(commit.artifactId)) {
            const position = this.unsupportedOrder.indexOf(commit.artifactId);
            if (position !== -1)
                this.unsupportedOrder.splice(position, 1);
        }
        const current = this.artifacts.get(commit.artifactId);
        const artifact = current ?? {
            heads: new Set(),
            revisions: new Map(),
            revisionOrder: [],
        };
        artifact.revisions.set(commit.revision, { commit, rows: this.rowsFor(commit), seq, origin });
        artifact.revisionOrder.push(commit.revision);
        if (current === undefined)
            this.artifactOrder.push(commit.artifactId);
        for (const parent of commit.parents)
            artifact.heads.delete(parent);
        artifact.heads.add(commit.revision);
        this.artifacts.set(commit.artifactId, artifact);
        this.revision++;
    }
    stale(snapshot, visited = new Map()) {
        const key = snapshot.commit.revision;
        const cached = visited.get(key);
        if (cached !== undefined)
            return cached;
        // A snapshot is stale when an input has changed since its recorded
        // revision.
        visited.set(key, true);
        const stale = snapshot.commit.inputs.some((input) => {
            const original = this.get(input.artifactId, input.revision);
            const latest = this.get(input.artifactId);
            if (latest === undefined || original === undefined || this.stale(latest, visited))
                return true;
            return !this.sameInput(input, original, latest);
        });
        visited.set(key, stale);
        return stale;
    }
    sameInput(input, original, latest) {
        return (latest === original ||
            Boolean(input.rowIds?.every((id) => JSON.stringify(original.rows.get(id)) === JSON.stringify(latest.rows.get(id)))));
    }
    summaries() {
        return this.summaryPage(0, Number.MAX_SAFE_INTEGER).items;
    }
    summaryPage(offset, limit) {
        const visited = new Map();
        const order = [...this.artifactOrder, ...this.unsupportedOrder];
        const items = order.slice(offset, offset + limit).flatMap((id) => {
            const summary = this.summary(id, visited);
            return summary === undefined ? [] : [summary];
        });
        return { items, total: order.length };
    }
    summary(id, visited = new Map()) {
        const artifact = this.artifacts.get(id);
        if (artifact === undefined) {
            const unsupported = this.unsupported.get(id);
            if (unsupported === undefined)
                return undefined;
            return {
                id,
                kind: unsupported.kind,
                stage: unsupported.stage,
                heads: [],
                rowCount: 0,
                status: 'needs-review',
                ...(unsupported.origin && { originSessionId: unsupported.origin.sessionId }),
                ...(this.scopes.get(id) === undefined ? {} : { scope: this.scopes.get(id) }),
            };
        }
        const heads = [...artifact.heads].sort();
        const snapshot = artifact.revisions.get(heads[0]);
        const { commit, rows } = snapshot;
        const headOrigins = heads.flatMap((revision) => {
            const origin = artifact.revisions.get(revision)?.origin;
            return origin === undefined ? [] : [{ revision, origin }];
        });
        return {
            id,
            kind: commit.kind,
            stage: commit.stage,
            heads,
            rowCount: rows.size,
            ...(this.scopes.get(id) === undefined ? {} : { scope: this.scopes.get(id) }),
            ...(headOrigins.length === 0 ? {} : { headOrigins }),
            ...(heads.length === 1 && snapshot.origin
                ? { originSessionId: snapshot.origin.sessionId }
                : {}),
            status: heads.length > 1
                ? 'conflict'
                : this.stale(snapshot, visited)
                    ? 'needs-review'
                    : commit.status,
        };
    }
}
//# sourceMappingURL=research-index.js.map