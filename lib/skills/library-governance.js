import { batchMetadata, EXAMPLE_REF } from './definition.js';
export const libraryGovernance = {
    name: 'zotero-library-governance',
    component: 'core',
    description: 'Deliver a scoped audit and, when requested and approved, reconciled changes to existing Zotero holdings. Use for library records, tags, or collections; use zotero-literature-intake for user-selected outside works.',
    whenToUse: 'For existing records only. Route new publications to zotero-literature-intake.',
    phases: [
        {
            name: 'Bound the audit',
            instruction: 'Record library, scope and defect criteria. Browse collections/tags; use observed refs/names. Default: five pages and 100 top-level items; raise once before execution for an explicit larger scope. Never generalize from a subset.',
        },
        {
            name: 'Inspect and diff',
            instruction: 'Use zotero_search with explicit scope/itemLevel and returned nextOffset; use zotero_get_batch for selected refs. Read each page once; stop on absent nextOffset, repeated offset/version mismatch or budget. Use zotero_changes for a requested one-time baseline/diff only, passing a returned cursor unchanged as since. No fabricated cursor or background watcher.',
        },
        {
            name: 'Prepare changes',
            instruction: 'Finish pagination before edits. For URL cleanup enumerate the scope or an observed saved search; keyword search cannot prove URL coverage. Read actual URLs with zotero_get_batch; match parsed hostname and path exactly, not substrings. Deduplicate by server/library/key. Record ref, item version and before/after values. Stop on incomplete coverage, ambiguous matches or version drift. Do not merge duplicates. Never clear title or the only URL without a replacement title. Review all Extra identifiers before clearing.',
        },
        {
            name: 'Approve and reconcile',
            instruction: 'Only root may execute explicitly requested fixes through normal approval. Use zotero_update_item or update-only zotero_batch_items with observed item version as expectedVersion, nonblank set and/or distinct clear fields. Batch at min(50, configured writeListMaxItems). Stop on refusal, conflict, partial or uncertain commit. Never resend or re-read verified successes. Reconcile uncertain refs by reading, report applied/unchanged/failed/unverified and remaining scope.',
        },
    ],
    recipes: [
        batchMetadata,
        {
            tool: 'zotero_browse',
            args: { kind: 'collections', library: { type: 'user', id: 0 }, limit: 20 },
            purpose: 'Observe directory refs before planning',
        },
        {
            tool: 'zotero_browse',
            args: { kind: 'tags', library: { type: 'user', id: 0 }, limit: 20 },
            purpose: 'Observe exact tag names',
        },
        {
            tool: 'zotero_search',
            args: { scope: { kind: 'library' }, itemLevel: 'top', limit: 20, offset: 0 },
            purpose: 'Bounded existing-library audit',
        },
        {
            tool: 'zotero_changes',
            args: { include: ['items', 'collections', 'deleted'] },
            purpose: 'One-time baseline; reuse its real cursor for later since',
        },
        {
            tool: 'zotero_batch_items',
            args: { update: [{ ref: EXAMPLE_REF, expectedVersion: 12, clear: ['url'] }] },
            requires: 'Local core, writeEnabled=true, root agent, explicit user write request and both approvals',
            purpose: 'Remove only confirmed resolver URLs in a reviewed batch',
        },
        {
            tool: 'zotero_update_item',
            args: {
                ref: EXAMPLE_REF,
                expectedVersion: 12,
                set: { title: 'User-confirmed corrected title' },
            },
            requires: 'Local core, writeEnabled=true, root agent, verified field discrepancy and both approvals',
            purpose: 'Correct one verified title',
        },
        {
            tool: 'zotero_create_collection',
            args: { name: 'User-confirmed collection' },
            requires: 'Local core, writeEnabled=true, root agent, explicit directory creation and both approvals',
            purpose: 'Create a confirmed destination',
        },
        {
            tool: 'zotero_delete_library_tags',
            args: { tags: ['user-confirmed-obsolete-tag'] },
            requires: 'Local core, writeEnabled=true, root agent, exact observed tag, explicit library-wide deletion and both approvals',
            purpose: 'Library-wide deletion only after blast-radius review',
        },
    ],
    failureModes: [
        'Group libraries are read-only; do not rewrite refs to user/0 to bypass this.',
        'Trash search is panel-only. Restore only explicitly supplied known trashed refs through the dedicated tool; never invent a trash search scope.',
        'Incomplete changes cursor/coverage: report limits and do not advance a checkpoint. No merge or PDF attachment creation is supported.',
        'A write failure, partial batch or uncertain commit ends execution; reconcile, never automatically resend the remainder.',
    ],
    output: 'Scope, coverage, before/after evidence, approvals, per-item receipts and conflicts. No automatic duplicate removal.',
};
//# sourceMappingURL=library-governance.js.map