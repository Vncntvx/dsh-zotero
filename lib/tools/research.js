import { createHash } from 'node:crypto';
import { ToolArgsError, ToolContextUnavailableError } from '@deepseek-ai/dsh-tools';
import { z } from 'zod';
import { estimateContent } from '@deepseek-ai/dsh-token-meter/estimate';
import { isResearchBudgetTool, usageOf } from '../sources/research-budget.js';
import { workflowOf } from '../skills/research-stages.js';
import { defineZoteroTool } from '../define-tool.js';
import { RESEARCH_MAX_BYTES, RESEARCH_MAX_ROWS, RESEARCH_PAGE_SIZE, researchKind, researchSource, researchSubmission, } from '../sources/research-model.js';
import { RESEARCH_DOMAIN_PROFILES, researchGuide, validateResearchStage, } from '../skills/research-workflows.js';
import { validateResearchStages } from '../skills/research-stages.js';
import { resolveResearchLocation } from '../research-store.js';
function stableJson(value) {
    return JSON.stringify(value, (_key, item) => item !== null && typeof item === 'object' && !Array.isArray(item)
        ? Object.fromEntries(Object.entries(item).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)))
        : item);
}
function digest(value) {
    return createHash('sha256').update(stableJson(value)).digest('hex');
}
const fields = {
    target: z.enum(['artifacts', 'sources', 'history']),
    scope: z.enum(['session', 'workspace', 'profile']).optional(),
    cursor: z.string().max(512).optional(),
    limit: z.number().int().min(1).max(RESEARCH_MAX_ROWS).optional(),
};
const request = z.discriminatedUnion('action', [
    z.strictObject({
        action: z.literal('guide'),
        sop: z.string().max(100),
        profile: z.enum(RESEARCH_DOMAIN_PROFILES).optional(),
        kind: researchKind.optional(),
        protocol: z.string().max(256).optional(),
        activate: z.boolean().optional(),
        scope: z.enum(['session', 'workspace', 'profile']).optional(),
    }),
    z.strictObject({
        action: z.literal('list'),
        ...fields,
        kind: researchKind.optional(),
        status: z.string().max(50).optional(),
        stage: z.string().max(256).optional(),
        ref: z.string().max(2048).optional(),
        sourceKind: researchSource.shape.kind.optional(),
        callId: z.string().max(256).optional(),
    }),
    z.strictObject({
        action: z.literal('read'),
        ...fields,
        id: z.string().min(1).max(256),
        revision: z.hash('sha256').optional(),
    }),
    z.strictObject({
        action: z.literal('promote'),
        id: z.string().min(1).max(256),
        revision: z.hash('sha256').optional(),
        sourceScope: z.enum(['session', 'workspace']).optional(),
    }),
    z.strictObject({
        action: z.literal('import'),
        id: z.string().min(1).max(256),
        revision: z.hash('sha256').optional(),
        sourceScope: z.enum(['session', 'workspace', 'profile']).optional(),
    }),
    researchSubmission.extend({
        action: z.literal('record'),
        scope: z.enum(['session', 'workspace', 'profile']).optional(),
    }),
]);
function page(items, fence, cursor, limit) {
    const raw = cursor?.slice(fence.length + 1);
    const offset = raw === undefined ? 0 : Number(raw);
    if (raw !== undefined &&
        (String(offset) !== raw ||
            !Number.isSafeInteger(offset) ||
            offset < 1 ||
            offset >= items.length))
        throw new ToolArgsError([
            'Research cursor is invalid or stale. Start again without the cursor.',
        ]);
    let end = offset;
    let bytes = 0;
    let tokens = 0;
    for (const item of items.slice(offset, offset + limit)) {
        const serialized = JSON.stringify(item);
        bytes += Buffer.byteLength(serialized);
        tokens += estimateContent([{ type: 'text', text: serialized }]);
        if (end > offset && (bytes > 16 * 1024 || tokens > 2500))
            break;
        end++;
    }
    return {
        items: items.slice(offset, end),
        total: items.length,
        ...(end < items.length ? { cursor: `${fence}.${end}` } : {}),
    };
}
function result(data, commit, activation, provenance) {
    const normalize = (value) => z.record(z.string(), z.json()).parse(JSON.parse(JSON.stringify(value)));
    return {
        result: normalize(data),
        ...(commit === undefined ? {} : { commit: normalize(commit) }),
        ...(activation === undefined ? {} : { activation }),
        ...(provenance === undefined ? {} : { provenance: normalize(provenance) }),
    };
}
export function registerResearchTool(ctx, service) {
    ctx.on('tools/pre-execute', async (exec, next) => {
        if (exec.definition === undefined ||
            !isResearchBudgetTool(exec.name) ||
            typeof exec.agent?.session?.snapshotEvents !== 'function')
            return next();
        const { budget } = await service.researchState(exec.agent.session, exec.signal, false);
        if (budget?.admitted[':' + exec.callId] === false)
            return {
                kind: 'deny',
                reason: 'Workflow budget or batch limit reached. Discovery calls require limit <= 8. Reuse observed sources or record partial results and gaps.',
            };
        return next();
    });
    ctx.tools.register(defineZoteroTool({
        name: 'zotero_research',
        description: 'Guide or manage research records.',
        parameters: {
            action: {
                type: 'string',
                required: true,
                enum: ['guide', 'list', 'read', 'record', 'promote', 'import'],
            },
            sop: { type: 'string', description: 'Skill name.' },
            profile: {
                type: 'string',
                enum: RESEARCH_DOMAIN_PROFILES,
                description: 'Overrides the profile saved in the protocol.',
            },
            scope: {
                type: 'string',
                enum: ['session', 'workspace', 'profile'],
                description: 'Read/list scope or record destination.',
            },
            sourceScope: {
                type: 'string',
                enum: ['session', 'workspace', 'profile'],
                description: 'Copy source scope.',
            },
            protocol: { type: 'string', description: 'ResearchQuestion ID.' },
            activate: { type: 'boolean', description: 'Activate protocol.' },
            ref: { type: 'string', description: 'Reference filter.' },
            sourceKind: { type: 'string', description: 'Evidence kind filter.' },
            callId: { type: 'string', description: 'Call filter.' },
            target: {
                type: 'string',
                enum: ['artifacts', 'sources', 'history'],
                description: 'Read/list target.',
            },
            id: { type: 'string', description: 'Artifact/source ID.' },
            revision: { type: 'string', description: 'Exact revision.' },
            kind: {
                type: 'string',
                enum: researchKind.options,
            },
            status: { type: 'string', description: 'Status filter.' },
            cursor: { type: 'string' },
            limit: { type: 'integer', description: 'Page size.' },
            artifactId: { type: 'string' },
            parents: {
                type: 'array',
                items: { type: 'string' },
                description: 'Parent revisions.',
            },
            inputs: {
                type: 'array',
                items: { type: 'object', additionalProperties: true },
                description: 'Upstream artifact inputs.',
            },
            stage: { type: 'string', description: 'Stage name.' },
            changes: {
                type: 'array',
                items: { type: 'object', additionalProperties: true },
                description: 'Row changes.',
            },
            gaps: {
                type: 'array',
                items: { type: 'string' },
                description: 'Open gaps.',
            },
            workflowPlan: {
                type: 'array',
                items: { type: 'object', additionalProperties: true },
                description: 'Custom stage DAG.',
            },
        },
        output: {
            schema: {
                type: 'object',
                additionalProperties: false,
                properties: {
                    result: { type: 'object', required: true, additionalProperties: true },
                    commit: { type: 'object', additionalProperties: true },
                    activation: { type: 'string' },
                    provenance: { type: 'object', additionalProperties: true },
                },
            },
            render: (_args, value) => [{ type: 'text', text: JSON.stringify(value.result) }],
            presentationMeta: (_args, value) => ({
                ...(value.commit === undefined ? {} : { researchCommit: value.commit }),
                ...(value.activation === undefined ? {} : { researchActivation: value.activation }),
                ...(value.provenance === undefined
                    ? {}
                    : {
                        researchScope: value.provenance.scope,
                        researchOriginSessionId: value.provenance.originSessionId,
                    }),
            }),
        },
        async execute(args, exec) {
            if (Buffer.byteLength(JSON.stringify(args)) > RESEARCH_MAX_BYTES)
                throw new ToolArgsError(['Research input exceeds 32 KiB. Split it into smaller batches.']);
            const parsed = request.safeParse(args);
            if (!parsed.success)
                throw new ToolArgsError(parsed.error.issues.map((issue) => `${issue.path.join('.')}: ${issue.message}`));
            const input = parsed.data;
            const session = exec.agent?.session;
            if (input.action === 'guide' && input.protocol === undefined) {
                if (input.activate)
                    throw new ToolArgsError(['Activation requires a protocol.']);
                return result(researchGuide(input.sop, input.profile, input.kind, undefined, undefined, {
                    components: [
                        ...(ctx.get('scholarly') ? ['scholarly'] : []),
                        ...(ctx.get('enrichment') ? ['enrichment'] : []),
                    ],
                    writeEnabled: ctx.zotero.writeSurfaceEnabled(),
                }));
            }
            if (typeof session?.snapshotEvents !== 'function')
                throw new ToolContextUnavailableError('Research handoff requires an owning session.');
            const { index: sessionIndex, budget } = await service.researchState(session, exec.signal);
            exec.signal.throwIfAborted();
            const sessionId = String(session.header.id);
            const indexFor = async (scope) => {
                if (scope === 'session')
                    return sessionIndex;
                const location = await resolveResearchLocation(ctx, session, scope);
                const index = await service.researchStore.load(scope, location.id);
                index.mergeObservations(sessionIndex);
                return index;
            };
            if (input.action === 'guide') {
                const protocol = input.protocol;
                if (input.activate && (!budget?.turn || (budget.active && budget.active !== protocol)))
                    throw new ToolArgsError([
                        'Activation requires a running turn with no other active protocol.',
                    ]);
                const scope = input.scope ?? 'session';
                const index = await indexFor(scope);
                return result({
                    ...researchGuide(input.sop, input.profile, input.kind, index, protocol, {
                        components: [
                            ...(ctx.get('scholarly') ? ['scholarly'] : []),
                            ...(ctx.get('enrichment') ? ['enrichment'] : []),
                        ],
                        writeEnabled: ctx.zotero.writeSurfaceEnabled(),
                    }),
                    usage: usageOf(budget, protocol),
                }, undefined, input.activate ? protocol : undefined, { scope, originSessionId: sessionId });
            }
            if (input.action === 'record') {
                const { action: _action, scope: requestedScope, ...data } = input;
                if (requestedScope === 'profile')
                    throw new ToolArgsError(['Profile artifacts require the explicit promote action.']);
                const priorPlan = data.parents
                    .map((revision) => sessionIndex.get(data.artifactId, revision)?.commit.workflowPlan)
                    .find((plan) => plan !== undefined);
                const submission = {
                    ...data,
                    ...(data.workflowPlan === undefined && priorPlan ? { workflowPlan: priorPlan } : {}),
                    parents: [...data.parents].sort(),
                    inputs: data.inputs
                        .map((input) => ({
                        ...input,
                        ...(input.rowIds && { rowIds: [...input.rowIds].sort() }),
                    }))
                        .sort((a, b) => a.artifactId.localeCompare(b.artifactId, 'en')),
                    gaps: [...new Set(data.gaps)].sort(),
                    changes: [...data.changes].sort((a, b) => a.rowId < b.rowId ? -1 : a.rowId > b.rowId ? 1 : 0),
                };
                let commit = {
                    ...submission,
                    version: 2,
                    revision: digest({ ...submission, version: 2 }),
                };
                const protocolId = commit.stage.includes('/') ? commit.stage.split('/', 1)[0] : undefined;
                const protocolRow = submission.changes.find(({ rowId }) => rowId === 'protocol');
                const protocolWorkflow = protocolId
                    ? sessionIndex.get(protocolId)?.rows.get('protocol')?.fields['workflow']
                    : protocolRow?.op === 'upsert'
                        ? protocolRow.row.fields['workflow']
                        : undefined;
                const composite = workflowOf(protocolWorkflow) !== undefined ||
                    protocolWorkflow === 'custom' ||
                    commit.stage.includes('/') ||
                    commit.workflowPlan !== undefined;
                const scope = requestedScope ?? (composite ? 'workspace' : 'session');
                const index = await indexFor(scope);
                if (commit.kind === 'ResearchQuestion' && commit.workflowPlan === undefined) {
                    const inheritedPlan = commit.parents
                        .map((revision) => index.get(commit.artifactId, revision)?.commit.workflowPlan)
                        .find((plan) => plan !== undefined);
                    if (inheritedPlan !== undefined) {
                        const next = { ...submission, workflowPlan: inheritedPlan };
                        commit = { ...next, version: 2, revision: digest({ ...next, version: 2 }) };
                    }
                }
                if (scope === 'workspace' &&
                    protocolId !== undefined &&
                    index.get(protocolId) === undefined &&
                    sessionIndex.get(protocolId) !== undefined) {
                    const location = await resolveResearchLocation(ctx, session, 'workspace');
                    await service.researchStore.copyArtifact('workspace', location.id, sessionId, protocolId, undefined, sessionIndex);
                    const refreshed = await service.researchStore.load('workspace', location.id);
                    refreshed.mergeObservations(sessionIndex);
                    index.mergeArtifacts(refreshed, 'workspace');
                }
                const declaredWorkflow = protocolRow?.op === 'upsert'
                    ? protocolRow.row.fields['workflow']
                    : commit.parents
                        .map((revision) => index.get(commit.artifactId, revision)?.rows.get('protocol')?.fields['workflow'])
                        .find((workflow) => workflow !== undefined);
                if ((commit.workflowPlan !== undefined &&
                    (commit.kind !== 'ResearchQuestion' || declaredWorkflow !== 'custom')) ||
                    (commit.kind === 'ResearchQuestion' &&
                        declaredWorkflow === 'custom' &&
                        commit.workflowPlan === undefined))
                    throw new ToolArgsError([
                        'A workflowPlan is valid only on a custom ResearchQuestion protocol.',
                    ]);
                if (index.get(commit.artifactId, commit.revision) === undefined) {
                    const row = commit.changes.find(({ rowId }) => rowId === 'protocol');
                    if (commit.kind === 'ResearchQuestion' &&
                        row?.op === 'upsert' &&
                        row.row.fields['workflow'] !== undefined) {
                        const { workflow, question, scope, searchLimit, readLimit } = row.row.fields;
                        if (!(workflowOf(workflow) || (workflow === 'custom' && commit.workflowPlan)) ||
                            typeof question !== 'string' ||
                            !question.trim() ||
                            typeof scope !== 'string' ||
                            !scope.trim() ||
                            (searchLimit !== undefined &&
                                (typeof searchLimit !== 'number' ||
                                    !Number.isInteger(searchLimit) ||
                                    searchLimit < 1 ||
                                    searchLimit > 100)) ||
                            (readLimit !== undefined &&
                                (typeof readLimit !== 'number' ||
                                    !Number.isInteger(readLimit) ||
                                    readLimit < 1 ||
                                    readLimit > 500)))
                            throw new ToolArgsError([
                                'Protocol requires a known workflow, question, scope and valid optional limits.',
                            ]);
                        if (workflow === 'custom' && commit.workflowPlan) {
                            try {
                                validateResearchStages('custom', commit.workflowPlan);
                            }
                            catch (error) {
                                throw new ToolArgsError([
                                    error instanceof Error ? error.message : 'Invalid custom workflow plan.',
                                ]);
                            }
                        }
                    }
                    const error = index.validate(commit) ?? validateResearchStage(commit, index);
                    if (error !== undefined)
                        throw new ToolArgsError([error]);
                }
                if (scope !== 'session') {
                    const location = await resolveResearchLocation(ctx, session, scope);
                    await service.researchStore.save(scope, location.id, sessionId, commit, index);
                }
                return result({
                    id: commit.artifactId,
                    revision: commit.revision,
                    accepted: commit.changes.length,
                    gaps: commit.gaps,
                }, commit, undefined, { scope, originSessionId: sessionId });
            }
            if (input.action === 'promote' || input.action === 'import') {
                const sourceScope = input.sourceScope ?? (input.action === 'promote' ? 'session' : 'profile');
                const sourceIndex = await indexFor(sourceScope);
                const targetScope = input.action === 'promote' ? 'profile' : 'workspace';
                const targetLocation = await resolveResearchLocation(ctx, session, targetScope);
                const commit = await service.researchStore.copyArtifact(targetScope, targetLocation.id, sessionId, input.id, input.revision, sourceIndex);
                return result({
                    status: 'copied',
                    id: commit.artifactId,
                    revision: commit.revision,
                    sourceScope,
                    scope: targetScope,
                }, undefined, undefined, { scope: targetScope, originSessionId: sessionId });
            }
            if (input.action === 'list' &&
                (input.target === 'history' ||
                    (input.target === 'artifacts' && (input.ref || input.callId || input.sourceKind)) ||
                    (input.target === 'sources' && (input.kind || input.stage || input.status))))
                throw new ToolArgsError(['Choose filters for the requested list target.']);
            if ((input.action === 'read' && input.target === 'history' && input.revision !== undefined) ||
                (input.action === 'read' &&
                    input.target === 'sources' &&
                    (input.revision !== undefined ||
                        input.limit !== undefined ||
                        input.cursor !== undefined)))
                throw new ToolArgsError(['These options do not apply to the requested read target.']);
            const scope = input.scope ?? 'session';
            const index = await indexFor(scope);
            const location = await resolveResearchLocation(ctx, session, scope);
            const { cursor, ...shape } = input;
            const fence = digest([location, index.revision, shape]);
            if (cursor !== undefined && !cursor.startsWith(`${fence}.`))
                throw new ToolArgsError([
                    'Research cursor is invalid or stale. Start again without the cursor.',
                ]);
            const limit = input.limit ?? RESEARCH_PAGE_SIZE;
            if (input.action === 'list') {
                const rows = input.target === 'sources'
                    ? [...index.sources.values()]
                        .filter((source) => (!input.ref || source.ref === input.ref) &&
                        (!input.sourceKind || source.kind === input.sourceKind) &&
                        (!input.callId || source.callId === input.callId))
                        .map(({ text: _text, legacyId: _legacyId, ...summary }) => summary)
                    : index
                        .summaries()
                        .filter((entry) => (!input.kind || entry.kind === input.kind) &&
                        (!input.status || entry.status === input.status) &&
                        (!input.stage || entry.stage === input.stage));
                return result(page(rows, fence, cursor, limit));
            }
            if (input.target === 'history')
                return result(page(index.history(input.id), fence, cursor, limit));
            if (input.target === 'sources') {
                const source = index.source(input.id, sessionId);
                return result(source === undefined
                    ? { status: 'not-found' }
                    : {
                        source,
                        locationStatus: source.text !== undefined &&
                            source.kind !== 'metadata' &&
                            source.kind !== 'check' &&
                            source.kind !== 'citation'
                            ? 'observed'
                            : 'metadata-only',
                    });
            }
            const hit = index.get(input.id, input.revision);
            if (hit === undefined) {
                const heads = index.heads(input.id);
                return result({
                    status: !input.revision && heads.length > 1 ? 'conflict' : 'not-found',
                    heads,
                });
            }
            const { changes: _changes, ...header } = hit.commit;
            return result({
                artifact: header,
                ...page([...hit.rows].map(([rowId, row]) => ({ rowId, ...row })), fence, cursor, limit),
            });
        },
    }));
}
//# sourceMappingURL=research.js.map