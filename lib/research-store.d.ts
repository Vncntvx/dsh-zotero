import type { Context } from '@deepseek-ai/cordis';
import type { Session } from '@deepseek-ai/dsh-session';
import type { ResearchCommit, ResearchEvent, ResearchHistory } from './sources/research-model.js';
import { ResearchIndex } from './sources/research-index.js';
export type DurableResearchScope = 'workspace' | 'profile';
export type ResearchScope = 'session' | DurableResearchScope;
export type ResearchLocation = {
    readonly scope: ResearchScope;
    readonly id: string;
};
export declare class ResearchStore {
    private readonly ctx;
    private writes;
    private facility?;
    private opening?;
    private readonly domains;
    private closed;
    constructor(ctx: Context);
    close(): Promise<void>;
    private domain;
    private openAndInitialize;
    load(scope: DurableResearchScope, scopeId: string): Promise<ResearchIndex>;
    revision(scope: DurableResearchScope, scopeId: string): Promise<number>;
    summaryPage(scope: DurableResearchScope, scopeId: string, offset: number, limit: number): Promise<{
        items: {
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
        }[];
        total: number;
        revision: number;
    }>;
    historyPage(scope: DurableResearchScope, scopeId: string, artifactId: string, offset: number, limit: number): Promise<{
        readonly items: ResearchHistory[];
        readonly total: number;
        readonly revision: number;
    }>;
    loadArtifactPage(scope: DurableResearchScope, scopeId: string, artifactId: string, revision?: string): Promise<{
        readonly index: ResearchIndex;
        readonly revision: number;
    }>;
    save(scope: DurableResearchScope, scopeId: string, sessionId: string, commit: ResearchCommit, index: ResearchIndex, callId?: string): Promise<void>;
    confirmOrigin(scope: DurableResearchScope, scopeId: string, commit: ResearchCommit, event: ResearchEvent, legacy?: boolean, authorized?: () => boolean): Promise<void>;
    copyArtifact(destinationScope: DurableResearchScope, destinationId: string, sessionId: string, artifactId: string, revision: string | undefined, sourceIndex: ResearchIndex): Promise<ResearchCommit>;
    private copyArtifactUnlocked;
    private serial;
    private scopeState;
    private assertArtifactIndex;
    private artifactIds;
    private historyEntries;
    private publishRecords;
    private assertSameRecord;
    private publishMutation;
    private recover;
    private discardJournal;
    private applyWrite;
    private loadUnlocked;
    private loadSubset;
}
export declare function resolveResearchLocation(ctx: Context, session: Session, scope: ResearchScope): Promise<ResearchLocation>;
//# sourceMappingURL=research-store.d.ts.map