import { batchMetadata, EXAMPLE_DOI, EXAMPLE_READ_OUTLINE_ARGS, EXAMPLE_REF, EXAMPLE_TITLE, EXAMPLE_VERIFY_ARGS, } from './definition.js';
export const manuscriptReferenceAudit = {
    name: 'zotero-manuscript-reference-audit',
    component: 'core',
    description: 'Deliver a claim-to-citation audit for a supplied draft or reference list, including identity and passage-level support. Use for manuscript-linked citations; use zotero-publication-integrity for a standalone publication-status concern.',
    whenToUse: 'Use when the supplied draft or reference list defines the items to check. For a fixed corpus comparison without draft claims use zotero-evidence-synthesis.',
    phases: [
        {
            name: 'Inventory',
            instruction: 'Assign stable claim IDs and reference inputId values from supplied text. Separate missing bibliography entries, unused entries, citation-key identity and semantic support. Freeze this input set; do not discover new topic papers.',
        },
        {
            name: 'Reconcile identity',
            instruction: 'Use zotero_match_references with includeFieldDiff:true, at most 50 per batch. DOI or title is required; a bare BibTeX key is insufficient. Use zotero_get_batch for unique matched refs. Use zotero_resolve_ambiguity if available for identities that block the requested work. Join by inputId and distinguish a user-designated ref or citation key from a verified match. Leave skipped, stale or unavailable decisions unresolved.',
        },
        {
            name: 'Audit support',
            instruction: 'Group claims sharing a reference and reuse located evidence. For a long draft, audit independent sections in batches keyed by claim ID. For each unique claim/ref question use zotero_retrieve for up to 4 passages with one reformulation. If Scholarly is available, use scholarly_read outline then query for an external copy. Evaluate claim strength, population, metric and caveats; classify supported, partially supported, contradicted or not assessable. Registry metadata establishes identity; evaluate support against the passage.',
        },
        {
            name: 'Report discrepancies',
            instruction: 'Optional registry verification is batched at 40 references; official citation formatting at 30 IDs. Local export batches at 50 same-library refs; distinguish citationKey from translator exportKey. Finish when every input has an outcome, including unresolved. Suggest precise claim/citation corrections as text, without modifying manuscript or library.',
        },
    ],
    recipes: [
        batchMetadata,
        {
            tool: 'zotero_match_references',
            args: {
                references: [
                    {
                        inputId: 'ref-1',
                        bibKey: 'example2024',
                        doi: EXAMPLE_DOI,
                        title: EXAMPLE_TITLE,
                    },
                ],
                includeFieldDiff: true,
            },
            purpose: 'Batch identity and field-diff audit',
        },
        {
            tool: 'zotero_resolve_ambiguity',
            args: {
                kind: 'references',
                references: [{ inputId: 'ref-1', title: EXAMPLE_TITLE }],
            },
            requires: 'Blocking identity ambiguity',
            purpose: 'Review candidate references before continuing',
        },
        {
            tool: 'zotero_retrieve',
            args: {
                mode: 'evidence',
                ref: EXAMPLE_REF,
                query: 'the specific draft claim and its limitation',
                sources: ['annotation', 'fulltext'],
                passages: 4,
            },
            purpose: 'Test one claim against located passages',
        },
        {
            tool: 'scholarly_read',
            args: EXAMPLE_READ_OUTLINE_ARGS,
            requires: 'Scholarly available and external copy needed',
            purpose: 'Locate external sections',
        },
        {
            tool: 'scholarly_read',
            args: {
                id: EXAMPLE_DOI,
                query: 'the specific draft claim and its limitation',
                passages: 4,
            },
            requires: 'Scholarly available; outline inspected first',
            purpose: 'Extract external support',
        },
        {
            tool: 'scholarly_verify',
            args: EXAMPLE_VERIFY_ARGS,
            requires: 'Scholarly available; registry identity check needed',
            purpose: 'Batch reference accuracy check, maximum 40',
        },
        {
            tool: 'scholarly_cite',
            args: { ids: [EXAMPLE_DOI], format: 'csljson' },
            requires: 'Scholarly available; official formatting requested',
            purpose: 'Official citation data, maximum 30',
        },
        {
            tool: 'zotero_export',
            args: { refs: [EXAMPLE_REF], format: 'bibtex' },
            purpose: 'Check translator exportKey separately from local citationKey',
        },
    ],
    failureModes: [
        'Only citation keys supplied: ask for bibliography metadata once, then mark missing fingerprints; never guess refs.',
        'Conflicting citekey or multiple matches: do not select, overwrite or rename keys automatically.',
        'UNVERIFIED registry result or missing fulltext: preserve unknown status; no fabricated-paper accusation or unsupported verdict.',
    ],
    output: 'Claim ID → supplied citation → selected ref/ID → evidence/locator → support verdict → suggested correction; separate bibliography differences, key conflicts and coverage. Preserve user text.',
};
//# sourceMappingURL=manuscript-reference-audit.js.map