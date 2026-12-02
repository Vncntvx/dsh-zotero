/**
 * The `zotero_search` domain: query serialization into the Local API's
 * documented parameters, scope resolution through the {@link ScopeDirectory},
 * server-side paging under an honest Total-Results total, and the first-page
 * client-side note-body scan listed beside the paged results.
 * @module dsh-zotero/local/search-domain
 */

import type { ZoteroHttpClient } from '../http-client.js'
import {
  ZOTERO_FILTERED_ROW_RETENTION,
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
} from './pagination.js'
import { assertServerIdMatches, serverIdFromHeaders } from './identity.js'
import { fetchItemKeyBatches, ItemBatchVersionDriftError } from './item-batch.js'
import { assertLiteralSearchTags } from './search-query.js'
import { numericHeader } from './wire.js'
import { parseRef, libraryPrefix } from '../refs.js'
import { resolveScope, ScopeDirectory, type ResolvedScopeResult } from './scope-directory.js'
import { publicationsItemsPath } from './scope-paths.js'
import { asRecord, asString } from '../json.js'
import { collectionKeysOf, normalizeSearchItem } from '../normalize-search.js'
import { plainNoteText } from '../normalize-context.js'
import { requireSupportedLibraryOfRef } from '../refs.js'
import {
  attachmentParentKeys,
  filteredCandidatesOf,
  attachmentParentsCacheKey,
  listingRevision,
  searchIndexKeyOf,
  searchRowsByKeys,
  trashedSearchRowKey,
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
 * Serve one filtered page from the candidate index. The first request for a
 * filter definition scans the whole listing once (concurrently by page),
 * applies the year and attachment-existence filters, and stores the accepted
 * keys; every later page of the same filter definition slices those keys and
 * fetches the rows in batched `itemKey=` reads. A stored index is fenced by
 * the library version: a batch whose version differs from the scan drops the
 * index and rescans once, and a second drift fails loud.
 */
async function exactFilteredSearch(
  deps: SearchDeps,
  scope: ResolvedScopeResult,
  request: ZoteroSearchRequest,
  signal: AbortSignal | undefined,
  options: ZoteroSearchOptions,
): Promise<ZoteroSearchResult> {
  const library = libraryOfResolvedScope(scope.resolved)
  const includeTrashed = request.includeTrashed === true || scope.resolved.kind === 'trash'
  const indexKey = searchIndexKeyOf(scope, request, options.cacheGeneration)
  const persistedKey = searchIndexKeyOf(scope, request, undefined)

  let led = false
  let scanRows: ReadonlyMap<string, ZoteroSearchItem> | undefined
  let rescanRows: ReadonlyMap<string, ZoteroSearchItem> | undefined
  // The scan reads the whole candidate stream; two identical listings in
  // flight (the panel's refresh racing a paging read) share one scan. Only the
  // caller that ran it keeps the downloaded rows for the fresh-scan fast path;
  // a sharing caller serves its page through the batched read-back, exactly
  // like a cache hit.
  const loadIndex = async (loadSignal: AbortSignal): Promise<FilteredIndex> => {
    const scan = await scanFilteredIndex(
      deps,
      scope,
      request,
      library,
      includeTrashed,
      loadSignal,
      options,
    )
    scanRows ??= scan.rows
    rescanRows = scan.rows
    led = true
    loadSignal.throwIfAborted()
    await deps.searchCaches.persistent?.write(persistedKey, scan.index).catch(() => undefined)
    loadSignal.throwIfAborted()
    return scan.index
  }
  const memory = deps.searchCaches.filtered.get(indexKey)
  if (memory !== undefined)
    deps.sink?.debug('search.filtered.cache', 'Filtered search cache hit', { layer: 'memory' })
  let index =
    memory ??
    (await sharedRead<FilteredSearchIndex>({
      cache: deps.searchCaches.filtered,
      inFlight: deps.searchCaches.filteredInFlight,
      keys: {
        flightKey: indexKey,
        find: () => deps.searchCaches.filtered.get(indexKey),
        store: () => [indexKey],
      },
      ...(signal === undefined ? {} : { signal }),
      load: async (loadSignal) => {
        // Generation 0 is a fresh panel or a new instance; only that generation
        // may reuse the persisted scan.
        const store =
          (options.cacheGeneration ?? 0) === 0 ? deps.searchCaches.persistent : undefined
        const disk = await store?.readRevision(persistedKey).catch(() => undefined)
        if (store !== undefined && disk !== undefined) {
          const revision = await listingRevision(
            deps.client,
            scope.path,
            buildSearchParams(request),
            scope.serverId,
            loadSignal,
          )
          if (
            revision.serverId === disk.serverId &&
            revision.libraryVersion === disk.libraryVersion
          ) {
            deps.sink?.debug('search.filtered.cache', 'Filtered search cache hit', {
              layer: 'disk',
            })
            return {
              ...disk,
              page: (request) => store.readPage(persistedKey, disk, request).catch(() => undefined),
            }
          }
        }
        return await loadIndex(loadSignal)
      },
    }))
  // Only the caller that actually ran the scan has rows for the fresh-scan
  // fast path. A caller that joined another flight behaves exactly like a
  // cache hit, including the drift branch below.
  const rescanned = led

  /** Serve one page from an index; `undefined` means the index drifted. */
  const servePage = async (
    pageIndex: FilteredSearchIndex,
    rows?: ReadonlyMap<string, ZoteroSearchItem>,
  ): Promise<ZoteroSearchResult | undefined> => {
    let pageKeys: string[]
    let total: number
    if ('page' in pageIndex) {
      signal?.throwIfAborted()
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
    const shaped = (items: ZoteroSearchItem[]): ZoteroSearchResult =>
      searchResultOf(
        scope.resolved,
        request,
        items,
        total,
        nextOffsetOf(request.offset, items.length, total),
      )
    if (rows !== undefined && pageKeys.every((key) => rows.has(key))) {
      // Fresh-scan fast path: the page's rows are the scan's own download, so
      // the result is self-consistent with the index by construction and the
      // per-key read-back (the trash path's row source and drift fence) has
      // nothing left to prove.
      return shaped(pageKeys.map((key) => rows.get(key)!))
    }
    let provenVersion: number | undefined
    const mayReuseRows =
      includeTrashed &&
      pageKeys.some(
        (key) =>
          deps.searchCaches.trashedRows.get(
            trashedSearchRowKey(library, pageIndex.serverId, key, pageIndex.libraryVersion),
          ) !== undefined,
      )
    if (
      (mayReuseRows || pageKeys.length === 0) &&
      pageIndex.serverId !== undefined &&
      pageIndex.libraryVersion !== undefined
    ) {
      const revision = await listingRevision(
        deps.client,
        scope.path,
        buildSearchParams(request),
        scope.serverId,
        signal,
      )
      if (
        revision.serverId !== pageIndex.serverId ||
        revision.libraryVersion !== pageIndex.libraryVersion
      )
        return undefined
      provenVersion = revision.libraryVersion
    }
    let pageRows: Awaited<ReturnType<typeof searchRowsByKeys>>
    try {
      pageRows = await measurePerformance(
        deps.sink,
        'search.filtered.keys',
        () =>
          searchRowsByKeys(
            deps,
            library,
            pageIndex.serverId,
            pageKeys,
            includeTrashed,
            signal,
            pageIndex.libraryVersion,
            deps.searchCaches.trashedRows,
            provenVersion !== undefined,
          ),
        () => ({ keys: pageKeys.length, includeTrashed }),
      )
    } catch (error) {
      if (error instanceof ItemBatchVersionDriftError) return undefined
      throw error
    }
    const { byKey, libraryVersion } = pageRows
    if (includeTrashed && provenVersion !== undefined && pageKeys.length > 0) {
      const revision = await listingRevision(
        deps.client,
        scope.path,
        buildSearchParams(request),
        scope.serverId,
        signal,
      )
      if (revision.serverId !== pageIndex.serverId || revision.libraryVersion !== provenVersion)
        return undefined
    }
    const drifted =
      (pageIndex.libraryVersion !== undefined &&
        pageKeys.length > 0 &&
        libraryVersion !== pageIndex.libraryVersion) ||
      pageKeys.some((key) => !byKey.has(key))
    if (drifted) return undefined
    return shaped(pageKeys.map((key) => byKey.get(key)!))
  }

  let page = await servePage(index, rescanned ? scanRows : undefined)
  if (page === undefined) {
    deps.sink?.debug('search.filtered.drift', 'Filtered search revision changed')
    if (rescanned) {
      throw new ZoteroError(
        'The library changed while a filtered search page was served; retry the request.',
        ZOTERO_UNEXPECTED,
      )
    }
    deps.searchCaches.filtered.delete(indexKey)
    // The rescan is a new shared read: concurrent callers that both observe
    // the drift run one scan, and a caller that joins uses the read-back path.
    index = await sharedRead<FilteredSearchIndex>({
      cache: deps.searchCaches.filtered,
      inFlight: deps.searchCaches.filteredInFlight,
      keys: {
        flightKey: indexKey,
        find: () => deps.searchCaches.filtered.get(indexKey),
        store: () => [indexKey],
      },
      ...(signal === undefined ? {} : { signal }),
      load: loadIndex,
    })
    page = await servePage(index, rescanRows)
    if (page === undefined) {
      throw new ZoteroError(
        'The library changed while a filtered search page was served; retry the request.',
        ZOTERO_UNEXPECTED,
      )
    }
  }
  return page
}

/**
 * Scan the whole listing once and store the candidate facts. The candidate
 * scan and the attachment-presence walk run concurrently when the request
 * filters on attachment existence; each scan halves the configured
 * concurrency so the total stays inside the caller's budget.
 *
 * Rows normalize once as each page arrives. When the request reads trashed rows,
 * the normalized rows are retained in-request (bounded by
 * `ZOTERO_FILTERED_ROW_RETENTION`) so a fresh scan's first serve can skip
 * the per-key read-back; they never enter the stored index.
 */
async function scanFilteredIndex(
  deps: SearchDeps,
  scope: ResolvedScopeResult,
  request: ZoteroSearchRequest,
  library: SupportedLocalLibrary,
  includeTrashed: boolean,
  signal: AbortSignal | undefined,
  options: ZoteroSearchOptions,
): Promise<{ index: FilteredIndex; rows?: ReadonlyMap<string, ZoteroSearchItem> }> {
  const wantParents = request.hasAttachment !== undefined
  const scanConcurrency = wantParents
    ? Math.max(1, Math.floor(deps.limits.searchConcurrency / 2))
    : deps.limits.searchConcurrency
  let retained: Map<string, ZoteroSearchItem> | undefined = includeTrashed ? new Map() : undefined
  let rowsSeen = 0
  let pagesSeen = 0
  const scanPromise = measurePerformance(
    deps.sink,
    'search.filtered.scan',
    () =>
      readPagesConcurrentlyFolded(
        deps.client,
        scope.path,
        // The scan's own offset/limit are placeholders: every page re-windows
        // the clone at the standard listing size.
        buildSearchParams(request),
        scope.serverId,
        signal,
        { body: 'filtered search candidates', page: 'filtered search candidates' },
        scanConcurrency,
        (rows, _offset, serverId) => {
          pagesSeen += 1
          rowsSeen += rows.length
          if (rowsSeen > ZOTERO_FILTERED_ROW_RETENTION) retained = undefined
          return rows.map((row): FilteredCandidate => {
            const item = normalizeSearchItem(row, {
              library,
              ...(serverId === undefined ? {} : { serverId }),
            })
            const key = parseRef(item.ref).key
            retained?.set(key, item)
            return { key, year: item.year }
          })
        },
      ),
    () => ({ pages: pagesSeen, rows: rowsSeen }),
  )
  const parentScan = () =>
    attachmentParentKeys(deps, deps.searchCaches, library, scope.serverId, includeTrashed, {
      cacheGeneration: options.cacheGeneration,
      signal,
      concurrency: scanConcurrency,
    })
  const parentsPromise = wantParents && deps.limits.searchConcurrency > 1 ? parentScan() : undefined
  // A scan that rejects first (an aborted caller, a version drift) must not
  // leave the concurrent walk's rejection unconsumed; awaiting it below still
  // surfaces the original rejection.
  if (parentsPromise !== undefined) void parentsPromise.catch(() => undefined)
  const scanned = await scanPromise
  let parentSet: ReadonlySet<string> | undefined
  if (wantParents) {
    const fetched = await (parentsPromise ?? parentScan())
    const drifted =
      scanned.libraryVersion !== undefined &&
      fetched.libraryVersion !== undefined &&
      fetched.libraryVersion !== scanned.libraryVersion
    if (drifted && fetched.fromCache) {
      // A stored presence set read through an older revision: drop it and
      // re-read once before giving up.
      deps.searchCaches.attachmentParents.delete(
        attachmentParentsCacheKey(library, scope.serverId, includeTrashed, options.cacheGeneration),
      )
      const refetched = await attachmentParentKeys(
        deps,
        deps.searchCaches,
        library,
        scope.serverId,
        includeTrashed,
        { cacheGeneration: options.cacheGeneration, signal, concurrency: scanConcurrency },
      )
      if (
        scanned.libraryVersion !== undefined &&
        refetched.libraryVersion !== undefined &&
        refetched.libraryVersion !== scanned.libraryVersion
      ) {
        throw new ZoteroError(
          'The library changed while attachment presence was indexed; retry the request.',
          ZOTERO_UNEXPECTED,
        )
      }
      parentSet = refetched.parents
    } else if (drifted) {
      throw new ZoteroError(
        'The library changed while attachment presence was indexed; retry the request.',
        ZOTERO_UNEXPECTED,
      )
    } else {
      parentSet = fetched.parents
    }
  }
  const candidates = scanned.pages.flatMap((page) => page.value)
  return {
    index: {
      candidates:
        parentSet === undefined
          ? candidates
          : candidates.map((candidate) => ({
              key: candidate.key,
              year: candidate.year,
              hasAttachment: parentSet.has(candidate.key),
            })),
      ...(scanned.serverId !== undefined ? { serverId: scanned.serverId } : {}),
      ...(scanned.libraryVersion !== undefined ? { libraryVersion: scanned.libraryVersion } : {}),
      fetchedAt: Date.now(),
    },
    rows: retained,
  }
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
 * stopping at `maxNoteScanRecords`. The provider uses a 100-row batch as a
 * bounded scanning policy; the Local API itself has no default/maximum
 * limit for local requests, so fewer rows than requested reliably means EOF.
 * Note scan uses `/{libraryPrefix}/items` (not `/items/top`) so child notes
 * are included. `truncated` is true only when the cap stopped the scan with
 * notes still unread: a short page is EOF, and a scan that filled the cap
 * exactly is decided by a one-row probe at the cursor, because a library
 * whose note count divides the cap must not read as truncated.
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
  const readRows = async (start: number, limit: number): Promise<readonly unknown[]> => {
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
    return rows
  }
  let scanned = 0
  let start = 0
  let endedByEof = false
  let changed = false
  const initialMembershipCount = Object.keys(index.memberships).length
  while (scanned < cap) {
    const wanted = Math.min(ZOTERO_LIST_PAGE_ROWS, cap - scanned)
    const pageKey = `${start}:${wanted}`
    let rows = index.pages[pageKey]
    if (rows === undefined) {
      rows = (await readRows(start, wanted)).map(indexNoteRow)
      if (proven) {
        index.pages[pageKey] = rows
        changed = true
      }
    }
    if (rows.length === 0) {
      endedByEof = true
      break
    }
    scanned += rows.length
    start += rows.length
    if (await shouldStop(rows, serverId, proven ? primaryVersion : undefined, index.memberships))
      break
    // Fewer rows than requested means the library has no more notes.
    if (rows.length < wanted) {
      endedByEof = true
      break
    }
  }
  let truncated = false
  if (!endedByEof && scanned >= cap) {
    // The cap ended the scan on a full page, so EOF was never observed: one
    // one-row probe at the cursor decides between "more notes exist" and
    // "the library ends exactly here". Without it, a library whose note
    // count divides the cap would report a truncation that never happened.
    const rest = await readRows(start, 1)
    truncated = rest.length > 0
  }
  signal?.throwIfAborted()
  if (truncated) {
    await discardIndex()
  } else if (proven && (cached !== undefined || changed)) {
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
    !Object.entries(pages).every(
      ([key, rows]) =>
        /^\d+:\d+$/.test(key) &&
        Array.isArray(rows) &&
        rows.length <= Number(key.split(':')[1]) &&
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
        }),
    )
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
