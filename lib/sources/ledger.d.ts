/**
 * The session source reducer: turns the session's zotero tool blocks into a
 * {@link SourceWorkspace}. The listed sources are the stable union (every
 * successful search's rows plus every directly referenced item), so viewing
 * one item never shrinks the others, and no search supersedes an earlier
 * one. Facts come only from settled, successful, structurally valid calls;
 * running, failed, and stopped calls count into operations, never into
 * achievements.
 *
 * The fold is incremental. `SourceWorkspaceIndex.apply` folds one block into a
 * mutable accumulator, and `workspace` freezes only the items whose draft
 * changed since the last freeze, reusing every other frozen item. The host
 * projection reads its view once per committed event on a session of any
 * length, so a per-view cost proportional to the whole log would make the
 * trail quadratic in the event count. `buildSourceWorkspace` keeps the
 * one-shot contract the specs use: fold every block, then freeze once. Both
 * paths share the same fold and the same freeze, so the incremental index
 * cannot drift from the pure builder.
 */
import { ResearchIndex } from './research-index.js';
import type { ResearchSummary } from './research-model.js';
import type { ToolBlockLike } from './block-types.js';
import type { FulltextRead, SourceWorkspace } from './model.js';
import { type SourceFilterCounts } from './filters.js';
import type { ZoteroSourcePageTarget } from '../contract.js';
/** How one workspace read shapes its lists. */
interface BuildSourceWorkspaceOptions {
    /** The connected instance's Server ID from the status probe, when known. */
    readonly currentServerId?: string;
    /** Keep the existing bounded view; internal session paging requests the full fold. */
    readonly windowed?: boolean;
}
/**
 * The dedup identity of one fulltext window: every fact the row presents,
 * so a re-read of the same window merges and a differently bounded read does
 * not. `callIds` is the merge accumulator, not part of the identity. Exported
 * so the trail specs can pin the identity directly: a field the canonical
 * window fact gains must join this key or two distinct reads would merge.
 */
export declare function fulltextKeyOf(read: Pick<FulltextRead, 'sourceKind' | 'sourceLabel' | 'textFormat' | 'artifact' | 'coverage' | 'totalChars' | 'inputTruncated' | 'consistency' | 'start' | 'end' | 'isTruncated' | 'attachmentRef' | 'attachmentContentType' | 'item'>): string;
/**
 * The incremental workspace fold: one mutable accumulator plus one frozen view
 * per Server ID, so a read costs the blocks folded since the last read rather
 * than the whole session.
 *
 * The index owns no lifecycle of its own; whoever creates it owns it. The host
 * projection creates one per session state chain (see
 * `createSourceLedgerProjection`) and the one-shot builder creates one per
 * call.
 */
export declare class SourceWorkspaceIndex {
    readonly research: ResearchIndex;
    private readonly drafts;
    private readonly indexByKey;
    private readonly artifacts;
    private readonly artifactOperations;
    private readonly searchOperations;
    private readonly artifactRefs;
    private readonly viewCaches;
    private readonly filterTotals;
    private openSearch;
    private passages;
    private omitted;
    private folded;
    /**
     * The drafts whose frozen view must be rebuilt, in mutation order. Each view
     * cache keeps a cursor into this log, so a read costs the changes since its
     * last read rather than a scan of every source.
     */
    private readonly changeLog;
    /**
     * A counter for session-wide scalar aggregates that have no draft to bump
     * (`artifactOperations`, `omitted`). A cache whose views were built at an
     * older revision rebuilds even when no draft version changed.
     */
    private scalarRevision;
    constructor(startSeq?: number);
    /** How many blocks this index folded; the transcript index of the next one. */
    get applied(): number;
    /**
     * Fold one block. A running block only creates its item and counts a running
     * operation; every outcome fact needs a settled, successful result.
     * @param block - the next block in transcript order.
     */
    apply(block: ToolBlockLike): void;
    /**
     * The workspace at this point of the fold, with an optional tail of pending
     * blocks folded on top without mutating the index.
     *
     * A read that changes nothing returns the previous workspace object, so the
     * host projection's `Object.is` comparison suppresses a redundant publish.
     * @param pending - the calls still in flight, in transcript order, after every folded block.
     * @param options - the connected Server ID and the list window.
     * @returns the aggregated workspace.
     */
    workspace(pending?: readonly ToolBlockLike[], options?: BuildSourceWorkspaceOptions): SourceWorkspace;
    /** Read a bounded page from the same fold used to build the wire view. */
    page(pending: readonly ToolBlockLike[], target: ZoteroSourcePageTarget, offset: number, limit: number, currentServerId?: string): {
        readonly workspace: SourceWorkspace;
        readonly total: number;
    } | undefined;
    private prepareView;
    /**
     * The view cache for one connected Server ID. The wire view (`undefined`)
     * plus the one instance the paging endpoint currently reads are the whole
     * live set: a new ID evicts the previous page view instead of retaining a
     * full frozen source array per client-supplied string.
     */
    private cacheFor;
    /**
     * Freeze every draft this cache has not yet frozen at its current version.
     * The index records each mutation in `changeLog`, and a cache keeps a cursor
     * into it, so a read costs the changes since its last read plus the items it
     * actually has to rebuild, not a scan of every source.
     */
    private refreeze;
    /** Move the shared filter aggregates by one draft's membership change. */
    private retally;
    /**
     * Fold the pending tail through the same reducer, into a throwaway index
     * seeded at this fold's position. A pending block carries no result, so it
     * can only create an item and count a running operation; folding it here
     * rather than into the shared accumulator keeps every already-published view
     * untouched. The spec "pending tail equals the one-shot build" pins that
     * equivalence for every block kind.
     */
    private overlayOf;
    /**
     * Assemble one view: the cached items (bounded to `limit`, or all) plus the
     * pending tail. The overlay merge runs over the whole overlay either way, so
     * the aggregates stay exact over every source even when the list is windowed;
     * only the array writes are limited.
     */
    private assemble;
    /** The complete view: every source and every row. Internal paging reads this. */
    private freezeFull;
    /**
     * The wire view: the source union and each row list keep their transcript
     * head. The array itself is cut before it is built, so a long session's
     * per-event read does not walk the whole trail.
     */
    private freezeWindowed;
    private workspaceOf;
    /** The draft of one ref, created on first sight; marks it for refreeze. */
    private draftOf;
    /** Count one attributed call's state on the item's operations. */
    private countOperation;
    /** Mark one draft changed and record its index for the view caches. */
    private touchDraft;
    /** Mark a draft reached through an episode's member set. */
    private touchMember;
    /** A session-wide scalar aggregate changed with no draft to invalidate. */
    private bumpScalar;
    private pushEvidence;
    /** Fold one block at its transcript position. */
    private fold;
}
/**
 * The workspace's wire window is built by the index directly; the item-level
 * cut lives in `./window` and is shared with the paging endpoint.
 */
/**
 * Build the source workspace in one pass over the session's zotero call
 * blocks. The specs use this pure builder; the host projection keeps a
 * {@link SourceWorkspaceIndex} instead, and the production browser consumes
 * only the projection.
 * @param blocks - zotero tool call blocks in transcript order.
 * @param options - the connected instance's Server ID, when known.
 * @returns the aggregated workspace.
 */
export declare function buildSourceWorkspace(blocks: readonly ToolBlockLike[], options?: BuildSourceWorkspaceOptions): SourceWorkspace;
/** Page durable research artifacts through the same wire model as the session trail. */
export declare function pageResearchArtifacts(research: ResearchIndex, target: Extract<ZoteroSourcePageTarget, {
    kind: 'research' | 'research-list' | 'research-history';
}>, offset: number, limit: number, empty?: SourceWorkspace): {
    readonly workspace: SourceWorkspace;
    readonly total: number;
} | undefined;
export declare function pageResearchSummaries(summaries: readonly ResearchSummary[], total: number, empty?: SourceWorkspace): {
    workspace: {
        researchTotal?: number | undefined;
        researchHistory?: readonly import("./research-model.js").ResearchHistory[] | undefined;
        researchHeader?: import("./research-model.js").ResearchHeader | undefined;
        researchRows?: readonly import("./research-model.js").ResearchDetail[] | undefined;
        detailsDeferred?: true;
        detailsRevision?: number;
        sourceTotal: number;
        exportTotal: number;
        exportOperations: import("./model.js").OperationFacts;
        searchOperations: import("./model.js").OperationFacts;
        omittedRows: number;
        filterCounts: SourceFilterCounts;
        evidencePassageTotal: number;
        exportedRefCount: number;
        sources: never[];
        exports: never[];
        research: {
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
    };
    total: number;
};
export declare function pageResearchHistory(history: ReturnType<ResearchIndex['history']>, total: number, empty?: SourceWorkspace): {
    workspace: {
        research?: readonly ResearchSummary[] | undefined;
        researchTotal?: number | undefined;
        researchHeader?: import("./research-model.js").ResearchHeader | undefined;
        researchRows?: readonly import("./research-model.js").ResearchDetail[] | undefined;
        detailsDeferred?: true;
        detailsRevision?: number;
        sourceTotal: number;
        exportTotal: number;
        exportOperations: import("./model.js").OperationFacts;
        searchOperations: import("./model.js").OperationFacts;
        omittedRows: number;
        filterCounts: SourceFilterCounts;
        evidencePassageTotal: number;
        exportedRefCount: number;
        sources: never[];
        exports: never[];
        researchHistory: {
            revision: string;
            parents: string[];
            status: "active" | "blocked" | "complete" | "partial" | "skipped" | "waiting-user";
            gaps: string[];
            seq: number;
            origin?: {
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
            } | undefined;
        }[];
    };
    total: number;
};
export {};
//# sourceMappingURL=ledger.d.ts.map