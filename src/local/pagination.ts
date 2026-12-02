/**
 * Shared pagination plumbing for every server-paged listing: the honest
 * `Total-Results` read and the next-page cursor. Search, browse, and the
 * changes diffs all page the same way, so the invariant lives in one place:
 * a listing without a valid total fails loud instead of guessing.
 * @module dsh-zotero/local/pagination
 */

import { numericHeader } from './wire.js'
import { ZOTERO_RESPONSE_TOO_LARGE, ZOTERO_UNEXPECTED, ZoteroError } from '../errors.js'
import {
  ZOTERO_ITEMKEY_BATCH,
  ZOTERO_LIBRARY_VERSION_HEADER,
  ZOTERO_LIST_PAGE_ROWS,
  ZOTERO_TOTAL_RESULTS_HEADER,
} from '../constants.js'
import { assertServerIdMatches, serverIdFromHeaders } from './identity.js'
import { mapWithConcurrency } from '../concurrency.js'
import type { ZoteroHttpClient } from '../http-client.js'
import { isObjectKey } from '../json.js'

/** Read the server and library revision from response headers. */
export async function listingRevision(
  client: ZoteroHttpClient,
  path: string,
  params: URLSearchParams,
  serverId: string | undefined,
  signal: AbortSignal | undefined,
): Promise<{ serverId?: string; libraryVersion?: number }> {
  const query = setPage(new URLSearchParams(params), 0, 1)
  query.set('format', 'keys')
  const { headers } = await client.get(path, query, { signal, serverId })
  const observed = serverIdFromHeaders(headers)
  assertServerIdMatches(observed, serverId)
  return {
    serverId: observed,
    libraryVersion: numericHeader(headers, ZOTERO_LIBRARY_VERSION_HEADER),
  }
}

/** Parse a complete, ordered `format=keys` response, including an empty set. */
export function requireCompleteKeys(body: string, headers: Headers, what: string): string[] {
  const keys = requireKeyRows(body, what)
  if (keys.length !== requireTotalResults(headers, what))
    throw new ZoteroError(`Zotero returned an invalid key listing for ${what}`, ZOTERO_UNEXPECTED)
  return keys
}

function requireKeyRows(body: string, what: string): string[] {
  const text = body.replace(/\r?\n$/, '')
  const keys = text === '' ? [] : text.split(/\r?\n/)
  if (new Set(keys).size !== keys.length || !keys.every(isObjectKey))
    throw new ZoteroError(`Zotero returned an invalid key listing for ${what}`, ZOTERO_UNEXPECTED)
  return keys
}

/** Full-library scans refuse implausible headers and pathological tiny-page walks. */
export const MAX_LISTING_ROWS = 1_000_000
export const MAX_LISTING_PAGES = 10_000

/** One consistent listing could not be assembled across response windows. */
export class ListingVersionDriftError extends ZoteroError {
  constructor(what: string) {
    super(
      `Zotero's library version changed during the ${what}; the listing cannot be assembled.`,
      ZOTERO_UNEXPECTED,
    )
  }
}

/** Read a dynamic listing's ordered keys even when it exceeds the response byte cap. */
export async function readOrderedKeyListing(
  client: ZoteroHttpClient,
  path: string,
  params: URLSearchParams,
  expected: { serverId: string | undefined; libraryVersion: number | undefined },
  what: string,
  signal: AbortSignal,
): Promise<readonly string[] | undefined> {
  const query = new URLSearchParams(params)
  query.set('format', 'keys')
  const keys = new Set<string>()
  let total: number | undefined
  let limit = MAX_LISTING_ROWS
  for (let attempts = 0; attempts < MAX_LISTING_PAGES; attempts++) {
    signal.throwIfAborted()
    const response = await client
      .get(path, setPage(new URLSearchParams(query), keys.size, limit), {
        serverId: expected.serverId,
        signal,
      })
      .catch((error: unknown) => {
        if (limit > 1 && error instanceof ZoteroError && error.code === ZOTERO_RESPONSE_TOO_LARGE)
          return undefined
        throw error
      })
    if (response === undefined) {
      limit = Math.min(5_000, Math.floor(limit / 2))
      continue
    }
    const { body, headers } = response
    if (
      serverIdFromHeaders(headers) !== expected.serverId ||
      numericHeader(headers, ZOTERO_LIBRARY_VERSION_HEADER) !== expected.libraryVersion
    )
      return undefined
    const pageTotal = requireTotalResults(headers, what)
    total ??= pageTotal
    if (pageTotal !== total) return undefined
    const page = requireKeyRows(body, what)
    const next = nextOffsetOrFail(keys.size, page.length, total, what, limit)
    if (keys.size === 0 && next === undefined) return page
    for (const key of page) {
      if (keys.has(key)) return undefined
      keys.add(key)
    }
    if (next === undefined) return [...keys]
  }
  throw new ZoteroError(
    `Zotero exceeded the ${MAX_LISTING_PAGES}-page limit for ${what}.`,
    ZOTERO_UNEXPECTED,
  )
}

/**
 * Read and validate the `Total-Results` header a server-paged list endpoint
 * must report. A missing or malformed header fails loud: pagination without
 * an honest total would silently under-report.
 */
export function requireTotalResults(headers: Headers, what: string): number {
  // `Headers.get` is case-insensitive; one lookup covers both spellings.
  const total = numericHeader(headers, ZOTERO_TOTAL_RESULTS_HEADER)
  if (total === undefined || total > MAX_LISTING_ROWS) {
    throw new ZoteroError(
      `Zotero did not return a valid Total-Results header for ${what}`,
      ZOTERO_UNEXPECTED,
    )
  }
  return total
}

/**
 * Read and validate the `Last-Modified-Version` header a navigation listing or
 * collection read must report. A navigation page without an honest library
 * version cannot be fenced against a snapshot that moved underneath it, so the
 * read fails loud instead of inventing one.
 */
export function requireLibraryVersionHeader(headers: Headers, what: string): number {
  const version = numericHeader(headers, ZOTERO_LIBRARY_VERSION_HEADER)
  if (version === undefined) {
    throw new ZoteroError(
      `Zotero did not return a valid Last-Modified-Version header for ${what}`,
      ZOTERO_UNEXPECTED,
    )
  }
  return version
}

/**
 * Require a listing body to be an array. A non-array is a contract breach,
 * not an empty page: folding it to `[]` would silently under-report and can
 * stall pagination against a non-zero total.
 * @param json - the response body.
 * @param what - the listing name for the error message.
 * @returns the array body.
 */
export function requireArrayBody(json: unknown, what: string): unknown[] {
  if (!Array.isArray(json)) {
    throw new ZoteroError(`Zotero returned a non-array body for ${what}`, ZOTERO_UNEXPECTED)
  }
  return json
}

/**
 * The next page's offset, or undefined when this page reached the reported
 * total. Omitting (rather than null) keeps the result a pure lossless-JSON
 * value for the tool output snapshot.
 *
 * This is the client-sliced spelling: an empty slice simply means the request
 * started past the end of a list the caller already has in full. A page read
 * off the server must use {@link nextOffsetOrFail} instead, where an empty
 * page with range left is a body/header mismatch, not an ending.
 */
export function nextOffsetOf(
  offset: number,
  returnedCount: number,
  total: number,
): number | undefined {
  if (returnedCount === 0) return undefined
  return offset + returnedCount < total ? offset + returnedCount : undefined
}

/**
 * The next page's offset for a server-paged listing, failing loud when the
 * body contradicts the header.
 *
 * A server that reports `Total-Results: 500` and then answers an in-range page
 * with zero rows has not ended the listing; it has breached the contract the
 * total is. Silently terminating there reports a truncated result as a
 * complete one, and the model cannot tell the difference.
 * @param offset - the offset this page was requested at.
 * @param returnedCount - how many rows the body carried.
 * @param total - the `Total-Results` total this page was measured against.
 * @param what - the listing name for the error message.
 * @returns the next page's offset, or undefined at the end of the listing.
 */
export function nextOffsetOrFail(
  offset: number,
  returnedCount: number,
  total: number,
  what: string,
  limit?: number,
): number | undefined {
  if (
    (returnedCount > 0 && offset + returnedCount > total) ||
    (limit !== undefined && returnedCount > limit)
  )
    throw new ZoteroError(
      `Zotero returned a page beyond the reported window for ${what}.`,
      ZOTERO_UNEXPECTED,
    )
  if (returnedCount === 0 && offset < total) {
    throw new ZoteroError(
      `Zotero returned an empty page for ${what} at offset ${offset} but Total-Results is ${total}`,
      ZOTERO_UNEXPECTED,
    )
  }
  return nextOffsetOf(offset, returnedCount, total)
}

/**
 * Write the request's paging window onto the query. The Local API spells the
 * window `start`/`limit`, and every server-paged reader requests it the same
 * way; one setter keeps the wire spelling in one place.
 * @param params - the query being built.
 * @param offset - the page's first row.
 * @param limit - the page's row budget.
 * @returns the same `params`, for call-site readability.
 */
export function setPage(params: URLSearchParams, offset: number, limit: number): URLSearchParams {
  params.set('start', String(offset))
  params.set('limit', String(limit))
  return params
}

/**
 * Split inputs into `itemKey=`-sized batches: every batched read chunks at
 * `ZOTERO_ITEMKEY_BATCH`; wire.itemKeyList encodes each batch using the
 * spelling Zotero splits server-side
 * (`new Set(...split(','))`, `server_localAPI.js:1117-1129`).
 */
export function chunkItemKeyBatches<T>(items: readonly T[]): T[][] {
  const batches: T[][] = []
  for (let start = 0; start < items.length; start += ZOTERO_ITEMKEY_BATCH) {
    batches.push(items.slice(start, start + ZOTERO_ITEMKEY_BATCH))
  }
  return batches
}

/**
 * Walk one server-paged listing to its honest end: every page is read at the
 * standard window, identity-checked against the serving instance (identity
 * before shape: an answer from another instance is refused before its body
 * is judged), and shaped by the shared {@link requireArrayBody}/
 * {@link requireTotalResults} guards before {@link nextOffsetOrFail}
 * advances or ends the walk.
 *
 * The wire spelling of the query is fixed: each page builds a fresh
 * `URLSearchParams` from `initial`, applies the paging window, then hands the
 * params to `decorate` — so a caller's extra parameters land after
 * `start`/`limit` in insertion order, exactly as a hand-rolled loop spelled it.
 * @param client - the transport every page read rides.
 * @param path - the listing's path relative to the API base.
 * @param initial - query parameters every page carries before the window.
 * @param serverId - the serving instance the answer must match.
 * @param signal - caller cancellation, forwarded to every page read.
 * @param what - the listing's own label for body/total errors (`body`) and
 *   the cursor error (`page`); the two may legitimately differ.
 * @param decorate - optional per-page query addition, applied after the
 *   paging window (e.g. the annotation type filter).
 * @param onPage - consumes one validated page; may throw to end the walk.
 */
export async function readAllPages(
  client: ZoteroHttpClient,
  path: string,
  initial: Record<string, string>,
  serverId: string,
  signal: AbortSignal | undefined,
  what: { readonly body: string; readonly page: string },
  decorate: ((params: URLSearchParams) => void) | undefined,
  onPage: (rows: readonly unknown[], headers: Headers) => void,
): Promise<void> {
  let offset = 0
  let expectedTotal: number | undefined
  let expectedVersion: number | undefined
  let pages = 0
  for (;;) {
    if (++pages > MAX_LISTING_PAGES)
      throw new ZoteroError(
        `Zotero exceeded the ${MAX_LISTING_PAGES}-page limit for ${what.page}.`,
        ZOTERO_UNEXPECTED,
      )
    const params = setPage(new URLSearchParams(initial), offset, ZOTERO_LIST_PAGE_ROWS)
    decorate?.(params)
    const { json, headers } = await client.getJson<unknown>(path, params, { serverId, signal })
    assertServerIdMatches(serverIdFromHeaders(headers), serverId)
    const page = requireArrayBody(json, what.body)
    const total = requireTotalResults(headers, what.body)
    const version = numericHeader(headers, ZOTERO_LIBRARY_VERSION_HEADER)
    if (page.length > ZOTERO_LIST_PAGE_ROWS || page.length > Math.max(0, total - offset))
      throw new ZoteroError(
        `Zotero returned a page beyond the reported window for ${what.page}.`,
        ZOTERO_UNEXPECTED,
      )
    if (pages === 1) {
      expectedTotal = total
      expectedVersion = version
    } else if (expectedTotal !== total || expectedVersion !== version)
      throw new ZoteroError(`Zotero's listing changed during ${what.page}.`, ZOTERO_UNEXPECTED)
    onPage(page, headers)
    const next = nextOffsetOrFail(offset, page.length, total, what.page)
    if (next === undefined) return
    offset = next
  }
}

/**
 * Read every page of one listing concurrently, fold each page as it arrives,
 * and return the folded pages in listing order. Page 0 measures both the
 * `Total-Results` window and the window size the server actually honors, so a
 * server capped below `ZOTERO_LIST_PAGE_ROWS` is walked at its own stride
 * rather than skipping the rows between the cap and 100. A short middle page
 * leaves a gap that is repaired at the exact missing offset; the assembled
 * row count must equal the reported total.
 *
 * Every page keeps the shared guards: identity, array body, honest total, the
 * empty-page breach, an overlong-page refusal, and the same
 * `Last-Modified-Version` fence.
 * @param client - the transport every page read rides.
 * @param path - the listing's path relative to the API base.
 * @param initial - the query every page carries; cloned per page.
 * @param serverId - the instance claim, if the caller carries one.
 * @param signal - caller cancellation, forwarded to every page read.
 * @param what - the listing's own label for body/total errors.
 * @param concurrency - the bounded pool size for the non-first pages.
 * @param fold - folds one page into the caller's compact value, releasing the
 *   raw rows as soon as the page is validated.
 * @returns the folded pages, the measured total, the serving instance, and
 *   the library version the listing was read through.
 */
export async function readPagesConcurrentlyFolded<T>(
  client: ZoteroHttpClient,
  path: string,
  initial: URLSearchParams,
  serverId: string | undefined,
  signal: AbortSignal | undefined,
  what: { readonly body: string; readonly page: string },
  concurrency: number,
  fold: (rows: readonly unknown[], offset: number, serverId: string | undefined) => T,
  scanWindow = ZOTERO_LIST_PAGE_ROWS,
): Promise<{
  pages: { offset: number; value: T }[]
  total: number
  serverId?: string
  libraryVersion?: number
}> {
  const versionOf = (headers: Headers): number | undefined =>
    numericHeader(headers, ZOTERO_LIBRARY_VERSION_HEADER)
  let pagesRead = 0
  const readPage = async (offset: number, limit: number, poolSignal: AbortSignal | undefined) => {
    if (++pagesRead > MAX_LISTING_PAGES)
      throw new ZoteroError(
        `Zotero exceeded the ${MAX_LISTING_PAGES}-page limit for ${what.page}.`,
        ZOTERO_UNEXPECTED,
      )
    return await client.getJson<unknown>(
      path,
      setPage(new URLSearchParams(initial.toString()), offset, limit),
      {
        signal: poolSignal,
        serverId,
      },
    )
  }
  const first = await readPage(0, ZOTERO_LIST_PAGE_ROWS, signal)
  let observed = serverIdFromHeaders(first.headers, serverId)
  assertServerIdMatches(observed, serverId)
  const version = versionOf(first.headers)
  const firstRows = requireArrayBody(first.json, what.body)
  const total = requireTotalResults(first.headers, what.body)
  if (firstRows.length > ZOTERO_LIST_PAGE_ROWS || firstRows.length > total) {
    throw new ZoteroError(
      `Zotero returned ${firstRows.length} rows for ${what.page} at offset 0 but the window is ${ZOTERO_LIST_PAGE_ROWS}`,
      ZOTERO_UNEXPECTED,
    )
  }
  nextOffsetOrFail(0, firstRows.length, total, what.page)
  const pages: { offset: number; value: T }[] = [{ offset: 0, value: fold(firstRows, 0, observed) }]
  let rowsRead = firstRows.length
  if (firstRows.length === 0) {
    return { pages, total, serverId: observed ?? undefined, libraryVersion: version }
  }

  const readWindow = async (
    offset: number,
    requested: number,
    poolSignal: AbortSignal | undefined,
  ): Promise<readonly unknown[]> => {
    const response = await readPage(offset, requested, poolSignal).catch((error: unknown) => {
      if (
        requested > ZOTERO_LIST_PAGE_ROWS &&
        error instanceof ZoteroError &&
        error.code === ZOTERO_RESPONSE_TOO_LARGE
      ) {
        return undefined
      }
      throw error
    })
    if (response === undefined) {
      return await readWindow(
        offset,
        Math.max(ZOTERO_LIST_PAGE_ROWS, Math.floor(requested / 2)),
        poolSignal,
      )
    }
    const { json, headers } = response
    const pageServerId = serverIdFromHeaders(headers, observed)
    assertServerIdMatches(pageServerId, observed)
    observed ??= pageServerId
    const pageRows = requireArrayBody(json, what.body)
    if (pageRows.length > requested) {
      throw new ZoteroError(
        `Zotero returned ${pageRows.length} rows for ${what.page} at offset ${offset} but the window is ${requested}`,
        ZOTERO_UNEXPECTED,
      )
    }
    nextOffsetOrFail(offset, pageRows.length, total, what.page)
    if (versionOf(headers) !== version || requireTotalResults(headers, what.body) !== total) {
      throw new ListingVersionDriftError(what.page)
    }
    return pageRows
  }

  let window = firstRows.length
  if (scanWindow > window && window === ZOTERO_LIST_PAGE_ROWS && total >= 10 * window) {
    // Zotero sorts the full matching set before slicing each response. A
    // larger window avoids repeating that work for every 100 rows. Learn
    // the server's effective cap before scheduling the remaining offsets.
    const observedBytes =
      numericHeader(first.headers, 'content-length') ?? Buffer.byteLength(JSON.stringify(firstRows))
    const estimatedPages = Math.floor(client.maxResponseBytes / (2 * observedBytes))
    const expandedWindow = Math.min(total - rowsRead, scanWindow, estimatedPages * window)
    if (expandedWindow > window) {
      const expanded = await readWindow(rowsRead, expandedWindow, signal)
      pages.push({ offset: rowsRead, value: fold(expanded, rowsRead, observed) })
      rowsRead += expanded.length
      window = expanded.length
    }
  }
  if (pagesRead + Math.ceil((total - rowsRead) / window) > MAX_LISTING_PAGES)
    throw new ZoteroError(
      `Zotero exceeded the ${MAX_LISTING_PAGES}-page limit for ${what.page}.`,
      ZOTERO_UNEXPECTED,
    )
  const windows: { offset: number; limit: number }[] = []
  for (let offset = rowsRead; offset < total; offset += window) {
    windows.push({ offset, limit: Math.min(window, total - offset) })
  }
  const results = await mapWithConcurrency(
    windows,
    Math.max(1, concurrency),
    async (entry, poolSignal) => {
      const rows = await readWindow(entry.offset, entry.limit, poolSignal)
      return {
        offset: entry.offset,
        requested: entry.limit,
        count: rows.length,
        value: fold(rows, entry.offset, observed),
      }
    },
    { signal },
  )
  results.sort((a, b) => a.offset - b.offset)
  const gaps: { start: number; end: number }[] = []
  for (const result of results) {
    pages.push({ offset: result.offset, value: result.value })
    rowsRead += result.count
    if (result.count < result.requested) {
      gaps.push({
        start: result.offset + result.count,
        end: result.offset + result.requested,
      })
    }
  }
  gaps.sort((a, b) => a.start - b.start)
  // The repair loop closes every gap by construction: an empty page or an
  // overlong repair page throws above, and the cursor only advances by the
  // rows actually read, so `rowsRead` ends at exactly `total`.
  for (const gap of gaps) {
    let cursor = gap.start
    while (cursor < gap.end) {
      const remaining = gap.end - cursor
      const rows = await readWindow(cursor, remaining, signal)
      if (rows.length === 0) {
        throw new ZoteroError(
          `Zotero returned an empty repair page for ${what.page} at offset ${cursor} but ${remaining} rows are missing`,
          ZOTERO_UNEXPECTED,
        )
      }
      pages.push({ offset: cursor, value: fold(rows, cursor, observed) })
      rowsRead += rows.length
      cursor += rows.length
    }
  }
  pages.sort((a, b) => a.offset - b.offset)
  if (rowsRead !== total) {
    throw new ZoteroError(
      `Zotero returned ${rowsRead} rows for ${what.page} but reported ${total}.`,
      ZOTERO_UNEXPECTED,
    )
  }
  return { pages, total, serverId: observed ?? undefined, libraryVersion: version }
}
