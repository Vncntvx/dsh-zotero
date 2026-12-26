import type { ResearchIndex } from '../sources/research-index.js';
import type { ResearchSubmission, ResearchSummary } from '../sources/research-model.js';
type Kind = ResearchSubmission['kind'];
type Input = {
    stage: string;
    partial?: boolean;
    optional?: boolean;
};
export type Stage = {
    id: string;
    sop: string;
    requires: readonly string[];
    produces: Kind;
    optional?: boolean;
    inputs?: readonly Input[];
    gate?: 'manifest' | 'candidates' | 'screen' | 'extraction' | 'compare' | 'draft' | 'audit' | 'response' | 'verification';
};
export type WorkflowDefinition = {
    description: string;
    condition: string;
    stages: readonly Stage[];
};
export declare const CORE_RESEARCH_SOP_IDS: readonly ['paper-digest', 'evidence-synthesis', 'manuscript-reference-audit', 'library-governance', 'targeted-search', 'literature-screening', 'deep-reading', 'method-reconstruction', 'data-extraction', 'scientific-qa', 'contradictory-evidence', 'research-gap-hypothesis', 'critical-appraisal', 'review-synthesis'];
export declare const SCHOLARLY_RESEARCH_SOP_IDS: readonly ['research-landscape', 'citation-lineage', 'publication-integrity', 'literature-intake'];
export declare const RESEARCH_LEAF_SOPS: readonly ["paper-digest", "evidence-synthesis", "manuscript-reference-audit", "library-governance", "targeted-search", "literature-screening", "deep-reading", "method-reconstruction", "data-extraction", "scientific-qa", "contradictory-evidence", "research-gap-hypothesis", "critical-appraisal", "review-synthesis", "research-landscape", "citation-lineage", "publication-integrity", "literature-intake"];
export declare function isResearchLeafSop(name: string): boolean;
export declare const workflows: {
    readonly 'systematic-review': {
        readonly description: 'Deliver a protocol-led systematic review with screening, appraisal, synthesis and citation audit. For condition-aware cross-study data, use cross-study analysis.';
        readonly condition: 'Block discovery until eligibility, extraction fields and scope are fixed. A supplied corpus may replace discovery, with coverage scoped to that corpus. Partial source coverage may proceed with gaps recorded. Use the systematic-review label only when its methods were met; claim meta-analysis only after checked statistical analysis.';
        readonly stages: readonly [{
            readonly id: 'search';
            readonly sop: 'targeted-search';
            readonly requires: readonly [];
            readonly produces: 'SearchManifest';
            readonly optional: true;
            readonly gate: 'manifest';
        }, {
            readonly id: 'candidates';
            readonly sop: 'targeted-search';
            readonly requires: readonly [];
            readonly inputs: readonly [Input];
            readonly produces: 'LiteratureSet';
            readonly gate: 'candidates';
        }, {
            readonly id: 'screen';
            readonly sop: 'literature-screening';
            readonly requires: readonly ['candidates'];
            readonly produces: 'LiteratureSet';
            readonly gate: 'screen';
        }, {
            readonly id: 'appraise';
            readonly sop: 'critical-appraisal';
            readonly requires: readonly ['screen'];
            readonly inputs: readonly [Input];
            readonly produces: 'CriticalAppraisal';
        }, {
            readonly id: 'extract';
            readonly sop: 'data-extraction';
            readonly requires: readonly ['screen'];
            readonly inputs: readonly [Input];
            readonly produces: 'ExtractionTable';
            readonly gate: 'extraction';
        }, {
            readonly id: 'compare';
            readonly sop: 'evidence-synthesis';
            readonly requires: readonly ["extract", "appraise"];
            readonly inputs: readonly [Input, Input];
            readonly produces: 'ClaimEvidenceMap';
            readonly gate: 'compare';
        }, {
            readonly id: 'write';
            readonly sop: 'review-synthesis';
            readonly requires: readonly ["compare"];
            readonly inputs: readonly [Input];
            readonly produces: 'ManuscriptDraft';
            readonly gate: 'draft';
        }, {
            readonly id: 'audit';
            readonly sop: 'manuscript-reference-audit';
            readonly requires: readonly ["write"];
            readonly inputs: readonly [Input];
            readonly produces: 'AuditReport';
            readonly gate: 'audit';
        }];
    };
    readonly 'research-proposal': {
        readonly description: 'Deliver a research proposal linking field evidence and disagreements to hypotheses and verification designs. For a bounded hypothesis without a field map, use research-gap hypothesis.';
        readonly condition: 'Use supplied anchor papers in place of optional discovery when provided. Record sources checked for novelty, rival explanations and falsifying observations. Missing optional discovery limits coverage; unresolved evidence must remain explicit.';
        readonly stages: readonly [{
            readonly id: 'landscape';
            readonly sop: 'research-landscape';
            readonly requires: readonly [];
            readonly produces: 'SearchManifest';
            readonly optional: true;
        }, {
            readonly id: 'lineage';
            readonly sop: 'citation-lineage';
            readonly requires: readonly [];
            readonly inputs: readonly [Input];
            readonly produces: 'LiteratureSet';
            readonly optional: true;
        }, {
            readonly id: 'read';
            readonly sop: 'deep-reading';
            readonly requires: readonly [];
            readonly inputs: readonly [Input, Input];
            readonly produces: 'ClaimEvidenceMap';
        }, {
            readonly id: 'contrast';
            readonly sop: 'contradictory-evidence';
            readonly requires: readonly ["read"];
            readonly inputs: readonly [Input];
            readonly produces: 'ClaimEvidenceMap';
            readonly optional: true;
        }, {
            readonly id: 'hypothesize';
            readonly sop: 'research-gap-hypothesis';
            readonly requires: readonly ["read"];
            readonly inputs: readonly [Input, Input];
            readonly produces: 'ResearchGapMap';
            readonly gate: 'verification';
        }];
    };
    readonly 'manuscript-writing': {
        readonly description: 'Deliver an evidence-backed manuscript draft with a citation audit from supplied research results. For review prose without a manuscript deliverable, use review synthesis.';
        readonly condition: 'Use the user’s actual results and writing scope. Label user findings separately from literature. Missing required results block claims that depend on them; retain placeholders and audit the exact draft revision.';
        readonly stages: readonly [{
            readonly id: 'search';
            readonly sop: 'targeted-search';
            readonly requires: readonly [];
            readonly produces: 'SearchManifest';
            readonly optional: true;
            readonly gate: 'manifest';
        }, {
            readonly id: 'claims';
            readonly sop: 'scientific-qa';
            readonly requires: readonly [];
            readonly inputs: readonly [Input];
            readonly produces: 'ClaimEvidenceMap';
        }, {
            readonly id: 'draft';
            readonly sop: 'review-synthesis';
            readonly requires: readonly ["claims"];
            readonly inputs: readonly [Input];
            readonly produces: 'ManuscriptDraft';
            readonly gate: 'draft';
        }, {
            readonly id: 'audit';
            readonly sop: 'manuscript-reference-audit';
            readonly requires: readonly ["draft"];
            readonly inputs: readonly [Input];
            readonly produces: 'AuditReport';
            readonly gate: 'audit';
        }];
    };
    readonly 'peer-review': {
        readonly description: 'Deliver issue-by-issue manuscript judgments, revision suggestions or reviewer replies. For citation support alone, use manuscript reference audit.';
        readonly condition: 'Block response drafting until each review issue has a stable issueId. Citation and search stages may be skipped with a reason when not requested. Claim a revision only when its location is present in the supplied revised manuscript; unresolved issue inputs remain open.';
        readonly stages: readonly [{
            readonly id: 'appraise';
            readonly sop: 'critical-appraisal';
            readonly requires: readonly [];
            readonly produces: 'CriticalAppraisal';
        }, {
            readonly id: 'citations';
            readonly sop: 'manuscript-reference-audit';
            readonly requires: readonly [];
            readonly produces: 'AuditReport';
            readonly optional: true;
        }, {
            readonly id: 'search';
            readonly sop: 'targeted-search';
            readonly requires: readonly [];
            readonly produces: 'SearchManifest';
            readonly optional: true;
            readonly gate: 'manifest';
        }, {
            readonly id: 'response';
            readonly sop: 'review-synthesis';
            readonly requires: readonly ["appraise"];
            readonly inputs: readonly [Input, Input, Input];
            readonly produces: 'ManuscriptDraft';
            readonly gate: 'response';
        }];
    };
    readonly 'cross-study-analysis': {
        readonly description: 'Deliver a condition-aware cross-study dataset and comparison from screened papers and structured extraction. For an already fixed evidence matrix, use evidence synthesis.';
        readonly condition: 'Block screening until eligibility and required extraction fields are fixed. Retain raw units and conversion rules. Missing measurements remain unavailable; separate non-comparable effects and explain exclusions from comparison groups.';
        readonly stages: readonly [{
            readonly id: 'search';
            readonly sop: 'targeted-search';
            readonly requires: readonly [];
            readonly produces: 'SearchManifest';
            readonly optional: true;
            readonly gate: 'manifest';
        }, {
            readonly id: 'candidates';
            readonly sop: 'targeted-search';
            readonly requires: readonly [];
            readonly inputs: readonly [Input];
            readonly produces: 'LiteratureSet';
            readonly gate: 'candidates';
        }, {
            readonly id: 'screen';
            readonly sop: 'literature-screening';
            readonly requires: readonly ['candidates'];
            readonly produces: 'LiteratureSet';
            readonly gate: 'screen';
        }, {
            readonly id: 'methods';
            readonly sop: 'method-reconstruction';
            readonly requires: readonly ["screen"];
            readonly inputs: readonly [Input];
            readonly produces: 'MethodProtocol';
        }, {
            readonly id: 'extract';
            readonly sop: 'data-extraction';
            readonly requires: readonly ['screen'];
            readonly inputs: readonly [Input];
            readonly produces: 'ExtractionTable';
            readonly gate: 'extraction';
        }, {
            readonly id: 'compare';
            readonly sop: 'evidence-synthesis';
            readonly requires: readonly ["extract", "methods"];
            readonly inputs: readonly [Input, Input];
            readonly produces: 'ClaimEvidenceMap';
            readonly gate: 'compare';
        }, {
            readonly id: 'contrast';
            readonly sop: 'contradictory-evidence';
            readonly requires: readonly ["compare"];
            readonly inputs: readonly [Input];
            readonly produces: 'ClaimEvidenceMap';
            readonly optional: true;
        }];
    };
};
export declare function workflowOf(name: unknown): WorkflowDefinition | undefined;
export type CoreResearchWorkflowId = keyof typeof workflows | 'research-workflow';
export type ResearchSkillId = (typeof CORE_RESEARCH_SOP_IDS)[number] | CoreResearchWorkflowId;
export declare const CORE_RESEARCH_WORKFLOW_IDS: readonly CoreResearchWorkflowId[];
export declare const CORE_RESEARCH_SKILL_IDS: readonly ResearchSkillId[];
/**
 * The SOP stages one workflow selects, preserving stage order and the
 * stage-level optional flag. A SOP can appear in both an optional and a
 * required stage; callers that need SOP-level requiredness union the
 * non-optional entries.
 * @param id - the workflow id, with or without the `zotero-` prefix.
 * @returns one entry per stage; the full core SOP list for the coordinator,
 * and empty for unknown ids.
 */
export declare function workflowSops(id: string): readonly {
    readonly sop: string;
    readonly optional: boolean;
}[];
export declare function validateResearchStages(name: string, definitions: readonly Stage[]): void;
export declare function describeStages(workflow: WorkflowDefinition, artifacts: readonly ResearchSummary[], protocol?: string): {
    id: string;
    requires: readonly string[];
    produces: Kind;
    optional?: boolean;
    gate?: 'manifest' | 'candidates' | 'screen' | 'extraction' | 'compare' | 'draft' | 'audit' | 'response' | 'verification';
    sop: string;
    inputs: {
        stage: string;
        partial?: boolean;
        optional?: boolean;
        required: string;
        options: {
            artifactId: string;
            revision: string;
        }[];
        needed: boolean;
    }[];
    missing: string[];
    competingArtifacts?: string[] | undefined;
    saved: {
        id: string;
        kind: "AuditReport" | "ClaimEvidenceMap" | "CriticalAppraisal" | "EvidenceSet" | "ExtractionTable" | "LiteratureSet" | "ManuscriptDraft" | "MethodProtocol" | "ResearchGapMap" | "ResearchQuestion" | "SearchManifest";
        stage: string;
        status: "active" | "blocked" | "complete" | "conflict" | "needs-review" | "partial" | "skipped" | "waiting-user";
        heads: string[];
        rowCount: number;
        scope?: "profile" | "session" | "workspace" | undefined;
        originSessionId?: string | undefined;
        headOrigins?: {
            revision: string;
            origin: {
                sessionId: string;
                callId?: string | undefined;
                event?: {
                    sessionId: string;
                    callId: string;
                    seq: number;
                    callSeq?: number | undefined;
                    formatVersion: number;
                    settledAt: number;
                } | undefined;
                legacy?: true | undefined;
            };
        }[] | undefined;
    };
}[];
export declare function workflowStatus(stages: ReturnType<typeof describeStages>): "active" | "blocked" | "complete" | "needs-review" | "partial" | "waiting-user";
export declare function validateResearchStage(value: ResearchSubmission, index: ResearchIndex): string | undefined;
export {};
//# sourceMappingURL=research-stages.d.ts.map