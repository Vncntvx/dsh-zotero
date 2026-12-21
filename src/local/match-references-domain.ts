/** Local-only reference reconciliation for BibTeX-like inputs. */

import { deepEqualJson, type JsonValue } from '@deepseek-ai/dsh-util-values'
import { mapWithConcurrency } from '../concurrency.js'
import { ZOTERO_LIST_PAGE_ROWS } from '../constants.js'
import {
  normalizeAuthorForAlignment,
  normalizeDoiForAlignment,
  normalizeTitleForAlignment,
  normalizeYearForAlignment,
} from '../export-mapping.js'
import { ZoteroError, ZOTERO_INVALID_ARGUMENT, ZOTERO_UNEXPECTED } from '../errors.js'
import type { ZoteroHttpClient } from '../http-client.js'
import { normalizeSearchItem } from '../normalize-search.js'
import { libraryPrefix, parseRef, PERSONAL_LIBRARY } from '../refs.js'
import { requireAgreedServerId } from './identity.js'
import type { LocalApiLimits } from './limits.js'
import { readPagesConcurrentlyFolded } from './pagination.js'
import { buildSearchParams } from './search-query.js'
import { itemsSegmentFor } from './scope-paths.js'
import type {
  ZoteroMatchReferenceInput,
  ZoteroMatchReferenceCandidate,
  ZoteroMatchReferenceResult,
  ZoteroMatchReferencesRequest,
  ZoteroMatchReferencesResult,
  ZoteroSearchRequest,
  ZoteroSearchResult,
  ZoteroSearchItem,
} from '../types.js'

export const MATCH_REFERENCES_MAX = 50

function clean(value: string | undefined): string | undefined {
  const trimmed = value?.trim()
  return trimmed === undefined || trimmed === '' ? undefined : trimmed
}

function titleOf(input: ZoteroMatchReferenceInput): string | undefined {
  return normalizeTitleForAlignment(clean(input.title))
}

function authorsOf(input: ZoteroMatchReferenceInput): string[] {
  return (input.authors ?? []).map((author) => author.trim()).filter(Boolean)
}

export function referenceCandidateOf(
  detail: ZoteroSearchItem,
  method: ZoteroMatchReferenceCandidate['matchMethod'],
  confidence: 'high' | 'medium' | 'low',
): ZoteroMatchReferenceCandidate {
  return {
    ref: detail.ref,
    ...(detail.citationKey === undefined ? {} : { citationKey: detail.citationKey }),
    ...(detail.citationKeySource === undefined
      ? {}
      : { citationKeySource: detail.citationKeySource }),
    title: detail.title,
    ...(detail.authors === undefined ? {} : { authors: detail.authors }),
    ...(detail.year === undefined ? {} : { year: detail.year }),
    ...(detail.doi === undefined ? {} : { doi: detail.doi }),
    ...(detail.venue === undefined ? {} : { venue: detail.venue }),
    ...(detail.citationKeyConflict === undefined
      ? {}
      : { citationKeyConflict: detail.citationKeyConflict }),
    matchMethod: method,
    confidence,
  }
}

export function referenceFieldDiffOf(
  input: ZoteroMatchReferenceInput,
  candidate: ZoteroMatchReferenceCandidate,
): ZoteroMatchReferenceResult['fieldDiff'] {
  const diff: NonNullable<ZoteroMatchReferenceResult['fieldDiff']> = {}
  const changed = <T extends JsonValue>(
    expected: T | undefined,
    actual: T | undefined,
  ): { input: T; zotero: T } | undefined => {
    if (expected === undefined || actual === undefined || deepEqualJson(expected, actual))
      return undefined
    return { input: expected, zotero: actual }
  }
  const title = changed(clean(input.title), candidate.title)
  const doi = changed(
    normalizeDoiForAlignment(clean(input.doi)),
    normalizeDoiForAlignment(candidate.doi),
  )
  const year = changed(input.year, candidate.year)
  const inputAuthors = input.authors ? authorsOf(input) : undefined
  const normalizedAuthors = (authors: readonly string[] | undefined) =>
    authors?.map(normalizeAuthorForAlignment)
  const authors = deepEqualJson(
    normalizedAuthors(inputAuthors),
    normalizedAuthors(candidate.authors),
  )
    ? undefined
    : changed(inputAuthors, candidate.authors)
  const venue = changed(clean(input.venue), candidate.venue)
  if (title) diff.title = title
  if (doi) diff.doi = doi
  if (year) diff.year = year
  if (authors) diff.authors = authors
  if (venue) diff.venue = venue
  return Object.keys(diff).length === 0 ? undefined : diff
}

/**
 * Zotero's quick-search modes do not index DOI fields. List every top-level
 * metadata page once for this reconciliation call through the shared
 * concurrent page walker, then retain only exact DOI hits. The walker's
 * per-page fences (window honesty, Total-Results, per-page library version)
 * make an incomplete or shifting scan fail closed instead of turning an
 * unseen DOI into `notFound` or a false unique match.
 */
async function candidatesByDoi(
  deps: { client: ZoteroHttpClient; limits: LocalApiLimits },
  dois: ReadonlySet<string>,
  signal?: AbortSignal,
): Promise<{
  matches: Map<string, ZoteroSearchItem[]>
  serverId?: string
  libraryVersion?: number
}> {
  const matches = new Map([...dois].map((doi) => [doi, [] as ZoteroSearchItem[]]))
  if (matches.size === 0) return { matches }
  // The sweep's scope is fixed: the whole top-level personal library, the
  // same listing the search layer spells for a `{kind:'library'}` scope and
  // the search request's own parameter serialization.
  const path = `${libraryPrefix(PERSONAL_LIBRARY)}/${itemsSegmentFor('top')}`
  const seenKeys = new Set<string>()
  const { serverId, libraryVersion } = await readPagesConcurrentlyFolded(
    deps.client,
    path,
    buildSearchParams({
      query: '',
      mode: 'metadata',
      scope: { kind: 'library' },
      sort: 'dateModified',
      direction: 'desc',
      offset: 0,
      limit: ZOTERO_LIST_PAGE_ROWS,
      itemLevel: 'top',
    }),
    undefined,
    signal,
    { body: 'DOI lookup listing', page: 'DOI lookup' },
    deps.limits.searchConcurrency,
    (rows, _offset, serverId) => {
      for (const row of rows) {
        const item = normalizeSearchItem(row, {
          library: PERSONAL_LIBRARY,
          ...(serverId === undefined ? {} : { serverId }),
        })
        const key = parseRef(item.ref).key
        if (seenKeys.has(key)) {
          throw new ZoteroError(
            'Zotero returned a repeated item key during the DOI lookup; the listing cannot be assembled.',
            ZOTERO_UNEXPECTED,
          )
        }
        seenKeys.add(key)
        const doi = normalizeDoiForAlignment(item.doi)
        if (doi !== undefined) matches.get(doi)?.push(item)
      }
      return null
    },
  )
  return { matches, serverId, libraryVersion }
}

export function validateReferenceInputs(references: readonly ZoteroMatchReferenceInput[]): void {
  if (references.length === 0 || references.length > MATCH_REFERENCES_MAX) {
    throw new ZoteroError(
      `references must contain 1-${MATCH_REFERENCES_MAX} entries`,
      ZOTERO_INVALID_ARGUMENT,
    )
  }
  const ids = new Set<string>()
  for (const input of references) {
    if (input.inputId.trim() === '' || ids.has(input.inputId.trim())) {
      throw new ZoteroError(
        'references.inputId values must be non-empty and unique',
        ZOTERO_INVALID_ARGUMENT,
      )
    }
    ids.add(input.inputId.trim())
    if (clean(input.doi) === undefined && titleOf(input) === undefined) {
      throw new ZoteroError('each reference must provide a DOI or title', ZOTERO_INVALID_ARGUMENT)
    }
  }
}

export async function matchReferences(
  deps: {
    search: (request: ZoteroSearchRequest, signal?: AbortSignal) => Promise<ZoteroSearchResult>
    client: ZoteroHttpClient
    limits: LocalApiLimits
  },
  request: ZoteroMatchReferencesRequest,
  signal?: AbortSignal,
  complete = false,
): Promise<ZoteroMatchReferencesResult> {
  validateReferenceInputs(request.references)
  const doiValues = new Set(
    request.references
      .map((input) => normalizeDoiForAlignment(clean(input.doi)))
      .filter((doi): doi is string => doi !== undefined),
  )
  const doi = await candidatesByDoi(deps, doiValues, signal)
  const doiMatches = doi.matches
  let { serverId, libraryVersion } = doi
  if (complete && doiValues.size > 0 && libraryVersion === undefined)
    throw new ZoteroError('Zotero did not version the DOI candidate listing.', ZOTERO_UNEXPECTED)
  const searches = new Map<string, Promise<{ items: ZoteroSearchItem[]; incomplete: boolean }>>()
  const searchBy = (query: string, signal: AbortSignal) => {
    let search = searches.get(query)
    if (search === undefined) {
      const request: ZoteroSearchRequest = {
        query,
        mode: 'metadata',
        scope: { kind: 'library' },
        sort: 'dateModified',
        direction: 'desc',
        offset: 0,
        limit: Math.min(20, deps.limits.maxSearchResults),
        itemLevel: 'top',
      }
      search = complete
        ? readPagesConcurrentlyFolded(
            deps.client,
            `${libraryPrefix(PERSONAL_LIBRARY)}/${itemsSegmentFor('top')}`,
            buildSearchParams(request),
            serverId,
            signal,
            { body: 'reference candidates', page: 'reference candidates' },
            deps.limits.searchConcurrency,
            (rows, _offset, observed) =>
              rows.map((row) =>
                normalizeSearchItem(row, { library: PERSONAL_LIBRARY, serverId: observed }),
              ),
          ).then((listing) => {
            serverId = requireAgreedServerId(serverId, listing.serverId)
            const items = listing.pages.flatMap((page) => page.value)
            if (new Set(items.map((item) => parseRef(item.ref).key)).size !== items.length)
              throw new ZoteroError(
                'Zotero repeated a reference candidate across pages.',
                ZOTERO_UNEXPECTED,
              )
            if (listing.libraryVersion === undefined)
              throw new ZoteroError(
                'Zotero did not version the reference candidate listing.',
                ZOTERO_UNEXPECTED,
              )
            if (libraryVersion !== undefined && libraryVersion !== listing.libraryVersion)
              throw new ZoteroError(
                'The library changed during reference candidate discovery.',
                ZOTERO_UNEXPECTED,
              )
            libraryVersion = listing.libraryVersion
            return { items, incomplete: false }
          })
        : deps.search(request, signal).then((page) => ({
            items: page.items,
            incomplete: page.nextOffset !== undefined || page.total > page.returned,
          }))
      searches.set(query, search)
    }
    return search
  }

  const values = await mapWithConcurrency(
    request.references,
    8,
    async (input, poolSignal) => {
      let incompleteSearch = false
      const searchCandidates = async (query: string) => {
        const page = await searchBy(query, poolSignal)
        if (page.incomplete) incompleteSearch = true
        return page
      }
      const doi = normalizeDoiForAlignment(clean(input.doi))
      const firstQuery = clean(input.doi) ?? clean(input.bibKey) ?? clean(input.title)!
      let candidates =
        doi === undefined
          ? (await searchCandidates(firstQuery)).items
          : [...(doiMatches.get(doi) ?? [])]
      const hasExactDoi =
        doi !== undefined && candidates.some((item) => normalizeDoiForAlignment(item.doi) === doi)
      if (!hasExactDoi && clean(input.title) !== undefined && clean(input.title) !== firstQuery) {
        const titleResults = await searchCandidates(clean(input.title)!)
        const keyOf = (item: ZoteroSearchItem) => (complete ? parseRef(item.ref).key : item.ref)
        const byRef = new Map(candidates.map((item) => [keyOf(item), item]))
        for (const item of titleResults.items) byRef.set(keyOf(item), item)
        candidates = [...byRef.values()]
      }
      const title = titleOf(input)
      const inputAuthors = authorsOf(input)
        .map(normalizeAuthorForAlignment)
        .filter((value): value is string => value !== undefined)
      const scored = candidates
        .map((detail) => {
          const detailDoi = normalizeDoiForAlignment(detail.doi)
          const detailTitleClean = normalizeTitleForAlignment(detail.title)
          const doiMatch = doi !== undefined && detailDoi === doi
          const keyMatch =
            clean(input.bibKey) !== undefined &&
            clean(input.bibKey) === detail.citationKey &&
            (doi === undefined || detailDoi === undefined || doiMatch)
          const titleMatch = title !== undefined && detailTitleClean === title
          const yearMatch =
            input.year === undefined ||
            normalizeYearForAlignment(String(detail.year)) ===
              normalizeYearForAlignment(String(input.year))
          const detailAuthors = (detail.authors ?? [])
            .map(normalizeAuthorForAlignment)
            .filter((value): value is string => value !== undefined)
          const authorMatch =
            inputAuthors.length === 0 ||
            inputAuthors.every((author) => detailAuthors.includes(author))
          const venueMatch =
            clean(input.venue) === undefined ||
            normalizeTitleForAlignment(input.venue) === normalizeTitleForAlignment(detail.venue)
          const titleCanMatch =
            titleMatch && (doi === undefined || detailDoi === undefined || doiMatch)
          const score = doiMatch
            ? 1000
            : keyMatch
              ? 900
              : titleCanMatch
                ? 600 +
                  (yearMatch ? 60 : 0) +
                  (authorMatch && inputAuthors.length > 0 ? 40 : 0) +
                  (venueMatch && clean(input.venue) !== undefined ? 10 : 0)
                : 0
          const confidence =
            doiMatch || keyMatch
              ? ('high' as const)
              : titleCanMatch && yearMatch && authorMatch && inputAuthors.length > 0
                ? ('high' as const)
                : titleCanMatch && (yearMatch || (authorMatch && inputAuthors.length > 0))
                  ? ('medium' as const)
                  : ('low' as const)
          const method: ZoteroMatchReferenceCandidate['matchMethod'] = doiMatch
            ? 'doi'
            : keyMatch
              ? 'citationKey'
              : 'titleFingerprint'
          return {
            detail,
            score,
            method,
            confidence,
          }
        })
        .filter((entry) => entry.score > 0)
        .sort((a, b) => b.score - a.score)
      const first = scored[0]
      const issues: NonNullable<ZoteroMatchReferenceResult['issues']> = []
      if (incompleteSearch) issues.push('incompleteSearch')
      if (first !== undefined && first.confidence !== 'high') issues.push('lowConfidence')
      const tied = first === undefined ? [] : scored.filter((entry) => entry.score === first.score)
      if (tied.length > 1) issues.push('tied')
      if (first?.detail.citationKeyConflict !== undefined) issues.push('citationKeyConflict')
      const base = {
        inputId: input.inputId.trim(),
        ...(input.bibKey ? { bibKey: input.bibKey } : {}),
        ...(issues.length === 0 ? {} : { issues }),
      }
      const incompleteReason = 'The candidate search was truncated; no unique match was selected.'
      if (first === undefined) {
        return incompleteSearch
          ? { ...base, status: 'ambiguous' as const, reason: incompleteReason }
          : { ...base, status: 'notFound' as const }
      }
      const candidatesOut = (complete ? scored : scored.slice(0, 5)).map((entry) =>
        referenceCandidateOf(entry.detail, entry.method, entry.confidence),
      )
      if (tied.length > 1) {
        return {
          ...base,
          status: 'ambiguous' as const,
          candidateCount: scored.length,
          ...(incompleteSearch ? { reason: incompleteReason } : {}),
          candidates: candidatesOut,
        }
      }
      if (first.detail.citationKeyConflict !== undefined) {
        return {
          ...base,
          status: 'conflict' as const,
          ...(incompleteSearch ? { reason: incompleteReason } : {}),
          candidateCount: complete ? scored.length : 1,
          candidates: complete
            ? candidatesOut
            : [referenceCandidateOf(first.detail, first.method, first.confidence)],
        }
      }
      if (incompleteSearch) {
        return {
          ...base,
          status: 'ambiguous' as const,
          reason: incompleteReason,
          candidateCount: scored.length,
          candidates: candidatesOut,
        }
      }
      if (first.confidence === 'low' || first.confidence === 'medium') {
        return {
          ...base,
          status: 'ambiguous' as const,
          candidateCount: scored.length,
          candidates: candidatesOut,
        }
      }
      const selected = referenceCandidateOf(first.detail, first.method, first.confidence)
      const result: ZoteroMatchReferenceResult = { ...base, status: 'matched', selected }
      if (request.includeFieldDiff === true) {
        const fieldDiff = referenceFieldDiffOf(input, selected)
        if (fieldDiff !== undefined) result.fieldDiff = fieldDiff
      }
      return result
    },
    { signal },
  )
  return { items: values }
}
