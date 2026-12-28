/**
 * The filtered-search index: the host-side store behind the library panel's
 * year and attachment filters. The Local API cannot filter by year or by
 * attachment presence, so an exact answer requires reading every candidate
 * once; the index keeps that read's result (the ordered candidate keys) so
 * paging a filtered list costs one batched key lookup instead of a rescan.
 *
 * Two fences keep the served pages correct:
 * - `cacheGeneration`: the panel bumps its data generation on every refresh
 *   and post-write invalidation. In-memory scans stay within a generation;
 *   a new generation may reopen a persisted index after revision validation.
 * - `Last-Modified-Version`: a stored index remembers the library version its
 *   scan read through, and serving a page from it compares that version with
 *   the batch read's; any drift drops the index and rescans once.
 * The TTL bounds memory only; freshness is the version fence's job.
 */
import type { ZoteroHttpClient } from '../http-client.js';
import { LruTtlCache } from '../ttl-cache.js';
import type { ResolvedScopeResult } from './scope-directory.js';
import type { LocalApiLimits } from './limits.js';
import { type SharedOperation } from '../concurrency.js';
import type { SupportedLocalLibrary, ZoteroSearchItem, ZoteroSearchRequest } from '../types.js';
import { FilteredSearchIndexStore } from './persistent-filtered-index.js';
/** One scanned candidate: the facts the in-memory filters read. */
export interface FilteredCandidate {
    readonly key: string;
    readonly year?: number;
    /** Present only when the scan indexed attachment presence. */
    readonly hasAttachment?: boolean;
}
/** One filtered listing's scan result: the candidates in listing order. */
export interface FilteredIndex {
    readonly candidates: readonly FilteredCandidate[];
    readonly serverId?: string;
    readonly libraryVersion?: number;
    readonly fetchedAt: number;
    readonly rowScope?: number;
}
interface PersistedFilteredIndex {
    readonly serverId: string;
    readonly libraryVersion: number;
    readonly fetchedAt: number;
    readonly rowScope: number;
    page(request: ZoteroSearchRequest): Promise<{
        keys: string[];
        total: number;
    } | undefined>;
    matches(keys: readonly string[]): Promise<boolean>;
}
export type FilteredSearchIndex = FilteredIndex | PersistedFilteredIndex;
export interface FilteredRow {
    readonly item: ZoteroSearchItem;
    readonly dynamicAttachment: boolean;
}
/** One provider budget for recent rows and rows needed by a pending page. */
declare class FilteredRows {
    #private;
    get(key: string): FilteredRow | undefined;
    set(key: string, row: FilteredRow, priority?: 'recent' | 'pending' | 'certain'): void;
    release(scope: number): void;
}
export declare function filteredRowOf(row: unknown, library: SupportedLocalLibrary, serverId: string | undefined): FilteredRow;
/** Wire evidence valid for regular active items. Other types use the full inventory. */
export declare function attachmentPresenceOf(row: unknown, item: ZoteroSearchItem): boolean | 'probe' | 'inventory';
export declare function probeAttachmentParents(deps: {
    client: ZoteroHttpClient;
    limits: LocalApiLimits;
}, library: SupportedLocalLibrary, keys: readonly string[], serverId: string, libraryVersion: number, signal?: AbortSignal): Promise<ReadonlySet<string>>;
/** A scan has at most four live filter projections, owned by one provider cache set. */
export declare function filteredCandidatesOf(index: FilteredIndex, request: ZoteroSearchRequest, cache: SearchIndexCaches): readonly FilteredCandidate[];
/** The parent keys of every attachment in one library, for existence filters. */
interface AttachmentParents {
    readonly parents: ReadonlySet<string>;
    readonly libraryVersion?: number;
    readonly serverId?: string;
    readonly fetchedAt: number;
}
export interface IndexedNote {
    readonly row: unknown;
    readonly key?: string;
    readonly parentKey?: string;
    readonly collections: readonly string[];
    readonly tags: readonly string[];
    readonly tokens: readonly string[];
}
export interface NoteIndex {
    readonly pages: Record<string, {
        readonly rows: readonly IndexedNote[];
        readonly total: number;
    }>;
    readonly memberships: Record<string, readonly string[]>;
    readonly fetchedAt: number;
}
/** The two caches the filtered search rides; one instance per provider. */
export interface SearchIndexCaches {
    readonly filtered: LruTtlCache<FilteredSearchIndex>;
    readonly attachmentParents: LruTtlCache<AttachmentParents>;
    /**
     * One in-flight scan per filter definition. Two identical concurrent
     * searches share it instead of scanning the whole candidate stream twice.
     */
    readonly filteredInFlight: Map<string, SharedOperation<FilteredSearchIndex>>;
    /** One in-flight attachment walk per library, for the same reason. */
    readonly attachmentParentsInFlight: Map<string, SharedOperation<AttachmentParents>>;
    readonly persistent?: FilteredSearchIndexStore;
    readonly rows: FilteredRows;
    readonly activePages: Map<string, {
        requests: Set<ZoteroSearchRequest>;
        scans: Set<number>;
    }>;
    readonly pageInFlight: Map<string, SharedOperation<Awaited<ReturnType<typeof searchRowsByKeys>>>>;
    readonly validationInFlight: Map<string, SharedOperation<boolean>>;
    nextRowScope(): number;
    readonly notes: LruTtlCache<NoteIndex>;
    readonly filteredProjections: WeakMap<FilteredIndex, Map<string, readonly FilteredCandidate[]>>;
    readonly noteTerms: WeakMap<IndexedNote, ReadonlySet<string>>;
}
export declare function createSearchIndexCaches(root?: string): SearchIndexCaches;
/**
 * The cache key of one filtered listing: every request field that can change
 * the accepted set or its order, plus the resolved scope and the panel's data
 * generation. A missing field would make two different filters share one
 * index.
 */
export declare function searchIndexKeyOf(scope: ResolvedScopeResult, request: ZoteroSearchRequest, cacheGeneration: number | undefined): string;
/**
 * The cache key of one attachment-presence walk. The walk's freshness is the
 * caller's version fence: the stored entry carries the version it read
 * through, and a hit whose version disagrees with the caller's scan is
 * dropped and re-read.
 */
export declare function attachmentParentsCacheKey(library: SupportedLocalLibrary, serverId: string | undefined, includeTrashed: boolean, cacheGeneration: number | undefined): string;
/**
 * The parent keys of every attachment in one library. Existence filters need
 * the exact set — Zotero's "best attachment" choice cannot prove absence —
 * and one paginated `?itemType=attachment` walk answers every candidate,
 * instead of one `/children` probe per item.
 */
export declare function attachmentParentKeys(deps: {
    client: ZoteroHttpClient;
    limits: LocalApiLimits;
}, caches: SearchIndexCaches, library: SupportedLocalLibrary, serverId: string | undefined, includeTrashed: boolean, options: {
    cacheGeneration?: number;
    signal?: AbortSignal;
    concurrency?: number;
    revision?: {
        serverId: string;
        libraryVersion: number;
    };
}): Promise<{
    parents: ReadonlySet<string>;
    serverId?: string;
    libraryVersion?: number;
    fromCache: boolean;
}>;
/**
 * Fetch the item rows for exactly the requested keys, in chunked
 * `itemKey=` batches, and return them keyed by object key. Every batch keeps
 * the identity guard, and all batches must agree on the library version so a
 * page served from the index can be fenced against a stored scan.
 */
export declare function searchRowsByKeys(deps: {
    client: ZoteroHttpClient;
    limits: LocalApiLimits;
}, library: SupportedLocalLibrary, serverId: string | undefined, keys: readonly string[], includeTrashed: boolean, signal: AbortSignal | undefined, indexVersion?: number, topOnly?: boolean): Promise<{
    byKey: Map<string, FilteredRow>;
    libraryVersion?: number;
}>;
export {};
//# sourceMappingURL=search-index.d.ts.map