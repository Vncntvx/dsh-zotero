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
import { LRUCache } from 'lru-cache';
import { asRecord, isNonNegativeSafeInteger, isObjectKey } from '../json.js';
import { LruTtlCache } from '../ttl-cache.js';
import { chunkItemKeyBatches, listingRevision, MAX_LISTING_PAGES, MAX_LISTING_ROWS, nextOffsetOrFail, readPagesConcurrentlyFolded, requireTotalResults, setPage, } from './pagination.js';
import { fetchItemKeyBatches, ItemBatchVersionDriftError } from './item-batch.js';
import { libraryPrefix } from '../refs.js';
import { normalizeSearchItem } from '../normalize-search.js';
import { mapWithConcurrency, sharedRead } from '../concurrency.js';
import { itemKeyList, numericHeader } from './wire.js';
import { ZoteroError, ZOTERO_RESPONSE_TOO_LARGE, ZOTERO_UNEXPECTED } from '../errors.js';
import { ZOTERO_LIBRARY_VERSION_HEADER } from '../constants.js';
import { assertServerIdMatches, serverIdFromHeaders } from './identity.js';
import { FilteredSearchIndexStore } from './persistent-filtered-index.js';
/** How many distinct filtered listings stay cached; the oldest insertion evicts. */
const FILTERED_INDEX_LIMIT = 4;
/** How many libraries' attachment parent sets stay cached. */
const ATTACHMENT_PARENTS_LIMIT = 2;
/** Memory bound for both caches. Freshness is the version fence's job. */
const SEARCH_INDEX_TTL_MS = 30_000;
const FILTERED_ROW_BYTES = 16 * 1024 * 1024;
/** One provider budget for recent rows and rows needed by a pending page. */
class FilteredRows {
    #recent = this.#cache();
    #pending = this.#cache();
    #certain = this.#cache();
    #cache() {
        return new LRUCache({
            maxSize: FILTERED_ROW_BYTES,
            sizeCalculation: ({ item }) => 2 * JSON.stringify(item).length + 256,
            ttl: SEARCH_INDEX_TTL_MS,
            ttlAutopurge: true,
        });
    }
    get(key) {
        return this.#certain.get(key) ?? this.#pending.get(key) ?? this.#recent.get(key);
    }
    set(key, row, priority = 'recent') {
        const size = 2 * JSON.stringify(row.item).length + 256;
        this.#recent.delete(key);
        this.#pending.delete(key);
        this.#certain.delete(key);
        if (size > FILTERED_ROW_BYTES)
            return;
        let excess = this.#recent.calculatedSize +
            this.#pending.calculatedSize +
            this.#certain.calculatedSize +
            size -
            FILTERED_ROW_BYTES;
        const tiers = [this.#recent, this.#pending, this.#certain];
        const tier = priority === 'certain' ? 2 : priority === 'pending' ? 1 : 0;
        for (const cache of tiers.slice(0, tier + 1)) {
            while (excess > 0 && cache.size > 0) {
                const before = cache.calculatedSize;
                cache.pop();
                excess -= before - cache.calculatedSize;
            }
        }
        if (excess <= 0)
            tiers[tier].set(key, row, { size });
    }
    release(scope) {
        const prefix = `${scope}:`;
        for (const cache of [this.#pending, this.#certain]) {
            for (const key of [...cache.rkeys()]) {
                if (!key.startsWith(prefix))
                    continue;
                const row = cache.peek(key);
                cache.delete(key);
                if (row !== undefined)
                    this.set(key, row);
            }
        }
    }
}
function isRegularType(type) {
    return type !== '' && type !== 'attachment' && type !== 'annotation' && type !== 'note';
}
export function filteredRowOf(row, library, serverId) {
    const item = normalizeSearchItem(row, { library, serverId });
    const record = asRecord(row);
    const hasBest = item.bestAttachmentRef !== undefined || item.bestAttachmentType !== undefined;
    // Zotero emits a best attachment for regular items only. For a regular
    // item with children, a missing file can become available between reads.
    const dynamicAttachment = hasBest || (isRegularType(item.itemType) && asRecord(record?.meta)?.numChildren !== 0);
    return { item, dynamicAttachment };
}
/** Wire evidence valid for regular active items. Other types use the full inventory. */
export function attachmentPresenceOf(row, item) {
    // A standalone attachment can itself appear in the scoped response.
    // The probe below counts only rows whose parent is a requested key.
    if (item.itemType === 'attachment')
        return 'probe';
    if (!isRegularType(item.itemType))
        return 'inventory';
    if (item.bestAttachmentRef !== undefined)
        return true;
    const count = asRecord(asRecord(row)?.meta)?.numChildren;
    if (!isNonNegativeSafeInteger(count))
        return 'inventory';
    return count === 0 ? false : 'probe';
}
export async function probeAttachmentParents(deps, library, keys, serverId, libraryVersion, signal) {
    const path = `${libraryPrefix(library)}/items`;
    const batches = await mapWithConcurrency(chunkItemKeyBatches(keys), deps.limits.searchConcurrency, async (chunk, poolSignal) => {
        const parents = new Set();
        const requested = new Set(chunk);
        const seen = new Set();
        const { serverId: observed, libraryVersion: version } = await readPagesConcurrentlyFolded(deps.client, path, new URLSearchParams({ itemType: 'attachment', itemKey: itemKeyList(chunk) }), serverId, poolSignal, { body: 'attachment probe', page: 'attachment probe' }, 1, (rows) => {
            for (const raw of rows) {
                const row = asRecord(raw);
                const data = asRecord(row?.data);
                if (typeof row?.key !== 'string' ||
                    !isObjectKey(row.key) ||
                    seen.has(row.key) ||
                    data?.itemType !== 'attachment') {
                    throw new ZoteroError('Zotero returned an invalid scoped attachment row.', ZOTERO_UNEXPECTED);
                }
                seen.add(row.key);
                if (typeof data.parentItem === 'string' && requested.has(data.parentItem))
                    parents.add(data.parentItem);
                else if (!requested.has(row.key))
                    throw new ZoteroError('Zotero returned an unrelated scoped attachment.', ZOTERO_UNEXPECTED);
            }
        });
        if (version !== libraryVersion || observed !== serverId)
            throw new ItemBatchVersionDriftError('attachment presence');
        return parents;
    }, { signal });
    return new Set(batches.flatMap((parents) => [...parents]));
}
/** A scan has at most four live filter projections, owned by one provider cache set. */
export function filteredCandidatesOf(index, request, cache) {
    const key = JSON.stringify([request.yearFrom, request.yearTo, request.hasAttachment]);
    const projections = cache.filteredProjections.get(index) ?? new Map();
    const cached = projections.get(key);
    if (cached !== undefined) {
        projections.delete(key);
        projections.set(key, cached);
        return cached;
    }
    const candidates = index.candidates.filter((candidate) => (request.yearFrom === undefined ||
        (candidate.year !== undefined && candidate.year >= request.yearFrom)) &&
        (request.yearTo === undefined ||
            (candidate.year !== undefined && candidate.year <= request.yearTo)) &&
        (request.hasAttachment === undefined || candidate.hasAttachment === request.hasAttachment));
    if (projections.size === 4)
        projections.delete(projections.keys().next().value);
    projections.set(key, candidates);
    cache.filteredProjections.set(index, projections);
    return candidates;
}
function attachmentManifestRow(raw) {
    const row = asRecord(raw);
    const data = asRecord(row?.data);
    const parent = data?.parentItem;
    if (typeof row?.key !== 'string' ||
        !isObjectKey(row.key) ||
        !isNonNegativeSafeInteger(row.version) ||
        data?.itemType !== 'attachment' ||
        (parent !== undefined &&
            parent !== '' &&
            parent !== false &&
            (typeof parent !== 'string' || !isObjectKey(parent))))
        throw new ZoteroError('Zotero returned invalid attachment metadata.', ZOTERO_UNEXPECTED);
    return {
        key: row.key,
        version: row.version,
        ...(typeof parent === 'string' && parent !== '' ? { parent } : {}),
    };
}
function readManifest(raw) {
    const stored = asRecord(raw);
    if (typeof stored?.serverId !== 'string' ||
        !isNonNegativeSafeInteger(stored.libraryVersion) ||
        !Array.isArray(stored.attachments) ||
        stored.attachments.length > MAX_LISTING_ROWS)
        return undefined;
    const rows = new Map();
    for (const row of stored.attachments) {
        if (typeof row?.key !== 'string' ||
            !isObjectKey(row.key) ||
            !isNonNegativeSafeInteger(row.version) ||
            (row.parent !== undefined && (typeof row.parent !== 'string' || !isObjectKey(row.parent))) ||
            rows.has(row.key))
            return undefined;
        rows.set(row.key, row);
    }
    return { serverId: stored.serverId, libraryVersion: stored.libraryVersion, rows };
}
function parentsOf(rows) {
    const parents = new Set();
    for (const { parent } of rows)
        if (parent !== undefined)
            parents.add(parent);
    return parents;
}
/** Read a complete key/version map, splitting windows only as needed. */
async function readAttachmentVersions(client, path, initial, revision, signal) {
    const params = new URLSearchParams(initial);
    params.set('format', 'versions');
    const versions = new Map();
    let total;
    let limit = MAX_LISTING_ROWS;
    for (let attempts = 0; attempts < MAX_LISTING_PAGES; attempts++) {
        signal.throwIfAborted();
        const response = await client
            .getJson(path, setPage(new URLSearchParams(params), versions.size, limit), {
            serverId: revision.serverId,
            signal,
        })
            .catch((error) => {
            if (limit > 1 && error instanceof ZoteroError && error.code === ZOTERO_RESPONSE_TOO_LARGE)
                return undefined;
            throw error;
        });
        if (response === undefined) {
            limit = Math.min(5_000, Math.floor(limit / 2));
            continue;
        }
        const { json, headers } = response;
        const reported = serverIdFromHeaders(headers);
        assertServerIdMatches(reported, revision.serverId);
        if (reported !== revision.serverId ||
            numericHeader(headers, ZOTERO_LIBRARY_VERSION_HEADER) !== revision.libraryVersion)
            throw new ItemBatchVersionDriftError('attachment inventory');
        const pageTotal = requireTotalResults(headers, 'attachment versions');
        total ??= pageTotal;
        if (pageTotal !== total)
            throw new ItemBatchVersionDriftError('attachment inventory');
        const rows = asRecord(json);
        if (rows === undefined)
            throw new ZoteroError('Zotero returned an invalid attachment version listing.', ZOTERO_UNEXPECTED);
        const entries = Object.entries(rows);
        const next = nextOffsetOrFail(versions.size, entries.length, total, 'attachment versions', limit);
        for (const [key, version] of entries) {
            if (versions.has(key))
                throw new ItemBatchVersionDriftError('attachment inventory');
            if (!isObjectKey(key) || !isNonNegativeSafeInteger(version))
                throw new ZoteroError('Zotero returned invalid attachment version metadata.', ZOTERO_UNEXPECTED);
            versions.set(key, version);
        }
        if (next === undefined)
            return versions;
    }
    throw new ZoteroError(`Zotero exceeded the ${MAX_LISTING_PAGES}-page limit for attachment versions.`, ZOTERO_UNEXPECTED);
}
export function createSearchIndexCaches(root) {
    let rowScope = 0;
    return {
        filtered: new LruTtlCache(FILTERED_INDEX_LIMIT, SEARCH_INDEX_TTL_MS),
        attachmentParents: new LruTtlCache(ATTACHMENT_PARENTS_LIMIT, SEARCH_INDEX_TTL_MS),
        filteredInFlight: new Map(),
        attachmentParentsInFlight: new Map(),
        rows: new FilteredRows(),
        activePages: new Map(),
        pageInFlight: new Map(),
        validationInFlight: new Map(),
        nextRowScope: () => ++rowScope,
        notes: new LruTtlCache(4, SEARCH_INDEX_TTL_MS),
        filteredProjections: new WeakMap(),
        noteTerms: new WeakMap(),
        ...(root === undefined ? {} : { persistent: new FilteredSearchIndexStore(root) }),
    };
}
/**
 * The cache key of one filtered listing: every request field that can change
 * the accepted set or its order, plus the resolved scope and the panel's data
 * generation. A missing field would make two different filters share one
 * index.
 */
export function searchIndexKeyOf(scope, request, cacheGeneration) {
    return JSON.stringify({
        path: scope.path,
        resolved: scope.resolved,
        serverId: scope.serverId ?? null,
        query: request.query ?? '',
        mode: request.mode ?? 'metadata',
        sort: request.sort,
        direction: request.direction,
        itemLevel: request.itemLevel ?? 'top',
        itemTypes: [...(request.itemTypes ?? [])].sort(),
        tags: [...(request.tags ?? [])].sort(),
        tagMatch: request.tagMatch ?? 'all',
        excludeTags: [...(request.excludeTags ?? [])].sort(),
        includeTrashed: request.includeTrashed === true,
        attachmentPresenceScanned: request.hasAttachment !== undefined,
        cacheGeneration: cacheGeneration ?? 0,
    });
}
/**
 * The cache key of one attachment-presence walk. The walk's freshness is the
 * caller's version fence: the stored entry carries the version it read
 * through, and a hit whose version disagrees with the caller's scan is
 * dropped and re-read.
 */
export function attachmentParentsCacheKey(library, serverId, includeTrashed, cacheGeneration) {
    return JSON.stringify([library.type, library.id, serverId, includeTrashed, cacheGeneration ?? 0]);
}
/**
 * The parent keys of every attachment in one library. Existence filters need
 * the exact set — Zotero's "best attachment" choice cannot prove absence —
 * and one paginated `?itemType=attachment` walk answers every candidate,
 * instead of one `/children` probe per item.
 */
export async function attachmentParentKeys(deps, caches, library, serverId, includeTrashed, options) {
    const key = attachmentParentsCacheKey(library, serverId, includeTrashed, options.cacheGeneration);
    const persistedKey = attachmentParentsCacheKey(library, serverId, includeTrashed, undefined);
    const cached = caches.attachmentParents.get(key);
    if (cached !== undefined) {
        return {
            parents: cached.parents,
            serverId: cached.serverId,
            ...(cached.libraryVersion !== undefined ? { libraryVersion: cached.libraryVersion } : {}),
            fromCache: true,
        };
    }
    // Two listings in flight over the same library share one walk: the walk
    // reads every attachment page, and a panel refresh must not double it.
    const walked = await sharedRead({
        cache: caches.attachmentParents,
        inFlight: caches.attachmentParentsInFlight,
        keys: { flightKey: key, find: () => caches.attachmentParents.get(key), store: () => [key] },
        ...(options.signal === undefined ? {} : { signal: options.signal }),
        load: async (loadSignal) => {
            const initial = new URLSearchParams({ itemType: 'attachment' });
            if (includeTrashed)
                initial.set('includeTrashed', '1');
            const path = `${libraryPrefix(library)}/items`;
            const stored = readManifest(await caches.persistent?.readSnapshot('attachments', persistedKey).catch(() => undefined));
            const publish = async (observed, libraryVersion, rows) => {
                loadSignal.throwIfAborted();
                await caches.persistent
                    ?.writeSnapshot('attachments', persistedKey, {
                    serverId: observed,
                    libraryVersion,
                    attachments: [...rows.values()],
                }, { serverId: observed, libraryVersion })
                    .catch(() => undefined);
                return {
                    parents: parentsOf(rows.values()),
                    serverId: observed,
                    libraryVersion,
                    fetchedAt: Date.now(),
                };
            };
            if (stored !== undefined && (serverId === undefined || serverId === stored.serverId)) {
                const current = options.revision ??
                    (await listingRevision(deps.client, path, initial, serverId, loadSignal));
                if (current.serverId === stored.serverId && current.libraryVersion !== undefined) {
                    if (current.libraryVersion === stored.libraryVersion)
                        return {
                            parents: parentsOf(stored.rows.values()),
                            ...current,
                            fetchedAt: Date.now(),
                        };
                    const versions = await readAttachmentVersions(deps.client, path, initial, { serverId: current.serverId, libraryVersion: current.libraryVersion }, loadSignal);
                    const changed = [];
                    for (const [key, version] of versions)
                        if (stored.rows.get(key)?.version !== version)
                            changed.push(key);
                    const fresh = await fetchItemKeyBatches(deps, library, changed, {
                        serverId: current.serverId,
                        signal: loadSignal,
                        requiredLibraryVersion: current.libraryVersion,
                        includeTrashed,
                        onMissingKey: 'throw',
                        what: 'attachment inventory',
                        mapRow: attachmentManifestRow,
                    });
                    const rows = new Map();
                    for (const [key, version] of versions) {
                        const row = fresh.byKey.get(key) ?? stored.rows.get(key);
                        if (row === undefined || row.version !== version)
                            throw new ItemBatchVersionDriftError('attachment inventory');
                        rows.set(key, row);
                    }
                    return await publish(current.serverId, current.libraryVersion, rows);
                }
            }
            const rows = new Map();
            const { libraryVersion, serverId: scanServerId } = await readPagesConcurrentlyFolded(deps.client, path, initial, serverId, loadSignal, { body: 'attachment index', page: 'attachment index' }, options.concurrency ?? deps.limits.searchConcurrency, (page) => {
                for (const raw of page) {
                    const row = attachmentManifestRow(raw);
                    if (rows.has(row.key))
                        throw new ZoteroError('Zotero returned a duplicate attachment.', ZOTERO_UNEXPECTED);
                    rows.set(row.key, row);
                }
                return null;
            });
            if (scanServerId !== undefined && libraryVersion !== undefined)
                return await publish(scanServerId, libraryVersion, rows);
            return {
                parents: parentsOf(rows.values()),
                serverId: scanServerId,
                libraryVersion,
                fetchedAt: Date.now(),
            };
        },
    });
    return {
        parents: walked.parents,
        serverId: walked.serverId,
        ...(walked.libraryVersion !== undefined ? { libraryVersion: walked.libraryVersion } : {}),
        fromCache: false,
    };
}
/**
 * Fetch the item rows for exactly the requested keys, in chunked
 * `itemKey=` batches, and return them keyed by object key. Every batch keeps
 * the identity guard, and all batches must agree on the library version so a
 * page served from the index can be fenced against a stored scan.
 */
export async function searchRowsByKeys(deps, library, serverId, keys, includeTrashed, signal, indexVersion, topOnly = false) {
    return await fetchItemKeyBatches(deps, library, keys, {
        ...(serverId !== undefined ? { serverId } : {}),
        includeTrashed,
        topOnly,
        requiredLibraryVersion: indexVersion,
        ...(signal !== undefined ? { signal } : {}),
        what: 'filtered search page',
        onMissingKey: 'throw',
        mapRow: (row) => filteredRowOf(row, library, serverId),
    });
}
//# sourceMappingURL=search-index.js.map