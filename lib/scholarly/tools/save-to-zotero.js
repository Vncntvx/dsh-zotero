import { defineZoteroTool as defineTool } from '../../define-tool.js';
import { SCHOLARLY_SAVE_TOOL_NAME } from '../../constants.js';
import { requireCreatableItemType, normalizeCreator } from '../../write-item-rules.js';
import { WRITE_PLAN_LIBRARY_LINE } from '../../write-approval.js';
import { planValue, planBlock, WRITE_AUTHORIZATION_PLAN_LINE } from '../../write-plan.js';
import { ZoteroError, ZOTERO_CAPABILITY_UNAVAILABLE } from '../../errors.js';
import { COMMITTED_UNVERIFIED_VARIANT, CREATED_ITEM_VARIANT, DECLINED_OUTPUT_SCHEMA, createWritePresentationMeta, libraryVersionLine, presentCreateResultView, renderCommittedUnverified, renderDeclined, } from '../../write-present.js';
const OUTPUT = {
    oneOf: [
        DECLINED_OUTPUT_SCHEMA,
        COMMITTED_UNVERIFIED_VARIANT,
        {
            ...CREATED_ITEM_VARIANT,
            properties: {
                ...CREATED_ITEM_VARIANT.properties,
                papers: {
                    type: 'array',
                    required: true,
                    items: {
                        type: 'object',
                        additionalProperties: false,
                        properties: {
                            ref: { type: 'string', required: true },
                            key: { type: 'string', required: true },
                            title: { type: 'string' },
                            doi: { type: 'string' },
                        },
                    },
                },
            },
        },
    ],
};
const PARAMETERS = {
    itemType: { type: 'string', default: 'journalArticle' },
    title: { type: 'string', required: true },
    authors: { type: 'array', items: { type: 'string' } },
    year: { type: 'integer' },
    doi: { type: 'string' },
    url: { type: 'string' },
    abstract: { type: 'string' },
    publicationTitle: { type: 'string' },
    tags: { type: 'array', items: { type: 'string' } },
    collections: { type: 'array', items: { type: 'string' } },
};
export function renderScholarlySave(_args, value) {
    if (value.kind === 'declined')
        return renderDeclined(value);
    if (value.kind === 'committed-unverified')
        return renderCommittedUnverified(value, 'item', 'created');
    return [
        {
            type: 'text',
            text: [
                `Saved scholarly result to Zotero as ${value.ref} (key ${value.key}; version ${value.version}).`,
                ...value.papers.flatMap((paper) => [
                    ...(paper.title === undefined ? [] : [`Title: ${paper.title}`]),
                    ...(paper.doi === undefined ? [] : [`DOI: ${paper.doi}`]),
                ]),
                `Tags: ${value.tags?.join(', ') || '(none)'}`,
                `Collections: ${value.collections?.join(', ') || '(none)'}`,
                libraryVersionLine(value),
            ].join('\n'),
        },
    ];
}
export function createScholarlySaveToZoteroTool(host) {
    return defineTool({
        name: SCHOLARLY_SAVE_TOOL_NAME,
        description: 'Save one scholarly result into the local Zotero personal library through the normal write approval seam. The local Zotero component and writeEnabled must both be active.',
        parameters: PARAMETERS,
        output: {
            schema: OUTPUT,
            render: renderScholarlySave,
            presentationMeta: (_args, value) => createWritePresentationMeta(value),
        },
        presentResult: (_args, result) => presentCreateResultView('scholarly item', 'created', result),
        isConcurrencySafe: () => false,
        timeoutMs: 120_000,
        async execute(args, exec) {
            const service = host.zoteroService?.();
            // Admission already excludes the tool while writes are off; this guard
            // covers a config flip between step admission and execution, and a
            // provider that exposes the capability without a createItem method.
            if (service === undefined || !service.writeEnabled?.() || service.createItem === undefined)
                throw new ZoteroError('The local Zotero write component is unavailable or disabled.', ZOTERO_CAPABILITY_UNAVAILABLE);
            const itemType = requireCreatableItemType(args.itemType ?? 'journalArticle');
            const creators = (args.authors ?? []).map((name, index) => {
                const pieces = name.trim().split(/\s+/);
                return normalizeCreator({
                    creatorType: 'author',
                    ...(pieces.length > 1
                        ? { firstName: pieces.slice(0, -1).join(' '), lastName: pieces.at(-1) }
                        : { name: pieces[0] ?? '' }),
                }, index);
            });
            const abstract = args.abstract?.trim();
            const request = {
                itemType,
                title: args.title.trim(),
                ...(args.url ? { url: args.url.trim() } : {}),
                ...(args.year ? { date: String(args.year) } : {}),
                ...(args.doi ? { doi: args.doi.trim() } : {}),
                ...(abstract ? { abstractNote: abstract } : {}),
                ...(args.publicationTitle ? { publicationTitle: args.publicationTitle } : {}),
                ...(creators.length ? { creators } : {}),
                ...(args.tags ? { tags: args.tags } : {}),
                ...(args.collections ? { collections: args.collections } : {}),
            };
            const planLines = [
                '**Save scholarly result to Zotero**',
                WRITE_PLAN_LIBRARY_LINE,
                `- Item type: ${planValue(request.itemType)}`,
                `- Title: ${planValue(request.title)}`,
                `- URL: ${request.url === undefined ? '(none)' : planValue(request.url)}`,
                `- Date: ${request.date === undefined ? '(none)' : planValue(request.date)}`,
                `- DOI: ${request.doi === undefined ? '(none)' : planValue(request.doi)}`,
                `- Publication title: ${request.publicationTitle === undefined ? '(none)' : planValue(request.publicationTitle)}`,
                `- Authors: ${creators.map((creator) => planValue(creator.name ?? [creator.firstName, creator.lastName].filter(Boolean).join(' '))).join(', ') || '(none)'}`,
            ];
            if (abstract !== undefined && abstract !== '') {
                planLines.push('- Complete abstract:', planBlock(abstract));
            }
            planLines.push(`- Tags: ${(request.tags ?? []).map(planValue).join(', ') || '(none)'}`, `- Collections: ${(request.collections ?? []).map(planValue).join(', ') || '(none)'}`, WRITE_AUTHORIZATION_PLAN_LINE);
            const result = await service.createItem(request, {
                exec,
                plan: planLines.join('\n'),
            });
            if (result.kind !== 'applied')
                return result;
            return {
                ...result,
                papers: [
                    {
                        ref: result.ref,
                        key: result.key,
                        ...(request.title === undefined ? {} : { title: request.title }),
                        ...(request.doi === undefined ? {} : { doi: request.doi }),
                    },
                ],
            };
        },
        presentCall: (args) => ({
            card: 'generic',
            title: 'Save scholarly result to Zotero',
            rawInput: args.title ?? '',
            kind: 'edit',
        }),
    });
}
//# sourceMappingURL=save-to-zotero.js.map