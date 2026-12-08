/**
 * The session source model: the domain vocabulary of the Sources panel. One
 * `SourceItem` aggregates everything the session proved about one library
 * item; only settled, successful, structurally valid tool calls produce
 * facts. Running, failed, and stopped calls count into `operations` and are
 * never rendered as achievements. The model carries no harness execution
 * objects (no tool-call blocks); call-level diagnostics stay with the
 * built-in Trajectory view.
 * @module dsh-zotero/sources/model
 */
import type { ZoteroExportItem } from '../types.js';
import type { SourceFilterCounts } from './filters.js';
import type { EvidenceItem } from '../evidence-item.js';
import type { ResearchDetail, ResearchHeader, ResearchHistory, ResearchSummary } from './research-model.js';
/** Provable outcome facts; every field is produced by successful calls only. */
interface SourceFacts {
    /** Total evidence passages reported across all successful retrieves. */
    readonly reportedEvidenceCount: number;
}
/** Non-successful call counts; never rendered as achievements. */
export interface OperationFacts {
    readonly running: number;
    readonly failed: number;
    readonly stopped: number;
}
/**
 * The item's identity verdict against the connected instance: `verified`
 * when every qualified ref matches the current Server ID, `mismatch` when a
 * qualified ref belongs to a different instance, `unknown` when nothing
 * carries a qualifier or the current instance is unknown (offline).
 */
export type EvidenceMatchStatus = 'verified' | 'unknown' | 'mismatch';
import type { SupportedLocalLibrary, ZoteroFulltextRead } from '../types.js';
export type { SupportedLocalLibrary } from '../contract.js';
/**
 * The one acceptance rule for a local library argument: the personal library
 * (`user/0`) or a positive safe-integer group. It is shared by the tool
 * surface's detailed validator and the ledger's search identity, so a call the
 * tool accepts is the call the trail attributes.
 * @param value - the raw `library` argument.
 * @returns the supported library, or undefined for absent/unsupported shapes.
 */
export declare function supportedLocalLibraryOf(value: unknown): SupportedLocalLibrary | undefined;
/** The normalized search scope, free of raw tool arguments. */
export type SourceScope = {
    readonly kind: 'library';
    readonly library?: SupportedLocalLibrary;
} | {
    readonly kind: 'publications';
    readonly library?: SupportedLocalLibrary;
} | {
    readonly kind: 'collection';
    readonly ref?: string;
    readonly name?: string;
} | {
    readonly kind: 'savedSearch';
    readonly ref?: string;
    readonly name?: string;
};
/**
 * One logical search (pagination continuations fold into one entry). The
 * mode, scope, and filter fields are the episode's own arguments, captured
 * at episode creation and never re-parsed from an identity string.
 */
export interface SearchOccurrence {
    readonly callId: string;
    readonly query?: string;
    /** The search's mode argument: metadata-only or full text. */
    readonly mode: 'metadata' | 'everything';
    readonly itemLevel: 'top' | 'all';
    /** The normalized scope argument (library, collection, or saved search). */
    readonly scope: SourceScope;
    readonly library?: SupportedLocalLibrary;
    /** The item-type filter arguments, normalized (deduplicated, sorted). */
    readonly itemTypes: readonly string[];
    /** The tag filter arguments, normalized (deduplicated, sorted). */
    readonly tags: readonly string[];
    readonly tagMatch?: 'all' | 'any';
    readonly excludeTags: readonly string[];
    /**
     * Hits this episode's pages returned to the agent. Continuation pages of one
     * folded episode only ever add to it: the episode counts what it retrieved,
     * not what its last page happened to carry.
     */
    readonly returned: number;
    /**
     * The scope's whole hit count as the episode's first page reported it.
     * Continuation pages never overwrite it, and the field is absent when Zotero
     * did not report a total (the decoder's `null`, a different fact from zero).
     */
    readonly total?: number;
    /**
     * Note-body matches the episode's first page folded in. `0` means the note
     * scan ran and matched nothing; the field is absent when the decoder read
     * `null`, i.e. no note scan ran at all, which is a different fact.
     * Continuation pages never overwrite it.
     */
    readonly noteMatches?: number;
}
/** One deduplicated evidence passage with the calls that returned it. */
export interface EvidencePassage extends Pick<EvidenceItem, 'textFormat' | 'artifact' | 'start' | 'end' | 'noteVersion' | 'commentPreview' | 'commentPreviewTruncated'> {
    readonly source: string;
    readonly sourceRef: string;
    readonly text: string;
    readonly previewTruncated: boolean;
    /** Zotero-owned page label (annotations only); never invented. */
    readonly pageLabel?: string;
    readonly position?: EvidenceItem['position'];
    /** The annotation passage's parent attachment ref; lets the jump target the annotation's own PDF. */
    readonly attachmentRef?: string;
    readonly matchKind?: EvidenceItem['matchKind'];
    readonly matchedFields?: EvidenceItem['matchedFields'];
    /** Call ids of the successful retrieves that returned this passage. */
    readonly callIds: readonly string[];
}
/**
 * One read of a complete document, folded as its own trail fact. The text and
 * spill handle stay in the tool result; the trail records what the session
 * proved was read and where. `spillAvailable` is the one spill-related fact the
 * trail carries, marking a complete first window without exposing a host path.
 * Derived from the canonical {@link ZoteroFulltextRead} using only its payload
 * keys, so new canonical fields arrive here too; the compile-time tie to the
 * trail schema (see `sources/workspace-schema.ts`) keeps the wire in step.
 */
export type FulltextRead = Omit<ZoteroFulltextRead, 'text' | 'nextStart' | 'continuation' | 'spillRef'> & {
    /** Call ids of the successful fulltext reads that returned this window. */
    readonly callIds: readonly string[];
};
/** Zotero's attachment selection hint (search/get facts); no resolved location. */
interface AttachmentHint {
    readonly ref?: string;
    readonly contentType?: string;
}
/** A resolved attachment location from a successful zotero_get location request. */
export interface SourceAttachment {
    readonly ref?: string;
    readonly kind: 'file' | 'url';
    readonly contentType: string;
    readonly title: string;
    readonly location: string;
}
/** One exported document inside a translator-format artifact. */
export type ExportDocumentItem = Readonly<ZoteroExportItem>;
/** The export facts of one successful artifact. */
export interface ExportArtifact {
    readonly resultFile?: {
        readonly seq: number;
        readonly index: number;
    };
    readonly callId: string;
    readonly format: string;
    readonly style?: string;
    readonly locale?: string;
    /** The exported refs in the caller's order: the complete argument list when it parses, else the bounded projection preview. */
    readonly refs: readonly string[];
    /** Exported refs beyond the bounded list; zero when the refs are the complete argument list. */
    readonly refsOmitted: number;
    /** The settled result's event time (Unix epoch ms); always set on current reducers. */
    readonly settledAt?: number;
    /**
     * Per-document export facts. Entry text stays in the merged body; absent
     * for citation/bibliography artifacts, which have no per-document rows.
     */
    readonly items?: readonly ExportDocumentItem[];
    readonly text: string;
}
/** Full-text indexing coverage as reported by Zotero. */
export interface SourceCoverage {
    readonly indexedPages?: number;
    readonly totalPages?: number;
    readonly indexedChars?: number;
    readonly totalChars?: number;
    readonly complete: boolean;
}
/** One source's availability facts from a successful retrieve. */
export interface SourceAvailabilityEntry {
    readonly requested: boolean;
    readonly returnedPassages: number;
    readonly unavailable: boolean;
}
/**
 * Aggregated facts of the successful retrieves on one item: per-source
 * availability holds the latest state each source reported, coverage and
 * the attachment ref (with its paired content type) come from the latest
 * retrieve that carried them, `truncated` sticks once any retrieve
 * truncated. Passages themselves are accumulated and deduplicated separately
 * in `evidence`.
 */
export interface SourceRetrievalFacts {
    readonly attachmentRef?: string;
    /** The content type of `attachmentRef`; absent when Zotero reported none. */
    readonly attachmentContentType?: string;
    readonly coverage?: SourceCoverage;
    /** The global passage/character budget omitted more evidence. */
    readonly truncated: boolean;
    readonly sourceAvailability: Readonly<Record<string, SourceAvailabilityEntry>>;
}
/**
 * The retrieves on one item, summarized for the Evidence head. Run count is
 * the number of successful, ref-valid, presentation-meta-recognizable
 * retrieve calls.
 */
interface RetrievalSummary {
    readonly runCount: number;
    /** Any successful retrieve hit the passage/character budget. */
    readonly truncated: boolean;
}
/** One library item with everything the session proved about it. */
export interface SourceItem {
    /** Normalized identity (query stripped, lowercased). */
    readonly key: string;
    /** First-seen full ref, the display and copy form. */
    readonly ref: string;
    /** Distinct Server IDs carried by the item's qualified refs. */
    readonly serverIds: readonly string[];
    readonly evidenceMatch: EvidenceMatchStatus;
    readonly title?: string;
    readonly creators?: string;
    readonly year?: number;
    readonly venue?: string;
    readonly facts: SourceFacts;
    readonly operations: OperationFacts;
    readonly searches: readonly SearchOccurrence[];
    /**
     * The item's total search occurrences, exact even when the `searches` list
     * is windowed by the workspace caps.
     */
    readonly searchesTotal: number;
    readonly evidence: readonly EvidencePassage[];
    /**
     * The item's total kept passages, exact even when the `evidence` list is
     * windowed by the workspace caps.
     */
    readonly evidenceTotal: number;
    /** Complete-document windows read through `zotero_retrieve mode="fulltext"`. */
    readonly fulltextReads: readonly FulltextRead[];
    /** The item's total fulltext windows, exact even when the list is windowed. */
    readonly fulltextReadsTotal: number;
    /** Zotero's attachment selection (search/get facts); never a resolved location. */
    readonly bestAttachment?: AttachmentHint;
    /** The exact local attachment behind the latest complete-document read. */
    readonly readAttachment?: AttachmentHint;
    /** The resolved location from a successful zotero_get location request. */
    readonly attachment?: SourceAttachment;
    /** Aggregated retrieval facts of the successful zotero_retrieve calls. */
    readonly retrievalFacts?: SourceRetrievalFacts;
    /** The successful retrieves on this item, summarized for the Evidence head. */
    readonly retrievalSummary?: RetrievalSummary;
    readonly exports: readonly ExportArtifact[];
    /**
     * The item's total export artifacts, exact even when the `exports` list is
     * windowed by the workspace caps.
     */
    readonly exportsTotal: number;
    /** Ordering: transcript position of the first touch. */
    readonly firstSeenAt: number;
    /** Ordering: transcript position of the last touch. */
    readonly lastTouchedAt: number;
}
/** The aggregated session sources plus session-wide facts. */
export interface SourceWorkspace {
    readonly research?: readonly ResearchSummary[] | undefined;
    readonly researchTotal?: number | undefined;
    readonly researchHistory?: readonly ResearchHistory[] | undefined;
    readonly researchHeader?: ResearchHeader | undefined;
    readonly researchRows?: readonly ResearchDetail[] | undefined;
    /** Broadcasts carry summaries; complete row bodies are read through sourcePage. */
    readonly detailsDeferred?: true;
    /** Settled-ledger revision invalidating previously fetched body pages. */
    readonly detailsRevision?: number;
    /**
     * The stable union of successful search hits and directly referenced items,
     * windowed to the workspace cap in transcript order.
     */
    readonly sources: readonly SourceItem[];
    /** Total sources the session proved, exact even when `sources` is windowed. */
    readonly sourceTotal: number;
    /** Every successful export artifact, windowed to the row cap in transcript order. */
    readonly exports: readonly ExportArtifact[];
    /** Total successful export artifacts, exact even when `exports` is windowed. */
    readonly exportTotal: number;
    /** Non-successful export calls only; never rendered as results. */
    readonly exportOperations: OperationFacts;
    /** Ref-less searches still report running, failed and stopped outcomes. */
    readonly searchOperations: OperationFacts;
    /** Search rows the bounded presentation projections did not itemize. */
    readonly omittedRows: number;
    /** Per-filter item counts over ALL sources, computed before the window. */
    readonly filterCounts: SourceFilterCounts;
    /** Total kept passages across ALL sources, computed before the window. */
    readonly evidencePassageTotal: number;
    /** Distinct exported refs across ALL artifacts, computed before the window. */
    readonly exportedRefCount: number;
}
//# sourceMappingURL=model.d.ts.map