import type { ResearchIndex } from './research-index.js';
import { type ResearchRow, type ResearchSubmission } from './research-model.js';
type Gate = 'manifest' | 'candidates' | 'screen' | 'extraction' | 'compare' | 'draft' | 'audit' | 'response' | 'verification';
type Kind = ResearchSubmission['kind'];
/** Allowed outputs and capabilities for registered leaf SOPs. */
export declare const RESEARCH_SOP_CONTRACTS: {
    readonly 'targeted-search': {
        readonly outputs: readonly ["SearchManifest", "LiteratureSet"];
        readonly tools: readonly ["zotero_search", "scholarly_search"];
        readonly optionalComponent: 'scholarly';
        readonly fallback: 'Search the currently available Zotero library and report that external index coverage is absent.';
    };
    readonly 'literature-screening': {
        readonly outputs: readonly ["LiteratureSet"];
        readonly tools: readonly ["zotero_get_batch", "zotero_retrieve"];
        readonly fallback: 'Screen supplied metadata and mark decisions pending when eligibility cannot be checked.';
    };
    readonly 'deep-reading': {
        readonly outputs: readonly ["ClaimEvidenceMap"];
        readonly tools: readonly ["zotero_get", "zotero_retrieve"];
        readonly fallback: 'Use abstracts or annotations and mark inaccessible methods and results as gaps.';
    };
    readonly 'method-reconstruction': {
        readonly outputs: readonly ["MethodProtocol"];
        readonly tools: readonly ["zotero_get", "zotero_retrieve"];
        readonly fallback: 'Return located steps and mark missing critical parameters as unavailable.';
    };
    readonly 'data-extraction': {
        readonly outputs: readonly ["ExtractionTable"];
        readonly tools: readonly ["zotero_retrieve"];
        readonly fallback: 'Record explicit missing-value states for unavailable fields.';
    };
    readonly 'scientific-qa': {
        readonly outputs: readonly ["ClaimEvidenceMap"];
        readonly tools: readonly ["zotero_search", "zotero_retrieve"];
        readonly fallback: 'Answer from supplied or local evidence and state the coverage boundary.';
    };
    readonly 'contradictory-evidence': {
        readonly outputs: readonly ["ClaimEvidenceMap"];
        readonly tools: readonly ["zotero_retrieve"];
        readonly fallback: 'Separate unmatched conditions and leave unresolved conflicts open.';
    };
    readonly 'research-gap-hypothesis': {
        readonly outputs: readonly ["ResearchGapMap"];
        readonly tools: readonly ["zotero_search", "zotero_retrieve"];
        readonly fallback: 'Limit gap statements to the recorded search scope and avoid global novelty claims.';
    };
    readonly 'critical-appraisal': {
        readonly outputs: readonly ["CriticalAppraisal"];
        readonly tools: readonly ["zotero_get", "zotero_retrieve"];
        readonly fallback: 'Assess only reported design details and mark unreported criteria unclear.';
    };
    readonly 'review-synthesis': {
        readonly outputs: readonly ["ManuscriptDraft"];
        readonly tools: readonly [];
        readonly fallback: 'Draft only claims covered by the supplied evidence map and leave unsupported claims unresolved.';
    };
    readonly 'paper-digest': {
        readonly outputs: readonly ["EvidenceSet"];
        readonly tools: readonly ["zotero_get", "zotero_retrieve", "zotero_export"];
        readonly fallback: 'Provide an abstract-only digest when full text is unavailable and label that coverage.';
    };
    readonly 'evidence-synthesis': {
        readonly outputs: readonly ["ClaimEvidenceMap"];
        readonly tools: readonly ["zotero_get_batch", "zotero_retrieve", "zotero_search_parsed", "scholarly_read"];
        readonly optionalComponent: 'enrichment';
        readonly optionalExternalComponent: 'scholarly';
        readonly fallback: 'Use bounded local retrieval when parsed search or external full text is unavailable.';
    };
    readonly 'manuscript-reference-audit': {
        readonly outputs: readonly ["AuditReport"];
        readonly tools: readonly ["zotero_match_references", "zotero_retrieve", "scholarly_verify"];
        readonly optionalComponent: 'scholarly';
        readonly fallback: 'Reconcile against the local library and label external identity or registry checks unavailable.';
    };
    readonly 'library-governance': {
        readonly outputs: readonly ["AuditReport"];
        readonly tools: readonly ["zotero_browse", "zotero_search"];
        readonly writes: true;
        readonly fallback: 'Return a read-only difference report when writes are disabled or not approved.';
    };
    readonly 'research-landscape': {
        readonly outputs: readonly ["LiteratureSet", "SearchManifest"];
        readonly tools: readonly ["scholarly_search", "scholarly_get"];
        readonly requiredComponent: 'scholarly';
        readonly fallback: 'Map only the locally searchable collection and label external coverage unavailable.';
    };
    readonly 'citation-lineage': {
        readonly outputs: readonly ["LiteratureSet"];
        readonly tools: readonly ["scholarly_get", "scholarly_citations"];
        readonly requiredComponent: 'scholarly';
        readonly fallback: undefined;
    };
    readonly 'publication-integrity': {
        readonly outputs: readonly ["AuditReport"];
        readonly tools: readonly ["scholarly_verify", "scholarly_get"];
        readonly requiredComponent: 'scholarly';
        readonly fallback: undefined;
    };
    readonly 'literature-intake': {
        readonly outputs: readonly ["AuditReport"];
        readonly tools: readonly ["scholarly_verify", "zotero_match_references", "zotero_batch_items"];
        readonly requiredComponent: 'scholarly';
        readonly writes: true;
        readonly fallback: 'Prepare a proposal from user-supplied verified metadata; defer external verification and any write that lacks required approval.';
    };
};
export type ResearchSopContract = {
    outputs: readonly Kind[];
    tools: readonly string[];
    requiredComponent?: 'scholarly';
    optionalComponent?: 'scholarly' | 'enrichment';
    optionalExternalComponent?: 'scholarly';
    writes?: boolean;
    fallback?: string;
};
export type ResearchSopId = keyof typeof RESEARCH_SOP_CONTRACTS;
export declare function researchSopContractOf(sop: string): ResearchSopContract | undefined;
export declare function validateResearchRows(value: ResearchSubmission, rows: ReadonlyMap<string, ResearchRow>, index: ResearchIndex, gate?: Gate, explicitSop?: string): string | undefined;
export {};
//# sourceMappingURL=research-validation.d.ts.map