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
export declare const RESEARCH_LEAF_SOPS: readonly ['targeted-search', 'literature-screening', 'deep-reading', 'method-reconstruction', 'data-extraction', 'scientific-qa', 'contradictory-evidence', 'research-gap-hypothesis', 'critical-appraisal', 'review-synthesis', 'paper-digest', 'evidence-synthesis', 'manuscript-reference-audit', 'library-governance', 'research-landscape', 'citation-lineage', 'publication-integrity', 'literature-intake'];
export declare function isResearchLeafSop(name: string): boolean;
export declare const workflows: Readonly<Record<string, WorkflowDefinition>>;
export declare function workflowOf(name: unknown): WorkflowDefinition | undefined;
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
    };
}[];
export declare function workflowStatus(stages: ReturnType<typeof describeStages>): "active" | "blocked" | "complete" | "needs-review" | "partial" | "waiting-user";
export declare function validateResearchStage(value: ResearchSubmission, index: ResearchIndex): string | undefined;
export {};
//# sourceMappingURL=research-stages.d.ts.map