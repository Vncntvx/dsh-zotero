/**
 * The `zotero_search` domain: query serialization into the Local API's
 * documented parameters, scope resolution through the {@link ScopeDirectory},
 * server-side paging that follows the Total-Results total, and the bounded
 * client-side note-body scan listed beside the paged results.
 * @module dsh-zotero/local/search-domain
 */

import type { ZoteroHttpClient } from '../http-client.js'
import {
  ZOTERO_LIBRARY_VERSION_HEADER,
  ZOTERO_LIST_PAGE_ROWS,
  ZOTERO_YEAR_MAX,
  ZOTERO_YEAR_MIN,
} from '../constants.js'
import { sharedRead } from '../concurrency.js'
import { tokenize } from '../evidence.js'
import { measurePerformance, type DiagnosticSink } from '../diagnostics.js'
import { ZOTERO_INVALID_ARGUMENT, ZOTERO_UNEXPECTED, ZoteroError } from '../errors.js'
import {
  nextOffsetOrFail,
  readPagesConcurrentlyFolded,
  requireArrayBody,
  requireTotalResults,
  nextOffsetOf,
  setPage,
  listingRevision,
  ListingVersionDriftError,
  readOrderedKeyListing,
} from './pagination.js'
import { assertServerIdMatches, serverIdFromHeaders } from './identity.js'
import { fetchItemKeyBatches, ItemBatchVersionDriftError } from './item-batch.js'
import { assertLiteralSearchTags } from './search-query.js'
import { numericHeader } from './wire.js'
import { parseRef, libraryPrefix } from '../refs.js'
import { resolveScope, ScopeDirectory, type ResolvedScopeResult } from './scope-directory.js'
import { publicationsItemsPath } from './scope-paths.js'
import { asRecord, asString, isNonNegativeSafeInteger } from '../json.js'
import { collectionKeysOf, normalizeSearchItem } from '../normalize-search.js'
import { plainNoteText } from '../normalize-context.js'
import { requireSupportedLibraryOfRef } from '../refs.js'
import {
  attachmentParentKeys,
  attachmentPresenceOf,
  filteredCandidatesOf,
  attachmentParentsCacheKey,
  filteredRowOf,
  searchIndexKeyOf,
  searchRowsByKeys,
  probeAttachmentParents,
  type FilteredRow,
  type FilteredCandidate,
  type FilteredIndex,
  type FilteredSearchIndex,
  type IndexedNote,
  type NoteIndex,
  type SearchIndexCaches,
} from './search-index.js'
import type { LocalApiLimits } from './limits.js'
import type {
  SupportedLocalLibrary,
  ZoteroResolvedScope,
  ZoteroSearchItem,
  ZoteroSearchOptions,
  ZoteroSearchRequest,
  ZoteroSearchResult,
  ZoteroSearchSupplement,
} from '../types.js'
import { buildSearchParams } from './search-query.js'

/**
 * The model-facing message for `includeTrashed` outside a library scope.
 *
 * The tool layer has its own sentence for the same rule: it tells the model to
 * drop the argument, while this one states the scope condition the domain
 * enforces. They are separate constants because they are separate statements,
 * not one sentence with different punctuation.
 */
export const INCLUDE_TRASHED_SCOPE_MESSAGE = 'includeTrashed is only allowed with library scope.'

type SearchDeps = {
  client: ZoteroHttpClient
  limits: LocalApiLimits
  searchCaches: SearchIndexCaches
  sink?: DiagnosticSink | undefined
}

function searchResultOf(
  scope: ZoteroResolvedScope,
  request: ZoteroSearchRequest,
  items: ZoteroSearchItem[],
  total: number,
  nextOffset: number | undefined,
): ZoteroSearchResult {
  const normalizedQuery = request.query?.trim() ?? ''
  return {
    scope,
    items,
    total,
    offset: request.offset,
    returned: items.length,
    normalizedQuery,
    queryWasEmpty: normalizedQuery === '',
    ...(items.length === 0
      ? {
          nextActions: [
            'Try a DOI',
            'Shorten the title',
            'Add an author surname',
            'Search a collection scope',
          ],
        }
      : {}),
    ...(nextOffset === undefined ? {} : { nextOffset }),
  }
}

export async function runSearch(
  deps: SearchDeps,
  directory: ScopeDirectory,
  request: ZoteroSearchRequest,
  signal: AbortSignal | undefined,
  options: ZoteroSearchOptions,
): Promise<ZoteroSearchResult> {
  if (request.includeTrashed && request.scope.kind !== 'library') {
    throw new ZoteroError(INCLUDE_TRASHED_SCOPE_MESSAGE, ZOTERO_INVALID_ARGUMENT)
  }
  if (
    (request.yearFrom !== undefined &&
      (!Number.isInteger(request.yearFrom) ||
        request.yearFrom < ZOTERO_YEAR_MIN ||
        request.yearFrom > ZOTERO_YEAR_MAX)) ||
    (request.yearTo !== undefined &&
      (!Number.isInteger(request.yearTo) ||
        request.yearTo < ZOTERO_YEAR_MIN ||
        request.yearTo > ZOTERO_YEAR_MAX)) ||
    (request.yearFrom !== undefined &&
      request.yearTo !== undefined &&
      request.yearFrom > request.yearTo)
  ) {
    throw new ZoteroError(
      `The year range must be an ordered closed interval between ${ZOTERO_YEAR_MIN} and ${ZOTERO_YEAR_MAX}.`,
      ZOTERO_INVALID_ARGUMENT,
    )
  }
  assertLiteralSearchTags(request)
  const scope = await resolveScope(directory, request.scope, request.library, {
    signal,
    itemLevel: request.itemLevel,
  })
  if (
    request.yearFrom !== undefined ||
    request.yearTo !== undefined ||
    request.hasAttachment !== undefined
  ) {
    // The exact path serves paged primary hits only and cannot scan note
    // bodies, so a caller that also asks for the supplement is refused.
    if (options.includeSupplemental) {
      throw new ZoteroError(FILTERED_SEARCH_SUPPLEMENT_MESSAGE, ZOTERO_INVALID_ARGUMENT)
    }
    return exactFilteredSearch(deps, scope, request, signal, options)
  }
  const { json, headers } = await deps.client.getJson<unknown>(
    scope.path,
    buildSearchParams(request),
    {
      signal,
      serverId: scope.serverId,
    },
  )
  let serverId = serverIdFromHeaders(headers, scope.serverId)
  assertServerIdMatches(serverId, scope.serverId)
  const rows = requireArrayBody(json, 'items top listing')
  const libraryForItems = libraryOfResolvedScope(scope.resolved)
  // Pagination honesty is uniform across every paged listing: without a
  // valid Total-Results header the call fails instead of guessing a total.
  const apiTotal = requireTotalResults(headers, 'items top listing')
  // A server-paged listing that answers an in-range page with no rows has
  // breached the total it just reported; `nextOffsetOrFail` fails loud.
  const nextOffset = nextOffsetOrFail(
    request.offset,
    rows.length,
    apiTotal,
    'search results',
    request.limit,
  )
  // Zotero's index never searches note bodies, so the first page of a
  // queried search lists client-side note-content matches in `supplemental`,
  // a separate list beside the paged primary results, up to the primary
  // page's unused headroom. Pagination stays API-driven: later pages skip
  // the scan, and the paged fields never fold in supplement counts.
  let supplemental: ZoteroSearchSupplement | undefined
  const query = request.query?.trim()
  // `shouldScanNotes` is the scan's single authority, query emptiness
  // included; the tokenizer below tolerates a blank query (zero terms) and
  // the guard inside turns it off.
  if (shouldScanNotes(request, scope.resolved, options.includeSupplemental)) {
    const terms = tokenize(query ?? '')
    // A query whose tokens are all punctuation/emoji/whitespace matches
    // every note (the empty token list is vacuously present), so the scan
    // stays disabled for it.
    // The API rows already fill `limit`; the supplement only fills the
    // page's remaining headroom, so a full page never runs the scan and
    // the result never exceeds the requested limit.
    const headroom = request.limit - rows.length
    if (terms.length > 0 && headroom > 0) {
      const seen = new Set(
        rows
          .map((row) => asString(asRecord(row)?.key))
          .filter((key): key is string => key !== undefined),
      )
      // Resolve each page's parent membership before charging accepted hits
      // against headroom. An out-of-scope child must not hide a later match.
      const matched: unknown[] = []
      const collect = async (
        added: readonly IndexedNote[],
        noteServerId: string | undefined,
        noteVersion: number | undefined,
        memberships: Record<string, readonly string[]>,
      ): Promise<boolean> => {
        const candidates = added.flatMap((note) => {
          if (
            note.key === undefined ||
            seen.has(note.key) ||
            !noteRowMatches(note, terms, request, scope.collectionKey)
          )
            return []
          seen.add(note.key)
          return [note]
        })
        const missing =
          scope.collectionKey === undefined
            ? []
            : [
                ...new Set(
                  candidates.flatMap((entry) =>
                    entry.parentKey === undefined || Object.hasOwn(memberships, entry.parentKey)
                      ? []
                      : [entry.parentKey],
                  ),
                ),
              ]
        if (missing.length > 0) {
          const found = await fetchParentCollections(
            deps,
            libraryForItems,
            missing,
            noteServerId,
            noteVersion,
            signal,
          )
          for (const key of missing) memberships[key] = [...(found.get(key) ?? [])]
        }
        for (const entry of candidates) {
          if (
            scope.collectionKey !== undefined &&
            entry.parentKey !== undefined &&
            !memberships[entry.parentKey]?.includes(scope.collectionKey)
          )
            continue
          matched.push(entry.row)
          if (matched.length >= headroom) return true
        }
        return false
      }
      const scan = await fetchNoteRows(deps, scope, request, signal, serverId, headers, collect)
      serverId = scan.serverId
      if (matched.length > 0) {
        supplemental = {
          kind: 'noteBody',
          items: matched.map((row) =>
            normalizeSearchItem(row, { library: libraryForItems, serverId }),
          ),
          scanned: scan.scanned,
          truncated: scan.truncated,
        }
      }
    }
  }
  // Omit (rather than null) the pagination cursor on the final page, so the
  // result stays a pure lossless-JSON value for the tool output snapshot.
  const items = rows.map((row) => normalizeSearchItem(row, { library: libraryForItems, serverId }))
  const result = searchResultOf(scope.resolved, request, items, apiTotal, nextOffset)
  if (supplemental !== undefined) result.supplemental = supplemental
  return result
}

/**
 * The message for a filtered search that also asks for the note-body
 * supplement. The exact path serves paged primary hits only and cannot scan
 * note bodies.
 */
const FILTERED_SEARCH_SUPPLEMENT_MESSAGE =
  'Year and attachment filters are panel-only and do not support the note-body supplement.'

/**
 * Serve a page from the ordered candidate index; retry once if the library
 * revision drifts.
 */
async function exactFilteredSearch(
  deps: SearchDeps,
  scope: ResolvedScopeResult,
  request: ZoteroSearchRequest,
  signal: AbortSignal | undefined,
  options: ZoteroSearchOptions,
): Promise<ZoteroSearchResult> {
  const caches = deps.searchCaches
  const indexKey = searchIndexKeyOf(scope, request, options.cacheGeneration)
  const active = caches.activePages.get(indexKey) ?? {
    requests: new Set<ZoteroSearchRequest>(),
    scans: new Set<number>(),
  }
  const waiter = { ...request }
  active.requests.add(waiter)
  caches.activePages.set(indexKey, active)
  try {
    return await readFilteredPage(deps, scope, request, signal, options, indexKey, active)
  } finally {
    active.requests.delete(waiter)
    if (active.requests.size === 0) {
      caches.activePages.delete(indexKey)
      for (const rowScope of active.scans) caches.rows.release(rowScope)
    }
  }
}

async function readFilteredPage(
  deps: SearchDeps,
  scope: ResolvedScopeResult,
  request: ZoteroSearchRequest,
  signal: AbortSignal | undefined,
  options: ZoteroSearchOptions,
  indexKey: string,
  active: NonNullable<ReturnType<SearchIndexCaches['activePages']['get']>>,
): Promise<ZoteroSearchResult> {
  const caches = deps.searchCaches
  const library = libraryOfResolvedScope(scope.resolved)
  const includeTrashed = request.includeTrashed === true || scope.resolved.kind === 'trash'
  const topOnly = scope.path.endsWith('/items/top')
  const dynamicListing =
    scope.resolved.kind === 'savedSearch' ||
    (request.mode === 'everything' && Boolean(request.query?.trim()))
  const persistedKey = searchIndexKeyOf(scope, request, undefined)
  const rowKey = (rowScope: number | undefined, key: string) => `${rowScope}:${key}`
  const revisionMatches = async (
    index: FilteredSearchIndex,
    loadSignal: AbortSignal,
  ): Promise<boolean> => {
    const params = buildSearchParams(request)
    if (!dynamicListing) {
      const revision = await listingRevision(
        deps.client,
        scope.path,
        params,
        scope.serverId,
        loadSignal,
      )
      return (
        revision.serverId === index.serverId && revision.libraryVersion === index.libraryVersion
      )
    }
    // Fulltext indexing and relative saved searches can change the ordered keys
    // without changing Last-Modified-Version. Compare one coherent key listing.
    const keys = await readOrderedKeyListing(
      deps.client,
      scope.path,
      params,
      { serverId: index.serverId, libraryVersion: index.libraryVersion },
      'filtered search candidates',
      loadSignal,
    )
    if (keys === undefined) return false
    if ('page' in index) return await index.matches(keys)
    return (
      keys.length === index.candidates.length &&
      index.candidates.every(({ key }, order) => key === keys[order])
    )
  }
  const validate = (index: FilteredSearchIndex, validationSignal?: AbortSignal) =>
    sharedRead<boolean>({
      inFlight: caches.validationInFlight,
      keys: {
        flightKey: String(index.rowScope),
        find: () => undefined,
        store: () => [],
      },
      signal: validationSignal,
      load: (loadSignal) => revisionMatches(index, loadSignal),
    })

  const loadIndex = async (loadSignal: AbortSignal): Promise<FilteredIndex> => {
    const index = await scanFilteredIndex(
      deps,
      scope,
      request,
      library,
      includeTrashed,
      loadSignal,
      options,
      active,
    )
    loadSignal.throwIfAborted()
    if (dynamicListing && !(await revisionMatches(index, loadSignal)))
      throw new ListingVersionDriftError('filtered search candidates')
    await caches.persistent?.write(persistedKey, index).catch(() => undefined)
    loadSignal.throwIfAborted()
    return index
  }
  const readIndex = (load: (loadSignal: AbortSignal) => Promise<FilteredSearchIndex>) =>
    sharedRead<FilteredSearchIndex>({
      cache: caches.filtered,
      inFlight: caches.filteredInFlight,
      keys: {
        flightKey: indexKey,
        find: () => caches.filtered.get(indexKey),
        store: () => [indexKey],
      },
      signal,
      load,
    })

  const memory = caches.filtered.get(indexKey)
  if (memory !== undefined)
    deps.sink?.debug('search.filtered.cache', 'Filtered search cache hit', { layer: 'memory' })
  let index =
    memory ??
    (await readIndex(async (loadSignal) => {
      const store = caches.persistent
      const disk = await store?.readRevision(persistedKey).catch(() => undefined)
      if (store !== undefined && disk !== undefined) {
        const candidate = {
          ...disk,
          rowScope: caches.nextRowScope(),
          page: (pageRequest: ZoteroSearchRequest) =>
            store.readPage(persistedKey, disk, pageRequest).catch(() => undefined),
          matches: (keys: readonly string[]) =>
            store.matchesKeys(persistedKey, disk, keys).catch(() => false),
        }
        if (await revisionMatches(candidate, loadSignal)) {
          deps.sink?.debug('search.filtered.cache', 'Filtered search cache hit', { layer: 'disk' })
          return candidate
        }
      }
      try {
        return await loadIndex(loadSignal)
      } catch (error) {
        if (!(
          error instanceof ItemBatchVersionDriftError || error instanceof ListingVersionDriftError
        ))
          throw error
        deps.sink?.debug('search.filtered.drift', 'Filtered search revision changed')
        return await loadIndex(loadSignal)
      }
    }))

  const servePage = async (
    pageIndex: FilteredSearchIndex,
    fresh: boolean,
  ): Promise<ZoteroSearchResult | undefined> => {
    signal?.throwIfAborted()
    let pageKeys: string[]
    let total: number
    if ('page' in pageIndex) {
      const page = await pageIndex.page(request)
      signal?.throwIfAborted()
      if (page === undefined) return undefined
      pageKeys = page.keys
      total = page.total
    } else {
      const filtered = filteredCandidatesOf(pageIndex, request)
      total = filtered.length
      pageKeys = filtered
        .slice(request.offset, request.offset + request.limit)
        .map(({ key }) => key)
    }
    const byKey = new Map<string, FilteredRow>()
    const mayReuse =
      fresh || (pageIndex.serverId !== undefined && pageIndex.libraryVersion !== undefined)
    const missing = pageKeys.filter((key) => {
      const row = mayReuse ? caches.rows.get(rowKey(pageIndex.rowScope, key)) : undefined
      if (row === undefined || (!fresh && row.dynamicAttachment)) return true
      byKey.set(key, row)
      return false
    })
    if (!fresh && (dynamicListing || missing.length === 0) && !(await validate(pageIndex, signal)))
      return undefined
    if (missing.length > 0) {
      try {
        const fetched = await sharedRead<Awaited<ReturnType<typeof searchRowsByKeys>>>({
          inFlight: caches.pageInFlight,
          keys: {
            flightKey: JSON.stringify([pageIndex.rowScope, missing]),
            find: () => undefined,
            store: () => [],
          },
          signal,
          load: (loadSignal) =>
            measurePerformance(
              deps.sink,
              'search.filtered.keys',
              () =>
                searchRowsByKeys(
                  deps,
                  library,
                  pageIndex.serverId,
                  missing,
                  includeTrashed,
                  loadSignal,
                  pageIndex.libraryVersion,
                  topOnly,
                ),
              () => ({ keys: missing.length, includeTrashed }),
            ),
        })
        if (missing.some((key) => !fetched.byKey.has(key))) return undefined
        for (const key of missing) {
          const row = fetched.byKey.get(key)!
          byKey.set(key, row)
          caches.rows.set(rowKey(pageIndex.rowScope, key), row)
        }
      } catch (error) {
        if (error instanceof ItemBatchVersionDriftError) return undefined
        throw error
      }
    }
    const items = pageKeys.map((key) => byKey.get(key)!.item)
    return searchResultOf(
      scope.resolved,
      request,
      items,
      total,
      nextOffsetOf(request.offset, items.length, total),
    )
  }

  const fresh = memory === undefined && !('page' in index)
  let page = await servePage(index, memory === undefined)
  if (page === undefined && !fresh) {
    deps.sink?.debug('search.filtered.drift', 'Filtered search revision changed')
    if (caches.filtered.get(indexKey) === index) caches.filtered.delete(indexKey)
    index = await readIndex(loadIndex)
    page = await servePage(index, !('page' in index))
  }
  if (page === undefined)
    throw new ZoteroError(
      'The library changed while a filtered search page was served; retry the request.',
      ZOTERO_UNEXPECTED,
    )
  return page
}

/**
 * Build the ordered index and retain normalized rows within the provider's
 * byte budget. Resolve uncertain attachment presence within the scan revision.
 */
async function scanFilteredIndex(
  deps: SearchDeps,
  scope: ResolvedScopeResult,
  request: ZoteroSearchRequest,
  library: SupportedLocalLibrary,
  includeTrashed: boolean,
  signal: AbortSignal | undefined,
  options: ZoteroSearchOptions,
  active: NonNullable<ReturnType<SearchIndexCaches['activePages']['get']>>,
): Promise<FilteredIndex> {
  const wantParents = request.hasAttachment !== undefined
  const canUseAttachmentEvidence =
    wantParents &&
    !includeTrashed &&
    (scope.resolved.kind === 'library' || scope.resolved.kind === 'collection')
  let needsInventory = wantParents && !canUseAttachmentEvidence
  const uncertain: string[] = []
  const rowScope = deps.searchCaches.nextRowScope()
  active.scans.add(rowScope)
  const folded = new Map<number, readonly FilteredCandidate[]>()
  const seen = new Set<string>()
  const ranks = new WeakMap<ZoteroSearchRequest, ScanPageRank>()
  let rowsSeen = 0
  let pagesSeen = 0
  const scanPromise = measurePerformance(
    deps.sink,
    'search.filtered.scan',
    () =>
      readPagesConcurrentlyFolded(
        deps.client,
        scope.path,
        // The scan owns its offsets and windows independently of the UI page.
        buildSearchParams(request),
        scope.serverId,
        signal,
        { body: 'filtered search candidates', page: 'filtered search candidates' },
        deps.limits.searchConcurrency,
        (rows, offset, serverId) => {
          pagesSeen += 1
          rowsSeen += rows.length
          const normalized = rows.map((row) => {
            const filtered = filteredRowOf(row, library, serverId)
            const key = parseRef(filtered.item.ref).key
            if (seen.has(key)) throw new ListingVersionDriftError('filtered search candidates')
            seen.add(key)
            let hasAttachment: boolean | undefined
            if (canUseAttachmentEvidence && !needsInventory) {
              const presence = attachmentPresenceOf(row, filtered.item)
              if (presence === 'inventory') needsInventory = true
              else if (presence === 'probe') uncertain.push(key)
              else hasAttachment = presence
            }
            return { filtered, candidate: { key, year: filtered.item.year, hasAttachment } }
          })
          const candidates = normalized.map(({ candidate }) => candidate)
          const priorities = new Uint8Array(candidates.length)
          for (const page of active.requests) {
            const rank = ranks.get(page) ?? { cursor: 0, min: 0, max: 0 }
            ranks.set(page, rank)
            while (rank.cursor < offset) {
              const previous = folded.get(rank.cursor)
              if (previous === undefined) break
              for (const candidate of previous) advancePageRank(rank, candidate, page)
              rank.cursor += previous.length
            }
            const bounds = { ...rank, max: rank.max + (offset - rank.cursor) }
            for (const [i, candidate] of candidates.entries()) {
              const min = bounds.min
              const max = bounds.max
              if (
                advancePageRank(bounds, candidate, page) &&
                min < page.offset + page.limit &&
                max >= page.offset
              ) {
                priorities[i] = Math.max(priorities[i]!, min === max && bounds.min > min ? 2 : 1)
              }
            }
          }
          for (const [i, { candidate, filtered }] of normalized.entries()) {
            const priority =
              priorities[i] === 2 ? 'certain' : priorities[i] === 1 ? 'pending' : 'recent'
            deps.searchCaches.rows.set(`${rowScope}:${candidate.key}`, filtered, priority)
          }
          folded.set(offset, candidates)
          return candidates
        },
        5_000,
      ),
    () => ({ pages: pagesSeen, rows: rowsSeen }),
  )
  const scanned = await scanPromise
  const revision =
    scanned.serverId !== undefined && scanned.libraryVersion !== undefined
      ? { serverId: scanned.serverId, libraryVersion: scanned.libraryVersion }
      : undefined
  const parentScan = () =>
    attachmentParentKeys(deps, deps.searchCaches, library, scanned.serverId, includeTrashed, {
      cacheGeneration: options.cacheGeneration,
      signal,
      revision,
    })
  let parentSet: ReadonlySet<string> | undefined
  if (
    wantParents &&
    !needsInventory &&
    scanned.serverId !== undefined &&
    scanned.libraryVersion !== undefined
  ) {
    parentSet = await probeAttachmentParents(
      deps,
      library,
      uncertain,
      scanned.serverId,
      scanned.libraryVersion,
      signal,
    )
  } else if (wantParents) {
    needsInventory = true
    const fetched = await parentScan()
    const drifted =
      fetched.libraryVersion !== scanned.libraryVersion || fetched.serverId !== scanned.serverId
    if (drifted && fetched.fromCache) {
      // A stored presence set read through an older revision: drop it and
      // re-read once before giving up.
      deps.searchCaches.attachmentParents.delete(
        attachmentParentsCacheKey(
          library,
          scanned.serverId,
          includeTrashed,
          options.cacheGeneration,
        ),
      )
      const refetched = await attachmentParentKeys(
        deps,
        deps.searchCaches,
        library,
        scanned.serverId,
        includeTrashed,
        { cacheGeneration: options.cacheGeneration, signal, revision },
      )
      if (
        refetched.libraryVersion !== scanned.libraryVersion ||
        refetched.serverId !== scanned.serverId
      ) {
        throw new ItemBatchVersionDriftError('attachment presence index')
      }
      parentSet = refetched.parents
    } else if (drifted) {
      throw new ItemBatchVersionDriftError('attachment presence index')
    } else {
      parentSet = fetched.parents
    }
  }
  const candidates = scanned.pages.flatMap((page) => page.value)
  return {
    rowScope,
    candidates:
      parentSet === undefined
        ? candidates
        : candidates.map((candidate) => ({
            key: candidate.key,
            year: candidate.year,
            hasAttachment:
              (!needsInventory ? candidate.hasAttachment : undefined) ??
              parentSet.has(candidate.key),
          })),
    ...(scanned.serverId !== undefined ? { serverId: scanned.serverId } : {}),
    ...(scanned.libraryVersion !== undefined ? { libraryVersion: scanned.libraryVersion } : {}),
    fetchedAt: Date.now(),
  }
}

interface ScanPageRank {
  cursor: number
  min: number
  max: number
}

/** Track possible filtered ranks until preceding windows and attachment facts are known. */
function advancePageRank(
  rank: ScanPageRank,
  candidate: FilteredCandidate,
  request: ZoteroSearchRequest,
): boolean {
  const { year, hasAttachment } = candidate
  if (
    (request.yearFrom !== undefined && (year === undefined || year < request.yearFrom)) ||
    (request.yearTo !== undefined && (year === undefined || year > request.yearTo)) ||
    (request.hasAttachment !== undefined &&
      hasAttachment !== undefined &&
      hasAttachment !== request.hasAttachment)
  )
    return false
  rank.max += 1
  if (request.hasAttachment === undefined || hasAttachment !== undefined) rank.min += 1
  return true
}

/** Whether a search request qualifies for the client-side note-body scan. */
function shouldScanNotes(
  request: ZoteroSearchRequest,
  resolved: ZoteroResolvedScope,
  includeSupplemental: boolean,
): boolean {
  // The scan runs only for a caller that consumes the supplement; every
  // caller states it explicitly through the search options.
  if (!includeSupplemental) return false
  const query = request.query?.trim()
  // The trash scope skips the scan: the scan reads the live `/items` note
  // listing, and those rows are not the trash's rows.
  return (
    query !== undefined &&
    query !== '' &&
    request.offset === 0 &&
    resolved.kind !== 'savedSearch' &&
    resolved.kind !== 'trash' &&
    (request.itemTypes === undefined || request.itemTypes.includes('note'))
  )
}

/**
 * Fetch note rows for the body scan in dateModified-descending batches,
 * bounded by `maxNoteScanRecords`. `Total-Results` and each page's row count
 * determine progress and end-of-list; a one-row check confirms whether notes
 * remain when the scan reaches its cap. The scan uses `/{libraryPrefix}/items`
 * (not `/items/top`) so child notes are included.
 */
async function fetchNoteRows(
  deps: { client: ZoteroHttpClient; limits: LocalApiLimits; searchCaches: SearchIndexCaches },
  scope: ResolvedScopeResult,
  request: ZoteroSearchRequest,
  signal: AbortSignal | undefined,
  serverId: string | undefined,
  primaryHeaders: Headers,
  shouldStop: (
    added: readonly IndexedNote[],
    serverId: string | undefined,
    libraryVersion: number | undefined,
    memberships: NoteIndex['memberships'],
  ) => Promise<boolean>,
): Promise<{ scanned: number; truncated: boolean; serverId: string | undefined }> {
  const libraryForScan = libraryOfResolvedScope(scope.resolved)
  // A publications-scoped scan must stay inside My Publications; the bare
  // library prefix would leak note matches from outside the segment.
  const basePath =
    scope.resolved.kind === 'publications'
      ? publicationsItemsPath()
      : `${libraryPrefix(libraryForScan)}/items`
  const cap = deps.limits.maxNoteScanRecords
  const primaryVersion = numericHeader(primaryHeaders, ZOTERO_LIBRARY_VERSION_HEADER)
  const primaryServer = serverIdFromHeaders(primaryHeaders)
  let proven = primaryServer !== undefined && primaryVersion !== undefined
  const indexKey = JSON.stringify([
    basePath,
    scope.collectionKey,
    request.includeTrashed === true,
    primaryServer,
    primaryVersion,
    cap,
  ])
  const cached = proven
    ? (deps.searchCaches.notes.get(indexKey) ??
      noteIndexOf(
        await deps.searchCaches.persistent?.readSnapshot('notes', indexKey).catch(() => undefined),
      ))
    : undefined
  const discardIndex = async () => {
    if (cached === undefined) return
    deps.searchCaches.notes.delete(indexKey)
    await deps.searchCaches.persistent?.deleteSnapshot('notes', indexKey).catch(() => undefined)
  }
  const index: NoteIndex = {
    pages: { ...cached?.pages },
    memberships: Object.assign(Object.create(null), cached?.memberships),
    fetchedAt: Date.now(),
  }
  const readRows = async (
    start: number,
    limit: number,
  ): Promise<{ readonly rows: readonly unknown[]; readonly total: number }> => {
    const params = new URLSearchParams()
    params.set('itemType', 'note')
    params.set('sort', 'dateModified')
    params.set('direction', 'desc')
    setPage(params, start, limit)
    if (request.includeTrashed) params.set('includeTrashed', '1')
    const { json, headers } = await deps.client.getJson<unknown>(basePath, params, {
      signal,
      serverId,
    })
    const observed = serverIdFromHeaders(headers, serverId)
    assertServerIdMatches(observed, serverId)
    serverId = observed
    const version = numericHeader(headers, ZOTERO_LIBRARY_VERSION_HEADER)
    if (primaryVersion !== undefined && version !== undefined && version !== primaryVersion) {
      await discardIndex()
      throw new ItemBatchVersionDriftError('note scan')
    }
    if (serverIdFromHeaders(headers) !== primaryServer || version !== primaryVersion) {
      if (cached !== undefined) {
        await discardIndex()
        throw new ItemBatchVersionDriftError('note scan')
      }
      proven = false
    }
    const rows = requireArrayBody(json, 'note scan')
    if (rows.length > limit)
      throw new ZoteroError('The note scan returned more rows than requested.', ZOTERO_UNEXPECTED)
    return { rows, total: requireTotalResults(headers, 'note scan') }
  }
  let scanned = 0
  let start = 0
  let endedByEof = false
  let changed = false
  let indexedTotal: number | undefined
  const initialMembershipCount = Object.keys(index.memberships).length
  while (scanned < cap) {
    const wanted = Math.min(ZOTERO_LIST_PAGE_ROWS, cap - scanned)
    const pageKey = `${start}:${wanted}`
    let page = index.pages[pageKey]
    if (page === undefined) {
      const fetched = await readRows(start, wanted)
      page = { rows: fetched.rows.map(indexNoteRow), total: fetched.total }
      if (proven) {
        index.pages[pageKey] = page
        changed = true
      }
    }
    if (indexedTotal !== undefined && indexedTotal !== page.total) {
      await discardIndex()
      throw new ItemBatchVersionDriftError('note scan')
    }
    indexedTotal = page.total
    const rows = page.rows
    if (rows.length === 0) {
      endedByEof = true
      break
    }
    scanned += rows.length
    if (await shouldStop(rows, serverId, proven ? primaryVersion : undefined, index.memberships))
      break
    const next = nextOffsetOrFail(start, rows.length, page.total, 'note scan', wanted)
    if (next === undefined) {
      endedByEof = true
      break
    }
    start = next
  }
  let truncated = false
  if (!endedByEof && scanned >= cap) {
    // Check whether notes remain when the scan reaches its cap without
    // observing EOF.
    const rest = await readRows(start, 1)
    if (indexedTotal !== undefined && rest.total !== indexedTotal) {
      await discardIndex()
      throw new ItemBatchVersionDriftError('note scan')
    }
    nextOffsetOrFail(start, rest.rows.length, rest.total, 'note scan', 1)
    truncated = rest.rows.length > 0
  }
  signal?.throwIfAborted()
  if (proven && (cached !== undefined || changed)) {
    const membershipCount = Object.keys(index.memberships).length
    if (changed || initialMembershipCount !== membershipCount) {
      if (membershipCount <= cap && Buffer.byteLength(JSON.stringify(index)) <= 8 * 1024 * 1024) {
        deps.searchCaches.notes.set(indexKey, index)
        await deps.searchCaches.persistent
          ?.writeSnapshot('notes', indexKey, index)
          .catch(() => undefined)
      }
    } else {
      deps.searchCaches.notes.set(indexKey, index)
    }
  }
  return { scanned, truncated, serverId }
}

/**
 * Resolve collection membership for child notes through their parents in
 * batched requests: child notes belong to a collection only via the
 * parent bibliographic item. Keys are deduplicated and split into
 * `ZOTERO_ITEMKEY_BATCH`-sized chunks (the Local API's hard per-request
 * cap for `itemKey=`) fetched through the bounded pool. A parent missing
 * from a response (e.g. trashed without `includeTrashed`) fails closed as
 * a non-member.
 */
async function fetchParentCollections(
  deps: { client: ZoteroHttpClient; limits: LocalApiLimits },
  library: SupportedLocalLibrary,
  parentKeys: readonly string[],
  serverId: string | undefined,
  libraryVersion: number | undefined,
  signal: AbortSignal | undefined,
): Promise<Map<string, Set<string>>> {
  const { byKey } = await fetchItemKeyBatches(deps, library, parentKeys, {
    ...(serverId !== undefined ? { serverId } : {}),
    ...(signal !== undefined ? { signal } : {}),
    ...(libraryVersion !== undefined ? { requiredLibraryVersion: libraryVersion } : {}),
    what: 'parent item batch',
    onMissingKey: 'skip',
    mapRow: (row) => new Set(collectionKeysOf(row)),
  })
  return byKey
}

/**
 * The library a resolved scope reads from. `library` and `publications`
 * scopes carry it directly; a `collection` or `savedSearch` scope carries the
 * plugin's own canonical ref (`formatRef` of the resolved object), whose
 * library segment is the answer. The parse is therefore total for anything
 * `resolveScope` produced, and it is deliberately not wrapped in a fallback:
 * a scope whose ref does not parse is a broken invariant, and answering it
 * from the personal library would attribute another library's rows to this
 * scope, the same silent substitution a wrong object key would cause.
 */
function libraryOfResolvedScope(resolved: ZoteroResolvedScope): SupportedLocalLibrary {
  if (resolved.kind !== 'collection' && resolved.kind !== 'savedSearch') {
    return resolved.library
  }
  return requireSupportedLibraryOfRef(resolved.ref)
}

/**
 * Whether a note row satisfies the body scan: every query token appears
 * in the note text, plus the literal tag filters when present. Mirrors
 * server tag semantics: tagMatch, excludeTags, includeTrashed.
 *
 * Collection scope checks membership on the note itself only for
 * standalone notes: Zotero child notes carry no `collections` of their
 * own (membership belongs to the parent item), so they pass here and the
 * caller resolves membership through `fetchParentCollections`.
 */
function indexNoteRow(row: unknown): IndexedNote {
  const record = asRecord(row)
  const data = asRecord(record?.data)
  return {
    row,
    key: asString(data?.itemType) === 'note' ? asString(record?.key) : undefined,
    parentKey: asString(data?.parentItem),
    collections: collectionKeysOf(row),
    tags: (Array.isArray(data?.tags) ? data.tags : [])
      .map((tag) => asString(asRecord(tag)?.tag))
      .filter((tag): tag is string => tag !== undefined),
    tokens: [...new Set(tokenize(plainNoteText(data?.note)))],
  }
}

function noteIndexOf(value: unknown): NoteIndex | undefined {
  const index = asRecord(value)
  const pages = asRecord(index?.pages)
  const memberships = asRecord(index?.memberships)
  const stringArray = (input: unknown): input is string[] =>
    Array.isArray(input) && input.every((entry) => typeof entry === 'string')
  if (pages === undefined || memberships === undefined || typeof index?.fetchedAt !== 'number')
    return undefined
  if (!Object.values(memberships).every(stringArray)) return undefined
  if (
    !Object.entries(pages).every(([key, value]) => {
      const page = asRecord(value)
      const rows = page?.rows
      const [offsetText, limitText] = key.split(':')
      const offset = Number(offsetText)
      const limit = Number(limitText)
      return (
        /^\d+:\d+$/.test(key) &&
        isNonNegativeSafeInteger(page?.total) &&
        Number.isSafeInteger(offset) &&
        Number.isSafeInteger(limit) &&
        Array.isArray(rows) &&
        rows.length <= limit &&
        offset + rows.length <= page.total &&
        rows.every((entry: unknown) => {
          const note = asRecord(entry)
          return (
            note !== undefined &&
            'row' in note &&
            (note.key === undefined || typeof note.key === 'string') &&
            (note.parentKey === undefined || typeof note.parentKey === 'string') &&
            stringArray(note.collections) &&
            stringArray(note.tags) &&
            stringArray(note.tokens)
          )
        })
      )
    })
  )
    return undefined
  return value as NoteIndex
}

const noteTerms = new WeakMap<IndexedNote, ReadonlySet<string>>()

function noteRowMatches(
  note: IndexedNote,
  terms: readonly string[],
  request: ZoteroSearchRequest,
  collectionKey: string | undefined,
): boolean {
  if (collectionKey !== undefined && note.parentKey === undefined) {
    if (!note.collections.includes(collectionKey)) return false
  }
  const tags = request.tags
  const excludeTags = request.excludeTags
  const tagMatch = request.tagMatch ?? 'all'
  if (
    (tags !== undefined && tags.length > 0) ||
    (excludeTags !== undefined && excludeTags.length > 0)
  ) {
    const tagNames = new Set(note.tags)
    if (tags !== undefined && tags.length > 0) {
      if (tagMatch === 'any') {
        if (!tags.some((tag) => tagNames.has(tag))) return false
      } else {
        if (!tags.every((tag) => tagNames.has(tag))) return false
      }
    }
    if (excludeTags !== undefined && excludeTags.length > 0) {
      if (excludeTags.some((tag) => tagNames.has(tag))) return false
    }
  }
  // The note side is tokenized exactly as the query terms were, so a note
  // the server-side search matched by token is not missed here.
  let tokens = noteTerms.get(note)
  if (tokens === undefined) {
    tokens = new Set(note.tokens)
    noteTerms.set(note, tokens)
  }
  return terms.every((term) => tokens.has(term))
}
