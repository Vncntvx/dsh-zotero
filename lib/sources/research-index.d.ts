import { validateResearchRows } from './research-validation.js';
import type { ToolBlockLike } from './block-types.js';
import { type ResearchCommit, type ResearchRow, type ResearchSearchAttempt, type ResearchSource, type ResearchSubmission, type ResearchSummary } from './research-model.js';
export declare const SCHOLARLY_RESEARCH_TOOLS: readonly ['scholarly_search', 'scholarly_get', 'scholarly_citations', 'scholarly_verify', 'scholarly_read'];
type Snapshot = {
    readonly commit: ResearchCommit;
    readonly rows: ReadonlyMap<string, ResearchRow>;
    readonly seq: number;
};
export declare class ResearchIndex {
    private readonly artifacts;
    readonly sources: Map<string, {
        id: string;
        callId: string;
        originSessionId?: string | undefined;
        legacyId?: string | undefined;
        originTool?: string | undefined;
        serverId?: string | undefined;
        ref: string;
        identityStatus?: string | undefined;
        kind: "abstract" | "annotation" | "check" | "citation" | "comment" | "fulltext" | "metadata" | "note";
        text?: string | undefined;
        locator?: string | undefined;
        attachmentRef?: string | undefined;
        position?: {
            pageIndex: number;
            rects: {
                x: number;
                y: number;
                width: number;
                height: number;
            }[];
        } | undefined;
        fingerprint?: string | undefined;
        artifactId?: string | undefined;
        provider?: string | undefined;
        identifiers?: string[] | undefined;
        retraction?: "reported" | "unknown" | undefined;
        previewEnd?: number | undefined;
        targetRef?: string | undefined;
        direction?: "citations" | "references" | "related" | undefined;
        observedAt?: number | undefined;
        pageLabel?: string | undefined;
        truncated?: boolean | undefined;
        start?: number | undefined;
        end?: number | undefined;
    }>;
    readonly searches: Map<string, {
        id: string;
        callId: string;
        sessionId?: string | undefined;
        tool: string;
        query?: string | undefined;
        returned?: number | undefined;
        failed: boolean;
        observedAt: number;
    }>;
    private readonly origins;
    private readonly scopes;
    private readonly backgroundAcks;
    private readonly absorbedCalls;
    revision: number;
    private sessionId?;
    get size(): number;
    bindSession(sessionId: string): void;
    addSource(source: ResearchSource): void;
    source(id: string, originSessionId?: string): ResearchSource | undefined;
    restore(commit: ResearchCommit, sources?: readonly ResearchSource[], searches?: readonly ResearchSearchAttempt[], originSessionId?: string, seq?: number, scope?: 'session' | 'workspace' | 'profile'): void;
    /**
     * Restore pending commits in dependency order, counting each dependency
     * once, so long ancestral chains restore in linear time.
     * @returns true when every pending commit was restored; false when ancestry
     * is missing, cyclic, or invalid.
     */
    restoreCommits(pending: readonly {
        readonly commit: ResearchCommit;
        readonly seq: number;
        readonly originSessionId?: string;
        readonly scope?: 'session' | 'workspace' | 'profile';
    }[]): boolean;
    mergeObservations(other: ResearchIndex): void;
    mergeArtifacts(other: ResearchIndex, scope?: 'session' | 'workspace' | 'profile'): void;
    originSessionId(id: string): string | undefined;
    apply(block: ToolBlockLike): void;
    history(id: string): {
        revision: string;
        parents: string[];
        status: "active" | "blocked" | "complete" | "partial" | "skipped" | "waiting-user";
        gaps: string[];
        seq: number;
    }[];
    isCurrentInput(input: ResearchSubmission['inputs'][number]): boolean;
    validateRows(value: ResearchSubmission, gate?: Parameters<typeof validateResearchRows>[3], sop?: string): string | undefined;
    get(id: string, revision?: string): Snapshot | undefined;
    heads(id: string): string[];
    private rowsFor;
    validate(value: ResearchSubmission, replay?: boolean): string | undefined;
    private add;
    private stale;
    private sameInput;
    summaries(): ResearchSummary[];
}
export {};
//# sourceMappingURL=research-index.d.ts.map