export { validateResearchStage, validateResearchStages } from './research-stages.js';
import type { SkillRegistration } from '@deepseek-ai/dsh-skill';
import type { ResearchIndex } from '../sources/research-index.js';
import { type ResearchSubmission } from '../sources/research-model.js';
export { RESEARCH_DOMAIN_PROFILES } from '../sources/research-model.js';
import { type ResearchSop } from './definition.js';
type Kind = ResearchSubmission['kind'];
export type ResearchCapabilityContext = {
    components?: readonly string[];
    writeEnabled?: boolean;
};
export declare const NEW_RESEARCH_SOPS: readonly ResearchSop[];
export declare const RESEARCH_WORKFLOWS: readonly SkillRegistration[];
export declare const RESEARCH_COORDINATOR_SKILL: SkillRegistration;
export declare function researchGuide(sop: string, profile?: string, kind?: Kind, index?: ResearchIndex, protocol?: string, capabilities?: ResearchCapabilityContext): {
    sop: string;
    profile: string;
    templates: string[];
    leafSops: string[];
    workflowPlan: string;
    availableComponents: string | readonly string[];
    stages: undefined;
} | {
    templates?: undefined;
    leafSops?: undefined;
    workflowPlan?: undefined;
    availableComponents?: undefined;
    sop: string;
    profile: string;
    domainProfile: {
        profile: string;
        discipline?: string | undefined;
        researchParadigm?: string | undefined;
        appraisalCriteria?: string | undefined;
        outputRequirements?: string | undefined;
    };
    capability: {
        status: 'unknown';
    } | {
        status: string;
        requiredComponent?: "scholarly" | undefined;
        optionalComponent?: "enrichment" | "scholarly" | undefined;
        optionalExternalComponent?: "scholarly" | undefined;
        writeAccess?: string | undefined;
        toolsToCheckInCurrentAgentScope: readonly string[];
        toolAccess: string;
        fallback?: string | undefined;
    };
    kind?: "AuditReport" | "ClaimEvidenceMap" | "CriticalAppraisal" | "EvidenceSet" | "ExtractionTable" | "LiteratureSet" | "ManuscriptDraft" | "MethodProtocol" | "ResearchGapMap" | "ResearchQuestion" | "SearchManifest" | undefined;
    fields: string[];
    reading: string;
    appraisal: string;
    handoff: {
        change: {
            op: string;
            rowId: string;
            row: {
                fields: {};
                sources: {
                    sourceId: string;
                }[];
            };
        };
        note: string;
    };
    stages?: {
        id: string;
        requires: readonly string[];
        produces: "AuditReport" | "ClaimEvidenceMap" | "CriticalAppraisal" | "EvidenceSet" | "ExtractionTable" | "LiteratureSet" | "ManuscriptDraft" | "MethodProtocol" | "ResearchGapMap" | "ResearchQuestion" | "SearchManifest";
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
        capability: {
            status: 'unknown';
        } | {
            status: string;
            requiredComponent?: "scholarly" | undefined;
            optionalComponent?: "enrichment" | "scholarly" | undefined;
            optionalExternalComponent?: "scholarly" | undefined;
            writeAccess?: string | undefined;
            toolsToCheckInCurrentAgentScope: readonly string[];
            toolAccess: string;
            fallback?: string | undefined;
        };
    }[] | undefined;
    status?: string | undefined;
};
//# sourceMappingURL=research-workflows.d.ts.map