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

import type { ZoteroExportItem } from './types.js'
import type { JsonValue } from '@deepseek-ai/dsh-util-values'
import { asJsonValue, detachUtf16 } from './json.js'
import { clipUtf16Prefix } from './utf16.js'
import { formatCreatorsList } from './creators.js'
import { isEvidenceSource, type EvidenceItem } from './evidence-item.js'
import type {
  SupportedLocalLibrary,
  ZoteroCoverage,
  ZoteroEvidenceField,
  ZoteroEvidenceSource,
  ZoteroFulltextRead,
  ZoteroGetBatchResult,
  ZoteroItemDetail,
  ZoteroMatchReferencesResult,
  ZoteroResolvedScope,
  ZoteroRetrieveResult,
  ZoteroSearchResult,
} from './types.js'
import { supportedLibraryOfRef } from './ref-grammar.js'

/** UTF-8 byte budget for one tool's presentation meta. */
export const MAX_PRESENTATION_META_BYTES = 8192

/** Logical caps applied inside each projector before the byte budget. */
export const MAX_PRESENTATION_SEARCH_ROWS = 20
/** Row-bytes allowance inside the search projection (kept well under the total budget). */
export const MAX_PRESENTATION_SEARCH_ROWS_BYTES = 6144
const MAX_PRESENTATION_SEARCH_TITLE_CHARS = 120
const MAX_PRESENTATION_SEARCH_CREATOR_CHARS = 60
const MAX_PRESENTATION_PREVIEW_CHARS = 200
const MAX_PRESENTATION_GET_TITLE_CHARS = 200
const MAX_PRESENTATION_GET_CREATORS_CHARS = 120
export const MAX_PRESENTATION_GET_VENUE_CHARS = 200
const MAX_PRESENTATION_PREVIEW_RECORDS = 2
export const MAX_PRESENTATION_EVIDENCE_CHARS = 400
const MAX_PRESENTATION_EVIDENCE_PASSAGES = 4
/** Bounded export-ref entries the projection itemizes; the rest count into `refsOmitted`. */
const MAX_PRESENTATION_EXPORT_REFS = 20
export const MAX_PRESENTATION_BROWSE_ROWS = 20
export const MAX_PRESENTATION_BROWSE_ROWS_BYTES = 6144
const MAX_PRESENTATION_BATCH_ROWS = 20

/**
 * The canonical search output the projector reads: the domain result with the
 * trash scope excluded. `toolScopeOf` fails before an output exists, so a
 * trash scope does not reach a projection.
 */
export type SearchProjectionInput = Omit<ZoteroSearchResult, 'scope'> & {
  scope: Exclude<ZoteroResolvedScope, { kind: 'trash' }>
}

/** One compact search row: the card's list unit with its copyable ref. */
interface ZoteroSearchPresentationRow {
  readonly ref: string
  readonly title: string
  readonly creatorSummary: string
  readonly year?: number
  readonly itemType: string
  readonly citationKey?: string
  readonly citationKeySource?: 'native' | 'extra'
  readonly citationKeyConflict?: { readonly native: string; readonly extra: string }
  /** Zotero's own attachment selection for the row; the open-PDF deep-link key. */
  readonly bestAttachmentRef?: string
  /** The content type of Zotero's attachment selection; tells a PDF from other kinds. */
  readonly bestAttachmentType?: string
}

interface ZoteroSearchPresentationMeta {
  readonly returned: number
  readonly normalizedQuery: string
  readonly queryWasEmpty: boolean
  readonly nextActions?: string[]
  readonly total: number
  readonly nextOffset: number | null
  readonly displayed: number
  readonly omitted: number
  /** Note-body matches merged into the first page; null when the page had none. */
  readonly noteMatches: number | null
  readonly items: ZoteroSearchPresentationRow[]
  readonly scope: ZoteroResolvedScope
  /**
   * The library the scope resolved to; absent when the scope ref is
   * unparseable or names an unsupported library, and callers then omit the
   * badge instead of mislabeling the page as personal.
   */
  readonly library?: SupportedLocalLibrary
}

/** One bounded child preview: personal note/annotation, kept distinct from item metadata. */
interface ZoteroChildPreview {
  readonly ref: string
  readonly preview: string
  readonly pageLabel?: string
  readonly parentRef?: string
}

interface ZoteroChildCount {
  readonly total: number
  readonly returned: number
  readonly completeness?: 'complete' | 'page'
  readonly offset?: number
  readonly limit?: number
  readonly nextOffset?: number
}

function childFacts(value: ZoteroChildCount): ZoteroChildCount {
  return {
    total: value.total,
    returned: value.returned,
    ...(value.completeness === undefined ? {} : { completeness: value.completeness }),
    ...(value.offset === undefined ? {} : { offset: value.offset }),
    ...(value.limit === undefined ? {} : { limit: value.limit }),
    ...(value.nextOffset === undefined ? {} : { nextOffset: value.nextOffset }),
  }
}

/** The canonical get output the projector reads. */
type GetProjectionInput = ZoteroItemDetail

interface ZoteroGetPresentationMeta {
  readonly location?: ZoteroItemDetail['location']
  readonly resolvedAttachment?: ZoteroItemDetail['bestAttachment']
  readonly title: string
  readonly creators: string
  readonly citationKey?: string
  readonly citationKeySource?: 'native' | 'extra'
  readonly citationKeyConflict?: { readonly native: string; readonly extra: string }
  readonly year?: number
  readonly venue?: string
  /** The item's own type; kept on the wire for clients that distinguish notes. */
  readonly itemType?: string
  /** The item's own ref, so the Sources panel can attribute the detail directly. */
  readonly ref?: string
  readonly researchAbstract?: { readonly text: string; readonly truncated: boolean }
  readonly notes?: ZoteroChildCount
  readonly annotations?: ZoteroChildCount
  readonly attachments?: ZoteroChildCount
  /** Zotero's attachment selection with its ref (the open-PDF deep-link key). */
  readonly bestAttachment?: { readonly ref?: string; readonly contentType: string }
  readonly notesPreview: ZoteroChildPreview[]
  readonly annotationsPreview: ZoteroChildPreview[]
  readonly relations?: readonly {
    readonly predicate: string
    readonly targetUri: string
    readonly targetRef?: string
  }[]
}

/** Per-source availability facts: provable from the canonical result alone. */
interface ZoteroSourceAvailabilityView {
  readonly requested: boolean
  readonly returnedPassages: number
  readonly unavailable: boolean
}

/**
 * Provenance and bounds for one fulltext-mode window in the literature trail.
 * Derived from the canonical {@link ZoteroFulltextRead} so a field the window
 * fact must carry cannot be added to one and missed here: the fact drops the
 * payload keys only — the window text, its continuation cursor and token, and
 * the spill handle, which stay in the tool result and never enter a card.
 */
type ZoteroFulltextReadFact = Omit<
  ZoteroFulltextRead,
  'text' | 'nextStart' | 'continuation' | 'spillRef'
>

/** The evidence-mode card facts: ranked passages and their bounds. */
interface ZoteroEvidenceRetrievePresentationMeta {
  readonly mode: 'evidence'
  readonly count: number
  readonly sources: ZoteroEvidenceSource[]
  readonly truncated: boolean
  readonly sourcesSkipped: ZoteroEvidenceSource[]
  readonly items: EvidenceItem[]
  /** The full-text attachment the retrieval read (the open-PDF deep-link key). */
  readonly attachmentRef?: string
  /** The content type of that attachment; tells a PDF from other kinds. */
  readonly attachmentContentType?: string
  /** Full-text indexing coverage as reported by Zotero. */
  readonly coverage?: ZoteroCoverage
  /** Per-source availability facts, keyed by the requested source names. */
  readonly sourceAvailability: Record<string, ZoteroSourceAvailabilityView>
}

/** The fulltext-mode card facts: one window, and nothing evidence-shaped. */
interface ZoteroFulltextRetrievePresentationMeta {
  readonly mode: 'fulltext'
  readonly fulltextRead: ZoteroFulltextReadFact
}

type ZoteroRetrievePresentationMeta =
  ZoteroEvidenceRetrievePresentationMeta | ZoteroFulltextRetrievePresentationMeta

/** The canonical retrieve output the projector reads. */
type RetrieveProjectionInput = ZoteroRetrieveResult

/** One bounded export document item: the ref with its format-local key, display title, and located entry. */
type ZoteroExportPresentationItem = Readonly<ZoteroExportItem>

interface ZoteroExportPresentationMeta {
  readonly format: string
  readonly requested: number
  /** Actual exported citation count (citation arm only; text formats carry no per-item count). */
  readonly count?: number
  readonly style?: string
  readonly locale?: string
  /** The bounded exported ref list (first {@link MAX_PRESENTATION_EXPORT_REFS}). */
  readonly refs: string[]
  /** Exported refs beyond the bounded list. */
  readonly refsOmitted: number
  /** Resolved workspace path the export wrote, when outputFile was requested. */
  readonly outputFile?: string
  /** Whether the export created the target or replaced an existing file. */
  readonly outputFileOperation?: 'create' | 'update'
  /** Line-level change summary reported by the provider for the written file. */
  readonly outputFileDiff?: { readonly added: number; readonly removed: number }
  /**
   * The bounded per-document items (first {@link MAX_PRESENTATION_EXPORT_REFS},
   * without their entry text, which the byte budget drops wholesale rather
   * than mid-cutting); absent for exports without items or when the budget
   * dropped the detail.
   */
  readonly items?: readonly ZoteroExportPresentationItem[]
}

/** Cut text at a character cap for a card preview. The cut detaches the
 * excerpt from its parent so a preview in `tool/result` meta does not pin the
 * full field it came from. */
function truncateChars(text: string, cap: number): string {
  return text.length <= cap ? text : detachUtf16(clipUtf16Prefix(text, cap))
}

/** Distinct sources in first-seen order. */
function sourcesOf(evidence: ReadonlyArray<{ readonly source: string }>): ZoteroEvidenceSource[] {
  const seen = new Set<string>()
  const sources: ZoteroEvidenceSource[] = []
  for (const entry of evidence) {
    if (!seen.has(entry.source) && isEvidenceSource(entry.source)) {
      seen.add(entry.source)
      // The output schema pins the source vocabulary; the projection reuses it.
      sources.push(entry.source)
    }
  }
  return sources
}

function libraryOfScope(scope: SearchProjectionInput['scope']): SupportedLocalLibrary | undefined {
  if (scope.kind === 'library' || scope.kind === 'publications') {
    return scope.library
  }
  return supportedLibraryOfRef(scope.ref)
}

/** Retain complete browse rows within the card budget; the canonical page stays intact. */
export function projectBrowseMeta<
  T extends { readonly items: readonly unknown[]; readonly returned: number },
>(value: T) {
  const items: T['items'][number][] = []
  let bytes = 2
  for (const row of value.items) {
    if (items.length === MAX_PRESENTATION_BROWSE_ROWS) break
    const size = presentationMetaBytes(row) + (items.length === 0 ? 0 : 1)
    if (bytes + size > MAX_PRESENTATION_BROWSE_ROWS_BYTES) break
    items.push(row)
    bytes += size
  }
  return {
    ...value,
    items,
    displayed: items.length,
    omitted: Math.max(0, value.returned - items.length),
  }
}

/**
 * Project one search result into card-sized facts. Rows are bounded by both
 * a logical cap and a row-bytes allowance, so a normal page projects whole
 * (no arbitrary 6-row cut) while a heavy page still fits the shared budget
 * without ever tripping the detail-dropping overflow.
 * @param value - the canonical search result.
 * @returns the bounded projection.
 */
export function projectSearchMeta(value: SearchProjectionInput): ZoteroSearchPresentationMeta {
  const items: ZoteroSearchPresentationRow[] = []
  let bytes = 0
  // Supplemental note rows follow the primary rows in the same bounded list,
  // so the Zotero tab keeps listing note hits without a second list surface.
  for (const item of [...value.items, ...(value.supplemental?.items ?? [])]) {
    if (items.length >= MAX_PRESENTATION_SEARCH_ROWS) break
    const row: ZoteroSearchPresentationRow = {
      ref: item.ref,
      title: truncateChars(item.title, MAX_PRESENTATION_SEARCH_TITLE_CHARS),
      creatorSummary: truncateChars(item.creatorSummary, MAX_PRESENTATION_SEARCH_CREATOR_CHARS),
      ...(item.year === undefined ? {} : { year: item.year }),
      itemType: item.itemType,
      ...(item.citationKey === undefined ? {} : { citationKey: item.citationKey }),
      ...(item.citationKeySource === undefined
        ? {}
        : { citationKeySource: item.citationKeySource }),
      ...(item.citationKeyConflict === undefined
        ? {}
        : { citationKeyConflict: item.citationKeyConflict }),
      ...(item.bestAttachmentRef === undefined
        ? {}
        : { bestAttachmentRef: item.bestAttachmentRef }),
      ...(item.bestAttachmentType === undefined
        ? {}
        : { bestAttachmentType: item.bestAttachmentType }),
    }
    const rowBytes = new TextEncoder().encode(JSON.stringify(row)).byteLength
    // The first row always fits; later rows stop once the allowance is spent.
    if (items.length > 0 && bytes + rowBytes > MAX_PRESENTATION_SEARCH_ROWS_BYTES) break
    items.push(row)
    bytes += rowBytes
  }
  const displayed = items.length
  const supplementCount = value.supplemental?.items.length ?? 0
  const library = libraryOfScope(value.scope)
  return {
    returned: value.returned,
    normalizedQuery: value.normalizedQuery ?? '',
    queryWasEmpty: value.queryWasEmpty ?? true,
    ...(value.nextActions === undefined ? {} : { nextActions: value.nextActions }),
    total: value.total,
    nextOffset: value.nextOffset ?? null,
    displayed,
    omitted: value.returned + supplementCount - displayed,
    noteMatches: value.supplemental === undefined ? null : supplementCount,
    items,
    scope: value.scope,
    ...(library === undefined ? {} : { library }),
  }
}

/** One child collection into bounded previews. */
function childPreviews(
  items: ReadonlyArray<{
    readonly ref: string
    readonly text: string
    readonly parentRef?: string
    readonly pageLabel?: string
  }>,
): ZoteroChildPreview[] {
  return items.slice(0, MAX_PRESENTATION_PREVIEW_RECORDS).map((item) => ({
    ref: item.ref,
    preview: truncateChars(item.text, MAX_PRESENTATION_PREVIEW_CHARS),
    ...(item.pageLabel === undefined ? {} : { pageLabel: item.pageLabel }),
    ...(item.parentRef === undefined ? {} : { parentRef: item.parentRef }),
  }))
}

interface BibliographicFactsSource {
  title: string
  creators?: ZoteroItemDetail['creators']
  year?: number
  venue?: string
  citationKey?: string
  citationKeySource?: ZoteroItemDetail['citationKeySource']
  citationKeyConflict?: ZoteroItemDetail['citationKeyConflict']
}

function projectBibliographicFacts(item: BibliographicFactsSource) {
  return {
    title: truncateChars(item.title, MAX_PRESENTATION_GET_TITLE_CHARS),
    creators: truncateChars(
      formatCreatorsList(item.creators ?? []),
      MAX_PRESENTATION_GET_CREATORS_CHARS,
    ),
    ...(item.year === undefined ? {} : { year: item.year }),
    ...(item.venue === undefined
      ? {}
      : { venue: truncateChars(item.venue, MAX_PRESENTATION_GET_VENUE_CHARS) }),
    ...(item.citationKey === undefined ? {} : { citationKey: item.citationKey }),
    ...(item.citationKeySource === undefined ? {} : { citationKeySource: item.citationKeySource }),
    ...(item.citationKeyConflict === undefined
      ? {}
      : { citationKeyConflict: item.citationKeyConflict }),
  }
}

/**
 * Project one item detail into card-sized facts: the header line, child
 * counts, and (when requested) bounded note/annotation previews kept apart
 * from the item's own metadata.
 * @param value - the canonical item detail.
 * @returns the bounded projection.
 */
export function projectGetMeta(value: GetProjectionInput): ZoteroGetPresentationMeta {
  return {
    ...(value.location ? { location: value.location } : {}),
    ...(value.bestAttachment?.location ? { resolvedAttachment: value.bestAttachment } : {}),
    ...projectBibliographicFacts(value),
    itemType: value.itemType,
    ref: value.ref,
    ...(value.abstract === undefined
      ? {}
      : {
          researchAbstract: {
            text: truncateChars(value.abstract, 1200),
            truncated: value.abstractTruncated || value.abstract.length > 1200,
          },
        }),
    ...(value.notes === undefined ? {} : { notes: childFacts(value.notes) }),
    ...(value.annotations === undefined ? {} : { annotations: childFacts(value.annotations) }),
    ...(value.attachments === undefined ? {} : { attachments: childFacts(value.attachments) }),
    ...(value.bestAttachment === undefined
      ? {}
      : {
          bestAttachment: {
            contentType: value.bestAttachment.contentType,
            ref: value.bestAttachment.ref,
          },
        }),
    notesPreview: value.notes === undefined ? [] : childPreviews(value.notes.items),
    annotationsPreview:
      value.annotations === undefined ? [] : childPreviews(value.annotations.items),
    ...(value.relations === undefined ? {} : { relations: value.relations }),
  }
}

/** Project bounded per-ref facts for batch read cards and the literature trail. */
export function projectGetBatchMeta(value: ZoteroGetBatchResult): JsonValue {
  // Keep one ordered status per requested ref outside the bounded display
  // rows. The Sources reducer joins this vector to the complete refs argument
  // so every read remains attributable without duplicating long refs.
  const statuses = value.items.map((entry) => entry.status)
  const items = value.items.slice(0, MAX_PRESENTATION_BATCH_ROWS).map((entry) => {
    if (entry.status === 'error') {
      return {
        ref: entry.ref,
        status: entry.status,
        code: entry.code,
        message: truncateChars(entry.message, 180),
      }
    }
    const item = entry.item
    return {
      ref: entry.ref,
      status: entry.status,
      itemType: item.itemType,
      ...projectBibliographicFacts(item),
      ...(item.bestAttachment?.ref === undefined
        ? {}
        : { bestAttachmentRef: item.bestAttachment.ref }),
      ...(item.bestAttachment?.contentType === undefined
        ? {}
        : { bestAttachmentType: item.bestAttachment.contentType }),
    }
  })
  return boundedPresentationMeta(
    { counts: value.counts, statuses, items, omitted: value.items.length - items.length },
    ['items'],
  )
}

/** Project compact reconciliation rows; the canonical result retains every candidate and diff. */
export function projectMatchReferencesMeta(value: ZoteroMatchReferencesResult): JsonValue {
  const matched = value.items.filter((item) => item.status === 'matched').length
  const items = value.items.slice(0, MAX_PRESENTATION_BATCH_ROWS).map((item) => ({
    inputId: item.inputId,
    status: item.status,
    ...(item.reason === undefined ? {} : { reason: item.reason }),
    ...(item.bibKey === undefined ? {} : { bibKey: item.bibKey }),
    ...(item.selected === undefined ? {} : { selected: item.selected }),
    ...(item.candidates === undefined ? {} : { candidates: item.candidates }),
    ...(item.candidateCount === undefined ? {} : { candidateCount: item.candidateCount }),
    ...(item.fieldDiff === undefined ? {} : { fieldDiff: item.fieldDiff }),
  }))
  return boundedPresentationMeta(
    { requested: value.items.length, matched, items, omitted: value.items.length - items.length },
    ['items'],
  )
}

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
export function projectRetrieveMeta(
  value: RetrieveProjectionInput,
  requestedSources: readonly ZoteroEvidenceSource[],
): ZoteroRetrievePresentationMeta {
  if (value.mode === 'fulltext') {
    const read = value.fulltext
    return {
      mode: 'fulltext',
      fulltextRead: {
        sourceKind: read.sourceKind,
        ...(read.item === undefined
          ? {}
          : {
              item: {
                ...read.item,
                title: truncateChars(read.item.title, MAX_PRESENTATION_GET_TITLE_CHARS),
                creatorSummary: truncateChars(
                  read.item.creatorSummary,
                  MAX_PRESENTATION_GET_CREATORS_CHARS,
                ),
                ...(read.item.venue === undefined
                  ? {}
                  : { venue: truncateChars(read.item.venue, MAX_PRESENTATION_GET_VENUE_CHARS) }),
              },
            }),
        ...(read.attachmentContentType === undefined
          ? {}
          : { attachmentContentType: read.attachmentContentType }),
        sourceLabel: read.sourceLabel,
        textFormat: read.textFormat,
        ...(read.artifact === undefined ? {} : { artifact: read.artifact }),
        ...(read.coverage === undefined ? {} : { coverage: read.coverage }),
        totalChars: read.totalChars,
        inputTruncated: read.inputTruncated,
        ...(read.consistency === undefined ? {} : { consistency: read.consistency }),
        start: read.start,
        end: read.end,
        isTruncated: read.isTruncated,
        spillAvailable: read.spillAvailable,
        ...(read.attachmentRef === undefined ? {} : { attachmentRef: read.attachmentRef }),
      },
    }
  }
  const items = value.evidence.slice(0, MAX_PRESENTATION_EVIDENCE_PASSAGES).map((entry) => {
    const preview = truncateChars(entry.text, MAX_PRESENTATION_EVIDENCE_CHARS)
    const comment = entry.source === 'annotation' ? entry.comment : undefined
    const commentPreview = comment
      ? truncateChars(comment, MAX_PRESENTATION_EVIDENCE_CHARS)
      : undefined
    return {
      source: entry.source,
      sourceRef: entry.sourceRef,
      preview,
      previewTruncated: entry.text.length > preview.length,
      ...(commentPreview === undefined || comment === undefined
        ? {}
        : {
            commentPreview,
            commentPreviewTruncated: comment.length > commentPreview.length,
          }),
      ...(entry.source === 'note' && entry.noteVersion !== undefined
        ? { noteVersion: entry.noteVersion }
        : {}),
      ...((entry.source !== 'note' && entry.source !== 'fulltext') ||
      entry.start === undefined ||
      entry.end === undefined
        ? {}
        : { start: entry.start, end: entry.end }),
      ...(entry.source !== 'fulltext'
        ? {}
        : {
            ...(entry.textFormat === undefined ? {} : { textFormat: entry.textFormat }),
            ...(entry.artifact === undefined ? {} : { artifact: entry.artifact }),
          }),
      matchKind: entry.matchKind,
      ...(entry.pageLabel === undefined ? {} : { pageLabel: entry.pageLabel }),
      ...(entry.position === undefined ? {} : { position: entry.position }),
      ...(entry.attachmentRef === undefined ? {} : { attachmentRef: entry.attachmentRef }),
      ...(entry.matchedFields === undefined
        ? {}
        : { matchedFields: [...entry.matchedFields] as ZoteroEvidenceField[] }),
    }
  })
  const skipped = new Set(value.sourcesSkipped)
  const sourceAvailability: Record<string, ZoteroSourceAvailabilityView> = {}
  for (const source of requestedSources) {
    sourceAvailability[source] = {
      requested: true,
      returnedPassages: value.evidence.filter((entry) => entry.source === source).length,
      unavailable: skipped.has(source),
    }
  }
  return {
    mode: 'evidence',
    count: value.evidence.length,
    sources: sourcesOf(value.evidence),
    truncated: value.truncated,
    sourcesSkipped: [...value.sourcesSkipped] as ZoteroEvidenceSource[],
    items,
    ...(value.attachmentRef === undefined ? {} : { attachmentRef: value.attachmentRef }),
    ...(value.attachmentContentType === undefined
      ? {}
      : { attachmentContentType: value.attachmentContentType }),
    ...(value.coverage === undefined ? {} : { coverage: value.coverage }),
    sourceAvailability,
  }
}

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
export function projectExportMeta(
  value: {
    readonly format: string
    readonly style?: string
    readonly locale?: string
    readonly citations?: readonly { readonly ref: string; readonly text: string }[]
    readonly text?: string
    readonly outputFile?: string
    readonly outputFileOperation?: 'create' | 'update'
    readonly outputFileDiff?: { readonly added: number; readonly removed: number }
    readonly items?: readonly ZoteroExportPresentationItem[]
  },
  refs: readonly string[],
): ZoteroExportPresentationMeta {
  const base = {
    format: value.format,
    requested: refs.length,
    ...(value.style === undefined
      ? {}
      : { style: truncateChars(value.style, MAX_PRESENTATION_GET_TITLE_CHARS) }),
    ...(value.locale === undefined
      ? {}
      : { locale: truncateChars(value.locale, MAX_PRESENTATION_GET_TITLE_CHARS) }),
    refs: [...refs.slice(0, MAX_PRESENTATION_EXPORT_REFS)],
    refsOmitted: Math.max(0, refs.length - MAX_PRESENTATION_EXPORT_REFS),
    ...(value.outputFile === undefined ? {} : { outputFile: value.outputFile }),
    ...(value.outputFileOperation === undefined
      ? {}
      : { outputFileOperation: value.outputFileOperation }),
    ...(value.outputFileDiff === undefined ? {} : { outputFileDiff: value.outputFileDiff }),
  }
  if (value.format === 'citation') {
    return { ...base, count: value.citations?.length ?? 0 }
  }
  if (value.items === undefined) return base
  const items = value.items
    .slice(0, MAX_PRESENTATION_EXPORT_REFS)
    .map((item): ZoteroExportPresentationItem => {
      const base = {
        ref: item.ref,
        ...(item.exportKey === undefined ? {} : { exportKey: item.exportKey }),
        ...(item.citationKey === undefined ? {} : { citationKey: item.citationKey }),
        ...(item.citationKeySource === undefined
          ? {}
          : { citationKeySource: item.citationKeySource }),
        ...(item.citationKeyConflict === undefined
          ? {}
          : { citationKeyConflict: item.citationKeyConflict }),
        ...(item.title === undefined ? {} : { title: item.title }),
        ...(item.entryIndex === undefined ? {} : { entryIndex: item.entryIndex }),
      }
      return item.start === undefined || item.end === undefined
        ? base
        : { ...base, start: item.start, end: item.end }
    })
  return { ...base, items }
}

/** The UTF-8 byte size of one JSON projection. */
export function presentationMetaBytes(meta: unknown): number {
  const encoded = JSON.stringify(meta)
  return encoded === undefined ? 0 : new TextEncoder().encode(encoded).byteLength
}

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
export function boundedPresentationMeta(meta: unknown, detailKeys: readonly string[]): JsonValue {
  if (presentationMetaBytes(meta) <= MAX_PRESENTATION_META_BYTES) return meta as JsonValue
  if (typeof meta !== 'object' || meta === null || Array.isArray(meta))
    return { detailOmitted: true }
  const record = meta as Record<string, unknown>
  const reduced: Record<string, JsonValue> = { detailOmitted: true }
  for (const [key, value] of Object.entries(record)) {
    const json = asJsonValue(value)
    if (key !== 'detailOmitted' && !detailKeys.includes(key) && json !== undefined)
      reduced[key] = json
  }
  if (presentationMetaBytes(reduced) > MAX_PRESENTATION_META_BYTES) {
    const bounded: Record<string, JsonValue> = { detailOmitted: true }
    const entries = Object.entries(reduced).sort((left, right) => {
      const scalar = (value: JsonValue) =>
        value === null || typeof value === 'number' || typeof value === 'boolean'
      return Number(scalar(right[1])) - Number(scalar(left[1]))
    })
    for (const [key, value] of entries) {
      bounded[key] = value
      if (presentationMetaBytes(bounded) > MAX_PRESENTATION_META_BYTES) delete bounded[key]
    }
    return bounded
  }
  // Structural widening only: every kept value already entered through a
  // JsonValue-typed projector; TypeScript has no index-signature way to
  // express Record<string, JsonValue> assignability from Record<string,
  // unknown>, so this one narrowing-by-construction cast is documented here
  // rather than spread across every projector.
  return reduced as JsonValue
}
