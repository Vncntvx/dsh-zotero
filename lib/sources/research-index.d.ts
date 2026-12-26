import { validateResearchRows } from './research-validation.js';
import type { ToolBlockLike } from './block-types.js';
import { type ResearchCommit, type ResearchHistory, type ResearchRow, type ResearchRevisionOrigin, type ResearchSearchAttempt, type ResearchSource, type ResearchSubmission, type ResearchSummary } from './research-model.js';
export declare const SCHOLARLY_RESEARCH_TOOLS: readonly ['scholarly_search', 'scholarly_get', 'scholarly_citations', 'scholarly_verify', 'scholarly_read'];
type Snapshot = {
    readonly commit: ResearchCommit;
    readonly rows: ReadonlyMap<string, ResearchRow>;
    readonly seq: number;
    readonly origin?: ResearchRevisionOrigin | undefined;
};
/**
 * Build the canonical source ID from the origin session and the producer's
 * call-local ID. The length prefixes keep pairs distinct; an already canonical
 * ID passes through unchanged.
 */
export declare function sourceIdFor(originSessionId: string, sourceId: string): string;
export declare class ResearchIndex {
    private readonly artifacts;
    private readonly artifactOrder;
    /** Artifact identities named by a persisted record the current format rejects. */
    private readonly unsupported;
    private readonly unsupportedOrder;
    readonly sources: Map<string, {
        id: string;
        callId: string;
        originSessionId?: string | undefined;
        originTool?: string | undefined;
        event?: {
            sessionId: string;
            callId: string;
            seq: number;
            callSeq?: number | undefined;
            formatVersion: number;
            settledAt: number;
        } | undefined;
        producerEvent?: {
            sessionId: string;
            callId: string;
            seq: number;
            callSeq?: number | undefined;
            formatVersion: number;
            settledAt: number;
        } | undefined;
        title?: string | undefined;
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
    private readonly scopes;
    private readonly backgroundAcks;
    private readonly absorbedCalls;
    private readonly observedSources;
    private readonly titles;
    revision: number;
    private sessionId?;
    get size(): number;
    bindSession(sessionId: string, assignOrigins?: boolean): void;
    addSource(source: ResearchSource, sessionId?: string | null | undefined): void;
    source(id: string): ResearchSource | undefined;
    restoreSource(source: ResearchSource): void;
    private rememberSourceAlias;
    titleOf(source: ResearchSource): string | undefined;
    restore(commit: ResearchCommit, sources?: readonly ResearchSource[], searches?: readonly ResearchSearchAttempt[], originSessionId?: string, seq?: number, scope?: 'session' | 'workspace' | 'profile', origin?: ResearchRevisionOrigin): void;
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
        readonly origin?: ResearchRevisionOrigin | undefined;
        readonly scope?: 'session' | 'workspace' | 'profile';
    }[]): boolean;
    mergeObservations(other: ResearchIndex): void;
    mergeArtifacts(other: ResearchIndex, scope?: 'session' | 'workspace' | 'profile'): void;
    originSessionId(id: string, revision?: string): string | undefined;
    apply(block: ToolBlockLike): void;
    history(id: string): ResearchHistory[];
    historyPage(id: string, offset: number, limit: number): {
        readonly items: ResearchHistory[];
        readonly total: number;
    };
    isCurrentInput(input: ResearchSubmission['inputs'][number]): boolean;
    validateRows(value: ResearchSubmission, gate?: Parameters<typeof validateResearchRows>[3], sop?: string): string | undefined;
    get(id: string, revision?: string): Snapshot | undefined;
    heads(id: string): string[];
    private rowsFor;
    validate(value: ResearchSubmission, replay?: boolean): string | undefined;
    private noteUnsupported;
    private add;
    private stale;
    private sameInput;
    summaries(): ResearchSummary[];
    summaryPage(offset: number, limit: number): {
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
    };
    summary(id: string, visited?: Map<string, boolean>): ResearchSummary | undefined;
}
export {};
//# sourceMappingURL=research-index.d.ts.map