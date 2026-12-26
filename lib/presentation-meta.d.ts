/**
 * Card-sized presentation projections for the Zotero tools. Each
 * projector is a pure function of the canonical tool output (plus, for
 * export, the requested ref count) and feeds `output.presentationMeta`, so
 * the projected facts persist into the `tool/result` event's `meta` and
 * reach the browser as `block.meta`, where the dedicated Zotero web view
 * renders from them. A single UTF-8 byte budget bounds the whole projection;
 * over-budget projections drop their detail field and set `detailOmitted`
 * instead of inventing a per-field truncation policy. The complete data stays
 * in the canonical result and the trajectory Inspect.
 */
import type { ZoteroExportItem } from './types.js';
import type { JsonValue } from '@deepseek-ai/dsh-util-values';
import { type EvidenceItem } from './evidence-item.js';
import type { SupportedLocalLibrary, ZoteroCoverage, ZoteroEvidenceSource, ZoteroFulltextRead, ZoteroGetBatchResult, ZoteroItemDetail, ZoteroMatchReferencesResult, ZoteroResolvedScope, ZoteroRetrieveResult, ZoteroSearchResult } from './types.js';
/** UTF-8 byte budget for one tool's presentation meta. */
export declare const MAX_PRESENTATION_META_BYTES = 8192;
/** Logical caps applied inside each projector before the byte budget. */
export declare const MAX_PRESENTATION_SEARCH_ROWS = 20;
/** Row-bytes allowance inside the search projection (kept well under the total budget). */
export declare const MAX_PRESENTATION_SEARCH_ROWS_BYTES = 6144;
export declare const MAX_PRESENTATION_GET_VENUE_CHARS = 200;
export declare const MAX_PRESENTATION_EVIDENCE_CHARS = 400;
export declare const MAX_PRESENTATION_BROWSE_ROWS = 20;
export declare const MAX_PRESENTATION_BROWSE_ROWS_BYTES = 6144;
/**
 * The canonical search output the projector reads: the domain result with the
 * trash scope excluded. `toolScopeOf` fails before an output exists, so a
 * trash scope does not reach a projection.
 */
export type SearchProjectionInput = Omit<ZoteroSearchResult, 'scope'> & {
    scope: Exclude<ZoteroResolvedScope, {
        kind: 'trash';
    }>;
};
/** One compact search row: the card's list unit with its copyable ref. */
interface ZoteroSearchPresentationRow {
    readonly ref: string;
    readonly title: string;
    readonly creatorSummary: string;
    readonly year?: number;
    readonly itemType: string;
    readonly citationKey?: string;
    readonly citationKeySource?: 'native' | 'extra';
    readonly citationKeyConflict?: {
        readonly native: string;
        readonly extra: string;
    };
    /** Zotero's own attachment selection for the row; the open-PDF deep-link key. */
    readonly bestAttachmentRef?: string;
    /** The content type of Zotero's attachment selection; tells a PDF from other kinds. */
    readonly bestAttachmentType?: string;
}
interface ZoteroSearchPresentationMeta {
    readonly returned: number;
    readonly normalizedQuery: string;
    readonly queryWasEmpty: boolean;
    readonly nextActions?: string[];
    readonly total: number;
    readonly nextOffset: number | null;
    readonly displayed: number;
    readonly omitted: number;
    /** Note-body matches merged into the first page; null when the page had none. */
    readonly noteMatches: number | null;
    readonly items: ZoteroSearchPresentationRow[];
    readonly scope: ZoteroResolvedScope;
    /**
     * The library the scope resolved to; absent when the scope ref is
     * unparseable or names an unsupported library, and callers then omit the
     * badge instead of mislabeling the page as personal.
     */
    readonly library?: SupportedLocalLibrary;
}
/** One bounded child preview: personal note/annotation, kept distinct from item metadata. */
interface ZoteroChildPreview {
    readonly ref: string;
    readonly preview: string;
    readonly pageLabel?: string;
    readonly parentRef?: string;
}
interface ZoteroChildCount {
    readonly total: number;
    readonly returned: number;
    readonly completeness?: 'complete' | 'page';
    readonly offset?: number;
    readonly limit?: number;
    readonly nextOffset?: number;
}
/** The canonical get output the projector reads. */
type GetProjectionInput = ZoteroItemDetail;
interface ZoteroGetPresentationMeta {
    readonly location?: ZoteroItemDetail['location'];
    readonly resolvedAttachment?: ZoteroItemDetail['bestAttachment'];
    readonly title: string;
    readonly creators: string;
    readonly citationKey?: string;
    readonly citationKeySource?: 'native' | 'extra';
    readonly citationKeyConflict?: {
        readonly native: string;
        readonly extra: string;
    };
    readonly year?: number;
    readonly venue?: string;
    /** The item's own type; kept on the wire for clients that distinguish notes. */
    readonly itemType?: string;
    /** The item's own ref, so the Sources panel can attribute the detail directly. */
    readonly ref?: string;
    readonly researchAbstract?: {
        readonly text: string;
        readonly truncated: boolean;
    };
    readonly notes?: ZoteroChildCount;
    readonly annotations?: ZoteroChildCount;
    readonly attachments?: ZoteroChildCount;
    /** Zotero's attachment selection with its ref (the open-PDF deep-link key). */
    readonly bestAttachment?: {
        readonly ref?: string;
        readonly contentType: string;
    };
    readonly notesPreview: ZoteroChildPreview[];
    readonly annotationsPreview: ZoteroChildPreview[];
    readonly relations?: readonly {
        readonly predicate: string;
        readonly targetUri: string;
        readonly targetRef?: string;
    }[];
}
/** Per-source availability facts: provable from the canonical result alone. */
interface ZoteroSourceAvailabilityView {
    readonly requested: boolean;
    readonly returnedPassages: number;
    readonly unavailable: boolean;
}
/**
 * Provenance and bounds for one fulltext-mode window in the literature trail.
 * Derived from the canonical {@link ZoteroFulltextRead} so a field the window
 * fact must carry cannot be added to one and missed here: the fact drops the
 * payload keys only — the window text, its continuation cursor and token, and
 * the spill handle, which stay in the tool result and never enter a card.
 */
type ZoteroFulltextReadFact = Omit<ZoteroFulltextRead, 'text' | 'nextStart' | 'continuation' | 'spillRef'>;
/** The evidence-mode card facts: ranked passages and their bounds. */
interface ZoteroEvidenceRetrievePresentationMeta {
    readonly mode: 'evidence';
    readonly count: number;
    readonly sources: ZoteroEvidenceSource[];
    readonly truncated: boolean;
    readonly sourcesSkipped: ZoteroEvidenceSource[];
    readonly items: EvidenceItem[];
    /** The full-text attachment the retrieval read (the open-PDF deep-link key). */
    readonly attachmentRef?: string;
    /** The content type of that attachment; tells a PDF from other kinds. */
    readonly attachmentContentType?: string;
    /** Full-text indexing coverage as reported by Zotero. */
    readonly coverage?: ZoteroCoverage;
    /** Per-source availability facts, keyed by the requested source names. */
    readonly sourceAvailability: Record<string, ZoteroSourceAvailabilityView>;
}
/** The fulltext-mode card facts: one window, and nothing evidence-shaped. */
interface ZoteroFulltextRetrievePresentationMeta {
    readonly mode: 'fulltext';
    readonly fulltextRead: ZoteroFulltextReadFact;
}
type ZoteroRetrievePresentationMeta = ZoteroEvidenceRetrievePresentationMeta | ZoteroFulltextRetrievePresentationMeta;
/** The canonical retrieve output the projector reads. */
type RetrieveProjectionInput = ZoteroRetrieveResult;
/** One bounded export document item: the ref with its format-local key, display title, and located entry. */
type ZoteroExportPresentationItem = Readonly<ZoteroExportItem>;
interface ZoteroExportPresentationMeta {
    readonly format: string;
    readonly requested: number;
    /** Actual exported citation count (citation arm only; text formats carry no per-item count). */
    readonly count?: number;
    readonly style?: string;
    readonly locale?: string;
    /** The bounded exported ref list (first {@link MAX_PRESENTATION_EXPORT_REFS}). */
    readonly refs: string[];
    /** Exported refs beyond the bounded list. */
    readonly refsOmitted: number;
    /** Resolved workspace path the export wrote, when outputFile was requested. */
    readonly outputFile?: string;
    /** Whether the export created the target or replaced an existing file. */
    readonly outputFileOperation?: 'create' | 'update';
    /** Line-level change summary reported by the provider for the written file. */
    readonly outputFileDiff?: {
        readonly added: number;
        readonly removed: number;
    };
    /**
     * The bounded per-document items (first {@link MAX_PRESENTATION_EXPORT_REFS},
     * without their entry text, which the byte budget drops wholesale rather
     * than mid-cutting); absent for exports without items or when the budget
     * dropped the detail.
     */
    readonly items?: readonly ZoteroExportPresentationItem[];
}
/** Retain complete browse rows within the card budget; the canonical page stays intact. */
export declare function projectBrowseMeta<T extends {
    readonly items: readonly unknown[];
    readonly returned: number;
}>(value: T): T & {
    items: T["items"][number][];
    displayed: number;
    omitted: number;
};
/**
 * Project one search result into card-sized facts. Rows are bounded by both
 * a logical cap and a row-bytes allowance, so a normal page projects whole
 * (no arbitrary 6-row cut) while a heavy page still fits the shared budget
 * without ever tripping the detail-dropping overflow.
 * @param value - the canonical search result.
 * @returns the bounded projection.
 */
export declare function projectSearchMeta(value: SearchProjectionInput): ZoteroSearchPresentationMeta;
/**
 * Project one item detail into card-sized facts: the header line, child
 * counts, and (when requested) bounded note/annotation previews kept apart
 * from the item's own metadata.
 * @param value - the canonical item detail.
 * @returns the bounded projection.
 */
export declare function projectGetMeta(value: GetProjectionInput): ZoteroGetPresentationMeta;
/** Project bounded per-ref facts for batch read cards and the literature trail. */
export declare function projectGetBatchMeta(value: ZoteroGetBatchResult): JsonValue;
/** Project compact reconciliation rows; the canonical result retains every candidate and diff. */
export declare function projectMatchReferencesMeta(value: ZoteroMatchReferencesResult): JsonValue;
/**
 * Project one retrieval result into card-sized facts, one arm per mode. The
 * evidence arm copies passages and derives per-source availability from the
 * canonical result alone (`requested` is the caller's source list,
 * `unavailable` the skipped list, `returnedPassages` the evidence count per
 * source). The fulltext arm carries only the window fact: that mode has no
 * evidence sources, no passage budget, and no query, so none of those keys
 * exist on it.
 * @param value - the canonical retrieval result.
 * @param requestedSources - the evidence sources the call asked for.
 * @returns the bounded projection for the result's mode.
 */
export declare function projectRetrieveMeta(value: RetrieveProjectionInput, requestedSources: readonly ZoteroEvidenceSource[]): ZoteroRetrievePresentationMeta;
/**
 * Project one export result into card-sized facts. The citation arm counts
 * the actually exported citations; the text formats are opaque joined text,
 * so they report the requested ref count instead of inventing an item count.
 * The exported ref list is itemized up to {@link MAX_PRESENTATION_EXPORT_REFS}
 * entries, and the translator formats carry their per-document items (ref,
 * key, and title, never the entry text) in the same bound. Written-file facts
 * (path, create/replace, line change summary) are summary scalars and remain
 * when the byte-budget guard drops the per-document items (see
 * `boundedPresentationMeta`).
 * @param value - the canonical export result.
 * @param refs - the exported refs, in the caller's order; their count is the request size.
 * @returns the bounded projection.
 */
export declare function projectExportMeta(value: {
    readonly format: string;
    readonly style?: string;
    readonly locale?: string;
    readonly citations?: readonly {
        readonly ref: string;
        readonly text: string;
    }[];
    readonly text?: string;
    readonly outputFile?: string;
    readonly outputFileOperation?: 'create' | 'update';
    readonly outputFileDiff?: {
        readonly added: number;
        readonly removed: number;
    };
    readonly items?: readonly ZoteroExportPresentationItem[];
}, refs: readonly string[]): ZoteroExportPresentationMeta;
/** The UTF-8 byte size of one JSON projection. */
export declare function presentationMetaBytes(meta: unknown): number;
/**
 * Enforce the shared byte budget. A projection that fits returns unchanged;
 * an over-budget one drops its detail keys (keeping the summary facts) and
 * records `detailOmitted`. If summary fields alone exceed the budget, retain
 * complete fields that fit, prioritizing scalar counts and flags. Full values
 * stay in the canonical result; identities and strings are never cut in half.
 * @param meta - one projector's output.
 * @param detailKeys - the keys holding per-item detail rows or long values.
 * @returns the bounded projection.
 */
export declare function boundedPresentationMeta(meta: unknown, detailKeys: readonly string[]): JsonValue;
export {};
//# sourceMappingURL=presentation-meta.d.ts.map