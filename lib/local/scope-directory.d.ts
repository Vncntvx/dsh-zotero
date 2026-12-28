/**
 * The scope directory: the cached, identity-checked view of the endpoints
 * that name Zotero's containers (collections and saved searches).
 *
 * Every cache is bounded and pinned to the Server-ID that served it (a listing
 * from one instance never answers a read pinned to another). Full listings and
 * single-object resolutions compare their TTL at each lookup; breadcrumb nodes
 * also purge expired entries automatically. The provider owns this directory
 * and rebuilds it after a settings commit.
 */
import type { DiagnosticSink } from '../diagnostics.js';
import type { ScopeNameEntry } from '../normalize-scope.js';
import type { ZoteroHttpClient } from '../http-client.js';
import { type LocalReadContext } from './identity.js';
import type { SupportedLocalLibrary, ZoteroItemLevel, ZoteroObjectRef, ZoteroSearchScope, ZoteroResolvedScope } from '../types.js';
import type { NamedAmbiguityTarget, NamedCandidate } from '../ambiguity.js';
/** A cached full listing of one scope endpoint, with the identity header it was served under. */
interface ScopeListing {
    readonly entries: readonly ScopeNameEntry[];
    readonly serverId?: string;
    /** Fetch time; a cached listing older than the TTL is re-fetched. */
    readonly fetchedAt: number;
    readonly libraryVersion: number;
}
/** The result of resolving one search scope: its API path plus what it resolved to. */
export interface ResolvedScopeResult {
    readonly path: string;
    readonly resolved: ZoteroResolvedScope;
    readonly serverId?: string;
    /** The collection key a note must belong to for the body scan; library/search scopes are unset. */
    readonly collectionKey?: string;
}
export declare class ScopeDirectory {
    private readonly graphConcurrencyOf;
    private readonly sink?;
    private readonly client;
    private readonly ttlMsOf;
    /** Cached full listings of the scope endpoints, partitioned by library. */
    private readonly scopeListingCache;
    /** In-flight normal requests are shared; forced refreshes get their own key. */
    private readonly scopeListingInFlight;
    /** Monotonic request generations prevent an older response from overwriting a newer one. */
    private nextListingGeneration;
    private readonly latestListingGeneration;
    private readonly activeScopeListingOperations;
    /** TTL-cached breadcrumb nodes for hierarchical collection walks. */
    private readonly collectionNodeCache;
    /** In-flight breadcrumb node reads, shared so a parallel ancestor walk fetches each key once. */
    private readonly collectionNodeInFlight;
    /** TTL-cached single-object scope resolutions (the ref arm of `resolveNamed`). */
    private readonly scopeResolutionCache;
    /** In-flight single-object scope resolutions, shared so concurrent panel reads fetch once. */
    private readonly scopeResolutionInFlight;
    /**
     * Invalidation epochs, one per `(library, plural)` base. A fetch captures
     * its base's epoch and may populate the shared state only while the epoch
     * is unchanged, so a write's invalidation strands every in-flight read of
     * that base at once. Keyed by base — not by the browsed object — so the
     * maps stay at O(libraries), never at O(browsed objects).
     */
    private readonly scopeBaseGeneration;
    private readonly collectionBaseGeneration;
    /**
     * @param client - the HTTP client every listing read rides.
     * @param ttlMsOf - live read of the listing TTL; compared at each lookup,
     * so a settings edit applies without rebuilding the directory.
     * @param sink - optional diagnostics sink; a TTL cache hit is a debug fact,
     * since a stale listing is a common answer to a page looking out of date.
     */
    constructor(client: ZoteroHttpClient, ttlMsOf: () => number, graphConcurrencyOf: () => number, sink?: DiagnosticSink | undefined);
    /**
     * The cached full listing of one plural endpoint (`collections` or
     * `searches`), re-fetched when the cached copy is older than the TTL or
     * `force` asks for a fresh answer. Always stored with the identity header
     * it was served under, so later calls keep the listing's own provenance.
     * A read pinned to one instance (a ref carrying `?server=`) never consumes
     * an entry served by a different instance, even inside the TTL window:
     * after a profile or database switch, same-key objects are different
     * objects.
     */
    scopeListingOf(plural: 'collections' | 'searches', ctx: LocalReadContext, signal: AbortSignal | undefined, options?: {
        force?: boolean;
    }): Promise<ScopeListing>;
    /** Fetch and cache one full scope listing for all current waiters. */
    private fetchScopeListing;
    /** Await a shared read; cancel it only after every waiter has detached. */
    private awaitScopeListing;
    /**
     * Fetch and cache one single-object scope resolution for all current
     * waiters, validating that the answer names the requested key.
     */
    private fetchScopeResolution;
    /**
     * Resolve a collection or saved search from a ref or a name. A ref fetches
     * that single object (validating existence and reading its name); a name
     * matches client-side over the full listing, since the Local API has no
     * server-side name search for these endpoints.
     */
    resolveNamed(kind: 'collection' | 'search', refOrName: string, effectiveLibrary: SupportedLocalLibrary, signal?: AbortSignal, claimServerId?: string): Promise<{
        ref: ZoteroObjectRef;
        name: string;
    }>;
    /** Fresh matches from one directory snapshot; no question is raised here. */
    namedCandidates(target: NamedAmbiguityTarget, signal: AbortSignal): Promise<NamedCandidate[]>;
    /**
     * Collection names for exactly the requested keys, resolved from the cached
     * full listing. One unpaginated listing serves every call; the cached
     * listing is re-fetched when it outlives the scope TTL, so renames and new
     * collections surface without a settings commit.
     */
    collectionNamesFor(keys: readonly string[], library: SupportedLocalLibrary, serverId: string | undefined, signal: AbortSignal | undefined): Promise<ReadonlyMap<string, string>>;
    /**
     * Resolve a batch of collection refs, proving each key exists. One cached
     * listing answers every key it carries (the same trust level scope-name
     * resolution already gives writes), and only keys the listing lacks fall
     * back to single-object reads, which also surface the typed 404. A
     * 50-entry membership edit costs one request in the common case instead of
     * one GET per ref. Input order is preserved; a ref naming another library
     * than `library` fails closed before any read.
     */
    resolveCollectionRefs(refs: readonly ZoteroObjectRef[], library: SupportedLocalLibrary, signal: AbortSignal | undefined, claimServerId: string | undefined): Promise<ZoteroObjectRef[]>;
    /**
     * The ancestor names of one collection, walking `parentCollection` links
     * upward from its immediate parent. The walk is sequential (one chain),
     * cycle-guarded by the keys already visited, and stops at an ancestor the
     * API cannot serve, so the breadcrumb reflects only provable names.
     */
    collectionAncestorNames(library: SupportedLocalLibrary, ownKey: string, parentKey: string | undefined, serverId: string | undefined, signal: AbortSignal | undefined): Promise<string[]>;
    /**
     * Drop cached scope state for one library after a collection write.
     * Name→ref resolution reads through a TTL cache, so a deleted collection
     * would otherwise keep resolving until the TTL lapses; creation has the
     * symmetric staleness. Clearing the listing plus the breadcrumb nodes, and
     * advancing the listing generation so an in-flight older response cannot
     * refill the cache, is the only clean fix (`force` only triggers on a miss).
     * @param library - the library whose scope state is stale.
     * @param plural - the scope endpoint to drop; omitted drops both.
     */
    invalidate(library: SupportedLocalLibrary, plural?: 'collections' | 'searches'): void;
    /**
     * One collection node for breadcrumb walks, TTL-cached per library+key and
     * identity-checked like the scope listings. A missing collection resolves
     * to undefined (a phantom parent truncates the path) instead of failing
     * the browse, and that miss is cached for the same TTL, so a phantom
     * parent is not re-fetched on every page of the same walk. Concurrent
     * lookups of the same key share one request.
     */
    private collectionNodeOf;
    private fetchCollectionNode;
}
/**
 * Read one collection node straight from the wire: no cache, no epoch check,
 * no identity pinning, no 404 folding. The browse breadcrumb walk wraps it in
 * the node cache; the collection-path endpoint calls it directly so every
 * ancestor is read fresh under the caller's library-version fence. A 404
 * propagates untouched, because a missing key truncates a breadcrumb on one
 * path and fails an exact walk on the other.
 * @param client - the transport the read rides.
 * @param library - the library the collection belongs to.
 * @param key - the 8-character collection key.
 * @param serverId - the instance claim, if the caller carries one.
 * @param signal - caller cancellation.
 * @returns the normalized node, the serving identity, and the raw body.
 */
export declare function readCollectionNode(client: ZoteroHttpClient, library: SupportedLocalLibrary, key: string, serverId: string | undefined, signal: AbortSignal | undefined): Promise<{
    entry: ScopeNameEntry;
    servedBy: string | undefined;
    json: unknown;
}>;
/**
 * Resolve a mixed batch of collection ref strings and exact names through
 * `directory`, preserving input order: ref strings go through
 * {@link ScopeDirectory.resolveCollectionRefs} (one cached listing proves
 * every key it carries, per-key reads only for the rest), names through
 * {@link ScopeDirectory.resolveNamed} (ambiguity-checking, listing-based).
 * Both arms run concurrently; an invalid ref string refuses the whole batch
 * before any network happens.
 */
export declare function resolveCollectionsMixed(directory: ScopeDirectory, inputs: readonly string[], library: SupportedLocalLibrary, signal?: AbortSignal, claimServerId?: string): Promise<ZoteroObjectRef[]>;
interface ResolveScopeOptions {
    readonly signal?: AbortSignal;
    readonly itemLevel?: ZoteroItemLevel;
}
/**
 * Resolve a search scope to the API path the Local API serves it at, plus
 * the resolved shape echoed back to the Agent so pagination replays a stable
 * ref. When `library` is omitted and the scope carries a group ref, the
 * library is inferred from the ref and the resolution fails closed where it
 * cannot be proven.
 */
export declare function resolveScope(directory: ScopeDirectory, scope: ZoteroSearchScope, library: SupportedLocalLibrary | undefined, options?: ResolveScopeOptions): Promise<ResolvedScopeResult>;
export {};
//# sourceMappingURL=scope-directory.d.ts.map