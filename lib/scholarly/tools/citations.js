/**
 * The `scholarly_citations` tool: follows a paper's citation network (cites, references, related works).
 */
import { defineZoteroTool as defineTool, withLiveToolDescription } from '../../define-tool.js';
import { formatPaperItem, fuseRankedLists } from '../fusion.js';
import { openAlexIdOf, parsePaperIdentifier } from '../fulltext/resolve.js';
import { lookupOpenAlex, openalexLinkedWorks } from '../sources/openalex.js';
import { annotateWithLibraryStatus } from '../zotero-link.js';
import { invalidArgs } from '../../errors.js';
import { abortError } from '../../abort-error.js';
import { allSourcesFailedText, failureTextOf, isLocalAddressRejection } from './failure.js';
import { SCHOLARLY_TEXT_OUTPUT_DESCRIPTOR, toCleanJsonRecords, } from './common.js';
export function createScholarlyCitationsTool(host) {
    const definition = defineTool({
        name: 'scholarly_citations',
        description: "Follow a paper's citation network: find papers that cite it (citations), " +
            'papers it cites (references), or similar related papers (related). Results can include local library matches when Zotero is mounted.',
        parameters: {
            id: {
                type: 'string',
                required: true,
                description: 'DOI (e.g. 10.1038/nature1234), arXiv ID, or PMID.',
            },
            direction: {
                type: 'string',
                required: true,
                enum: ['citations', 'references', 'related'],
                description: 'citations = papers citing this work; references = bibliography list; related = similar papers.',
            },
            limit: {
                type: 'integer',
                default: 10,
                description: 'Maximum papers to return (default 10).',
            },
        },
        output: SCHOLARLY_TEXT_OUTPUT_DESCRIPTOR,
        isConcurrencySafe: () => true,
        timeoutMs: 60_000,
        async execute(args, exec) {
            const raw = args.id.trim();
            const parsedId = parsePaperIdentifier(raw);
            const openAlexLookupId = parsedId ? openAlexIdOf(parsedId) : undefined;
            if (!openAlexLookupId) {
                invalidArgs('Please provide a valid DOI, an arXiv ID, or a PMID.');
            }
            const limit = Math.min(host.maxResults(), Math.max(1, args.limit ?? Math.min(10, host.maxResults())));
            const keys = await host.keys();
            try {
                const work = await lookupOpenAlex(openAlexLookupId, host.http, keys, exec.signal);
                if (!work?.openalex) {
                    return {
                        text: `OpenAlex citation index does not recognize identifier "${raw}". Recent preprints may not have citation links yet.`,
                        papers: [],
                        cardFacts: { returned: 0, direction: args.direction, anchorStatus: 'unrecognized' },
                    };
                }
                const relation = args.direction === 'citations'
                    ? 'cites'
                    : args.direction === 'references'
                        ? 'cited_by'
                        : 'related_to';
                const { papers, total } = await openalexLinkedWorks(work.openalex, relation, limit, host.http, keys, exec.signal);
                const relDesc = args.direction === 'citations'
                    ? 'cite'
                    : args.direction === 'references'
                        ? 'are referenced by'
                        : 'are related to';
                if (papers.length === 0) {
                    return {
                        text: `No papers found that ${relDesc} "${work.title}" in OpenAlex.`,
                        papers: [],
                        cardFacts: {
                            returned: 0,
                            direction: args.direction,
                            anchorStatus: 'found',
                            order: args.direction === 'related' ? 'index' : 'cited-by-count',
                            ...(total === undefined ? {} : { total }),
                        },
                        anchor: toCleanJsonRecords([work])[0],
                    };
                }
                const fused = fuseRankedLists([{ sourceId: 'openalex', papers }]);
                const { notice: libraryNotice } = await annotateWithLibraryStatus(fused, host.zoteroService?.(), exec.signal);
                const countDesc = total !== undefined && total > fused.length
                    ? `${total} total papers ${relDesc} "${work.title}"; showing top ${fused.length} most cited:`
                    : `${fused.length} papers ${relDesc} "${work.title}":`;
                const lines = fused.map((p, idx) => formatPaperItem(p, idx + 1, 200)).join('\n\n');
                return {
                    text: `${countDesc}\n\n${lines}${libraryNotice}`,
                    papers: toCleanJsonRecords(fused),
                    cardFacts: {
                        returned: fused.length,
                        direction: args.direction,
                        anchorStatus: 'found',
                        order: args.direction === 'related' ? 'index' : 'cited-by-count',
                        ...(total === undefined ? {} : { total }),
                    },
                    anchor: toCleanJsonRecords([work])[0],
                    citations: fused.map((paper) => ({
                        ref: raw,
                        targetRef: paper.doi ?? paper.openalex ?? paper.title,
                        direction: args.direction,
                    })),
                };
            }
            catch (error) {
                if (exec.signal.aborted)
                    throw exec.signal.reason ?? abortError(exec.signal, error);
                const issues = [`OpenAlex (${failureTextOf(error)})`];
                return {
                    text: allSourcesFailedText('this identifier', raw, issues, isLocalAddressRejection(error)),
                    papers: [],
                    issues,
                    cardFacts: { returned: 0, direction: args.direction, anchorStatus: 'failed' },
                };
            }
        },
        presentCall: (args) => {
            const dir = args.direction;
            const id = String(args.id ?? '');
            const title = dir === 'references'
                ? 'Get paper references'
                : dir === 'related'
                    ? 'Get related papers'
                    : 'Get citing papers';
            return { card: 'generic', title, rawInput: id, kind: 'search' };
        },
    });
    return withLiveToolDescription(definition, () => `limit is clamped to 1–${host.maxResults()}.`);
}
//# sourceMappingURL=citations.js.map