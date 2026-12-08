import { fulltextIdentityOf } from './fulltext-identity.js'
/**
 * @module dsh-zotero/local/retrieve-fulltext
 */

import { createHash } from 'node:crypto'
import { mapWithConcurrency } from '../concurrency.js'
import {
  isNotFoundError,
  NO_FULLTEXT_MESSAGE,
  ZOTERO_CAPABILITY_UNAVAILABLE,
  ZOTERO_ENRICHMENT_ARTIFACT_NOT_FOUND,
  ZOTERO_INVALID_ARGUMENT,
  ZOTERO_NO_FULLTEXT,
  ZOTERO_SOURCE_PAGE_STALE,
  ZOTERO_UNEXPECTED,
  ZoteroError,
} from '../errors.js'
import { chunkText, type EvidenceChunk } from '../evidence.js'
import { formatRef, libraryPrefix, parseSupportedRef, refStringFor } from '../refs.js'
import { truncateText } from '../normalize-context.js'
import { asRecord, detachUtf16 } from '../json.js'
import { assertServerIdMatches, serverIdFromHeaders } from './identity.js'
import type {
  SupportedLocalLibrary,
  ZoteroCoverage,
  ZoteroFulltextPayload,
  ZoteroObjectRef,
  ZoteroRetrieveAttachment,
} from '../types.js'
import type { ZoteroHttpClient } from '../http-client.js'
import type { LocalApiLimits } from './limits.js'
import type { DiagnosticSink } from '../diagnostics.js'
import {
  isPdfCandidateContentType,
  type FulltextEnhancer,
  type FulltextEnhancerInput,
  type FulltextLookupResult,
  type FulltextPublicationObserver,
} from './fulltext-enhancer.js'
import type { FulltextSnapshotAccess } from './fulltext-snapshots.js'
import type { EvidenceRanker } from './evidence-ranker.js'

export { isPdfCandidateContentType } from './fulltext-enhancer.js'

import type { FulltextSpillSink } from '../fulltext-spill.js'

/**
 * The full-text deps. `enhancer` is the optional document-enrichment slot the
 * core holds for `dsh-zotero/enrichment`; when it is absent every read below runs
 * exactly the original loopback path. Enhancer errors propagate. `ranker` is
 * the ranking strategy the retrieve domain ranks through: the core's lexical
 * ranker, or the hybrid one the enrichment component installs, read live per
 * request.
 */
export interface FulltextDeps {
  readonly client: ZoteroHttpClient
  readonly limits: LocalApiLimits
  readonly enhancer?: FulltextEnhancer
  readonly sink?: DiagnosticSink
  readonly ranker: EvidenceRanker
  /** Optional whole-document spill for fulltext-mode reads. */
  readonly spill?: FulltextSpillSink
  readonly snapshot?: FulltextSnapshotAccess
}

/**
 * Reuse a valid parsed artifact for one PDF. A missing artifact returns
 * `undefined` so the caller reads Zotero's index; storage faults propagate.
 */
export async function lookupParsedFulltext(
  deps: FulltextDeps,
  input: FulltextEnhancerInput,
  signal: AbortSignal | undefined,
  observe?: FulltextPublicationObserver,
): Promise<Extract<FulltextLookupResult, { kind: 'hit' }> | undefined> {
  if (deps.enhancer === undefined) return undefined
  const outcome = observe
    ? await deps.enhancer.lookup(input, signal, observe)
    : await deps.enhancer.lookup(input, signal)
  if (outcome.kind === 'hit') return outcome
  if (outcome.kind === 'fault') throw outcome.error
  return undefined
}

/**
 * The complete text of one document and the provenance of its source.
 * Parsed artifacts provide MinerU Markdown; indexed attachments provide
 * Zotero's text and coverage facts.
 */
export interface FulltextDocument {
  readonly text: string
  readonly inputTruncated?: boolean
  readonly serverId?: string
  readonly textFormat: 'markdown' | 'text'
  readonly sourceKind: 'attachment' | 'url'
  /** Display label using an attachment ref or URL origin. */
  readonly sourceLabel: string
  readonly item?: import('../types.js').ZoteroFulltextItem
  readonly attachmentContentType?: string
  readonly artifact?: Extract<FulltextLookupResult, { kind: 'hit' }>['provenance']
  readonly coverage?: import('../types.js').ZoteroCoverage
  readonly attachmentRef?: string
}

/**
 * What reading one attachment produced, before any caller-specific budgeting:
 * an indexed source carries the artifact or index text with its provenance,
 * an unindexed source names its absence. This is the single
 * "artifact first, index fallback" kernel every fulltext read shares.
 */
type OneFulltextOutcome =
  | {
      readonly status: 'indexed'
      readonly text: string
      readonly textFormat: 'markdown' | 'text'
      readonly artifact?: Extract<FulltextLookupResult, { kind: 'hit' }>['provenance']
      /** Zotero's own indexing coverage; absent for parsed artifacts. */
      readonly coverage?: ZoteroCoverage
    }
  | { readonly status: 'unindexed' }

/**
 * Read one attachment's full text: a valid parsed artifact carries its own
 * format and immutable provenance; a miss falls back to Zotero's index text,
 * and only an absent index is unindexed. A non-PDF candidate never asks the
 * enhancer — the artifact store holds parsed PDFs, so asking it for anything
 * else would spend a lookup the caller knows is doomed. Artifact faults
 * propagate even when their code happens to name an index condition.
 */
async function readOneFulltext(
  deps: FulltextDeps,
  source: {
    key: string
    contentType?: string
    attachmentRef: string
    library: SupportedLocalLibrary
    serverId: string | undefined
  },
  signal: AbortSignal | undefined,
  observe?: FulltextPublicationObserver,
): Promise<OneFulltextOutcome> {
  if (isPdfCandidateContentType(source.contentType) && deps.enhancer !== undefined) {
    const parsed = await lookupParsedFulltext(
      deps,
      {
        key: source.attachmentRef,
        source: { kind: 'local', attachmentRef: source.attachmentRef },
        ...(source.contentType === undefined ? {} : { contentType: source.contentType }),
      },
      signal,
      observe,
    )
    if (parsed !== undefined) {
      return {
        status: 'indexed',
        text: parsed.text,
        textFormat: parsed.format,
        artifact: parsed.provenance,
      }
    }
  }
  let payload: ZoteroFulltextPayload
  try {
    payload = await fetchFulltext(deps, source.key, source.library, source.serverId, signal)
  } catch (error) {
    if (error instanceof ZoteroError && error.code === ZOTERO_NO_FULLTEXT) {
      return { status: 'unindexed' }
    }
    throw error
  }
  const content = typeof payload.content === 'string' ? payload.content : ''
  return {
    status: 'indexed',
    text: content,
    textFormat: 'text',
    coverage: normalizeCoverage(payload),
  }
}

/** Read one document's complete text in source order. */
export async function readFulltextDocument(
  deps: FulltextDeps,
  source: import('../types.js').ZoteroFulltextSource,
  signal: AbortSignal | undefined,
  observe?: FulltextPublicationObserver,
): Promise<FulltextDocument> {
  if (source.kind === 'artifactId') {
    const outcome = observe
      ? await deps.enhancer?.lookupArtifact?.(source.artifactId, signal, observe)
      : await deps.enhancer?.lookupArtifact?.(source.artifactId, signal)
    if (outcome === undefined) {
      throw new ZoteroError(
        'Reading a parsed artifact requires the dsh-zotero/enrichment component.',
        ZOTERO_CAPABILITY_UNAVAILABLE,
      )
    }
    if (outcome.kind === 'fault') throw outcome.error
    if (outcome.kind === 'miss') {
      throw new ZoteroError(
        'The parsed artifact is not available.',
        ZOTERO_ENRICHMENT_ARTIFACT_NOT_FOUND,
      )
    }
    if (outcome.sourceKind === 'attachment' && outcome.attachmentRef === undefined)
      throw new ZoteroError(
        'The parsed attachment artifact has no attachment identity.',
        ZOTERO_UNEXPECTED,
      )
    const { serverId, ...identity } =
      outcome.attachmentRef === undefined
        ? { serverId: undefined }
        : await fulltextIdentityOf(deps.client, outcome.attachmentRef, signal)
    return {
      text: outcome.text,
      textFormat: outcome.format,
      sourceKind: outcome.sourceKind,
      sourceLabel: outcome.sourceLabel,
      artifact: outcome.provenance,
      ...(serverId === undefined ? {} : { serverId }),
      ...identity,
    }
  }
  const ref = parseSupportedRef(source.ref, ['attachment'])
  const { serverId, ...identity } = await fulltextIdentityOf(deps.client, formatRef(ref), signal)
  const { attachmentRef, attachmentContentType } = identity
  // The shared single-source kernel: artifact first (PDF candidates only),
  // then Zotero's index text. A missing artifact and an unindexed source are
  // the same answer here — the complete read has nothing to fall back to.
  const outcome = await readOneFulltext(
    deps,
    {
      key: ref.key,
      attachmentRef,
      library: ref.library as SupportedLocalLibrary,
      serverId,
      contentType: attachmentContentType,
    },
    signal,
    observe,
  )
  if (outcome.status === 'unindexed') {
    throw new ZoteroError(NO_FULLTEXT_MESSAGE, ZOTERO_NO_FULLTEXT)
  }
  return {
    text: outcome.text,
    textFormat: outcome.textFormat,
    sourceKind: 'attachment',
    sourceLabel: attachmentRef,
    ...(serverId === undefined ? {} : { serverId }),
    ...(outcome.artifact === undefined ? {} : { artifact: outcome.artifact }),
    ...(outcome.coverage === undefined ? {} : { coverage: outcome.coverage }),
    ...identity,
  }
}

/**
 * Apply the call's input bound, then take a UTF-16 window without splitting a surrogate pair.
 * Consecutive windows remain losslessly joinable through
 * `nextStart`. The bounded whole text rides out with the window so the caller
 * can offer a one-handle copy without re-truncating.
 */
export function fulltextWindowOf(
  document: FulltextDocument,
  start: number,
  maxChars: number,
  maxFulltextChars: number,
): {
  readonly read: Omit<import('../types.js').ZoteroFulltextRead, 'spillAvailable'>
  readonly boundedText: string
} {
  const bounded = truncateText(document.text, maxFulltextChars)
  const totalChars = bounded.text.length
  if (Math.floor(start) > totalChars || start < 0) {
    throw new ZoteroError(
      `start must name a character within the document (0..${totalChars}).`,
      ZOTERO_INVALID_ARGUMENT,
    )
  }
  const offset = Math.min(Math.floor(start), totalChars)
  if (
    offset > 0 &&
    /[\uDC00-\uDFFF]/.test(bounded.text[offset]!) &&
    /[\uD800-\uDBFF]/.test(bounded.text[offset - 1]!)
  ) {
    throw new ZoteroError('start must not split a UTF-16 surrogate pair.', ZOTERO_INVALID_ARGUMENT)
  }
  let end = Math.min(totalChars, offset + Math.max(1, Math.floor(maxChars)))
  if (
    end < totalChars &&
    /[\uD800-\uDBFF]/.test(bounded.text[end - 1]!) &&
    /[\uDC00-\uDFFF]/.test(bounded.text[end]!)
  ) {
    // A one-code-unit window beginning with a pair must still advance.
    end += end - offset === 1 ? 1 : -1
  }
  const isTruncated = end < totalChars
  const read: Omit<import('../types.js').ZoteroFulltextRead, 'spillAvailable'> = {
    sourceKind: document.sourceKind,
    ...(document.item === undefined ? {} : { item: document.item }),
    ...(document.attachmentContentType === undefined
      ? {}
      : { attachmentContentType: document.attachmentContentType }),
    sourceLabel: document.sourceLabel,
    textFormat: document.textFormat,
    ...(document.artifact === undefined ? {} : { artifact: document.artifact }),
    ...(document.coverage === undefined ? {} : { coverage: document.coverage }),
    totalChars,
    inputTruncated: document.inputTruncated === true || bounded.truncated,
    start: offset,
    end,
    // The window detaches from the body it was cut from: it rides the tool
    // result and the ledger, and a live slice would pin the whole document.
    text: detachUtf16(bounded.text.slice(offset, end)),
    isTruncated,
    ...(isTruncated ? { nextStart: end } : {}),
    ...(document.attachmentRef === undefined ? {} : { attachmentRef: document.attachmentRef }),
  }
  return { read, boundedText: bounded.text }
}

/** The message when a continuation window arrives without its token. */
export const FULLTEXT_CONTINUATION_REQUIRED_MESSAGE =
  'start > 0 requires the continuation token returned with the previous window; restart at start=0.'
/** The message when the token cannot describe this read. */
const FULLTEXT_CONTINUATION_INVALID_MESSAGE =
  'The continuation token is malformed; discard the earlier windows and restart at start=0.'
/** The message when the document changed between two windows. */
export const FULLTEXT_CONTINUATION_CHANGED_MESSAGE =
  'The document changed between read windows, so the windows would come from different versions. Discard the earlier text and restart at start=0.'

/**
 * The identity a continuation chain is bound to: the stored artifact, the
 * Zotero attachment, or the URL origin. A chain may not switch sources even
 * when the text hashes agree, because provenance and coverage would mix.
 */
function fulltextSourceIdentityOf(document: FulltextDocument): string {
  if (document.artifact !== undefined) return `artifact:${document.artifact.artifactId}`
  if (document.attachmentRef !== undefined) return `attachment:${document.attachmentRef}`
  return `source:${document.sourceKind}:${document.sourceLabel}`
}

/** The parsed-artifact version facts a continuation is bound to. */
function fulltextArtifactIdentityOf(document: FulltextDocument): {
  readonly fingerprint: string
  readonly generation: string
} | null {
  return document.artifact === undefined
    ? null
    : { fingerprint: document.artifact.fingerprint, generation: document.artifact.generation }
}

interface FulltextContinuationProof {
  readonly v: 1
  readonly source: string
  readonly artifact: ReturnType<typeof fulltextArtifactIdentityOf>
  readonly totalChars: number
  readonly sha256: string
}

export function fulltextProofOf(
  document: FulltextDocument,
  text: string,
): FulltextContinuationProof {
  return {
    v: 1,
    source: fulltextSourceIdentityOf(document),
    artifact: fulltextArtifactIdentityOf(document),
    totalChars: text.length,
    // Hash the actual JavaScript code units. UTF-8 replaces lone surrogates
    // and would make distinct malformed strings share a continuation proof.
    sha256: createHash('sha256').update(text, 'utf16le').digest('hex'),
  }
}

export function fulltextContinuationOf(proof: FulltextContinuationProof): string {
  return Buffer.from(JSON.stringify(proof), 'utf8').toString('base64url')
}

/** Parse the v1 continuation token; v1 is the only accepted version. */
export function parseFulltextContinuation(token: string): FulltextContinuationProof {
  const invalid = () =>
    new ZoteroError(FULLTEXT_CONTINUATION_INVALID_MESSAGE, ZOTERO_INVALID_ARGUMENT)
  if (token.length > 4_096 || !/^[A-Za-z0-9_-]+$/.test(token)) throw invalid()
  let parsed: unknown
  try {
    const decoded = Buffer.from(token, 'base64url')
    if (decoded.toString('base64url') !== token) throw invalid()
    parsed = JSON.parse(decoded.toString('utf8'))
  } catch {
    throw invalid()
  }
  const record = asRecord(parsed)
  const artifact = asRecord(record?.artifact)
  if (
    record?.v !== 1 ||
    typeof record.source !== 'string' ||
    record.source.length === 0 ||
    typeof record.totalChars !== 'number' ||
    !Number.isSafeInteger(record.totalChars) ||
    record.totalChars < 0 ||
    typeof record.sha256 !== 'string' ||
    !/^[a-f0-9]{64}$/.test(record.sha256) ||
    (record.artifact !== null &&
      (typeof artifact?.fingerprint !== 'string' || typeof artifact.generation !== 'string'))
  )
    throw invalid()
  return {
    v: 1,
    source: record.source,
    artifact:
      record.artifact === null
        ? null
        : {
            fingerprint: artifact!.fingerprint as string,
            generation: artifact!.generation as string,
          },
    totalChars: record.totalChars,
    sha256: record.sha256,
  }
}

export function assertFulltextContinuation(
  expected: FulltextContinuationProof,
  saved: FulltextContinuationProof,
): void {
  if (
    saved.source !== expected.source ||
    saved.totalChars !== expected.totalChars ||
    saved.sha256 !== expected.sha256 ||
    saved.artifact?.fingerprint !== expected.artifact?.fingerprint ||
    saved.artifact?.generation !== expected.artifact?.generation
  )
    throw new ZoteroError(FULLTEXT_CONTINUATION_CHANGED_MESSAGE, ZOTERO_SOURCE_PAGE_STALE)
}

/**
 * One full-text source of a retrieval and what reading it produced. The arms
 * carry exactly what their status can prove: an indexed source has Zotero's
 * coverage facts, its accepted chunks and whether this call's budget cut it;
 * an unindexed or unread one has nothing to report beyond the fact that it
 * contributed no text. The fetched payload is read in the worker and not
 * kept, because the chunks are what survives, so a large body is released
 * instead of being held until the ranking pass.
 */
export type FulltextSource = {
  readonly key: string
  readonly contentType?: string
} & (
  | {
      readonly status: 'indexed'
      readonly textFormat: 'markdown' | 'text'
      readonly artifact?: Extract<FulltextLookupResult, { kind: 'hit' }>['provenance']
      /** Absent for MinerU-derived text, which has no Zotero index coverage. */
      readonly coverage?: ZoteroCoverage
      readonly inputTruncated: boolean
      readonly chunks: readonly EvidenceChunk[]
    }
  | { readonly status: 'unindexed' }
  | { readonly status: 'unread' }
)

/** Cut enhanced or index text to a per-source budget and chunk it. */
export function chunkFulltext(
  text: string,
  perSourceChars: number,
  limits: LocalApiLimits,
): {
  readonly inputTruncated: boolean
  readonly chunks: readonly EvidenceChunk[]
} {
  const bounded = truncateText(text, perSourceChars)
  return {
    inputTruncated: bounded.truncated,
    chunks: chunkText(bounded.text, limits.fulltextChunkWords, limits.maxEvidenceChars),
  }
}

/**
 * Full-text indexing coverage as reported by Zotero. `complete` is derived
 * per axis: the chars axis (text files) and the pages axis (PDFs) each count
 * as complete when the server reports both sides and they agree; the overall
 * answer is complete when at least one axis is reportable and every
 * reportable axis agrees. Anything else is an incomplete answer, never a
 * guess, so a full PDF index without char counts still reads complete.
 */
export function normalizeCoverage(payload: ZoteroFulltextPayload): ZoteroCoverage {
  const indexedChars = typeof payload.indexedChars === 'number' ? payload.indexedChars : undefined
  const totalChars = typeof payload.totalChars === 'number' ? payload.totalChars : undefined
  const indexedPages = typeof payload.indexedPages === 'number' ? payload.indexedPages : undefined
  const totalPages = typeof payload.totalPages === 'number' ? payload.totalPages : undefined
  const charsComplete =
    indexedChars !== undefined && totalChars !== undefined ? indexedChars === totalChars : undefined
  const pagesComplete =
    indexedPages !== undefined && totalPages !== undefined ? indexedPages === totalPages : undefined
  const axes = [charsComplete, pagesComplete].filter(
    (value): value is boolean => value !== undefined,
  )
  return {
    ...(indexedPages !== undefined ? { indexedPages } : {}),
    ...(totalPages !== undefined ? { totalPages } : {}),
    ...(indexedChars !== undefined ? { indexedChars } : {}),
    ...(totalChars !== undefined ? { totalChars } : {}),
    complete: axes.length > 0 && axes.every((value) => value),
  }
}

/**
 * The per-source fact a result reports for one considered attachment: an
 * indexed source carries what it gave, the others carry only their status,
 * which is itself the finding ("Zotero's index has no text for this file" /
 * "this call did not read it").
 */
export function attachmentFactOf(
  source: FulltextSource,
): Omit<ZoteroRetrieveAttachment, 'ref' | 'contentType'> {
  if (source.status !== 'indexed') return { status: source.status }
  return {
    status: 'indexed',
    textFormat: source.textFormat,
    ...(source.artifact === undefined ? {} : { artifact: source.artifact }),
    ...(source.coverage === undefined ? {} : { coverage: source.coverage }),
    inputTruncated: source.inputTruncated,
    passages: source.chunks.length,
  }
}

/**
 * Read every candidate attachment's full text and cut each one to its share
 * of the call's input budget.
 *
 * Three bounds meet here, all of them about the call rather than the work:
 * at most the configured `retrieveAttachmentCap` attachments are read at all
 * (the rest report `unread` instead of silently vanishing), the whole call
 * accepts at most `maxFulltextChars` code units, shared among sources with text.
 * Short sources return unused quota to longer ones. If the budget is below
 * the number of contributors, some receive zero characters. Allocation uses
 * length and candidate order, independent of read completion order. Workers
 * retain only a bounded prefix per source until chunking.
 */
export async function readFulltextSources(
  deps: FulltextDeps,
  ref: ZoteroObjectRef,
  serverId: string | undefined,
  candidates: readonly { key: string; contentType?: string }[],
  signal: AbortSignal | undefined,
): Promise<FulltextSource[]> {
  const read = candidates.slice(0, deps.limits.retrieveAttachmentCap)
  const loaded = await mapWithConcurrency(
    read,
    deps.limits.graphConcurrency,
    async (candidate, poolSignal) => {
      const base = {
        key: candidate.key,
        ...(candidate.contentType !== undefined ? { contentType: candidate.contentType } : {}),
      }
      const attachmentRef = refStringFor(
        ref.library as SupportedLocalLibrary,
        'attachment',
        candidate.key,
        serverId,
      )
      const outcome = await readOneFulltext(
        deps,
        {
          key: candidate.key,
          attachmentRef,
          library: ref.library as SupportedLocalLibrary,
          serverId,
          ...(candidate.contentType === undefined ? {} : { contentType: candidate.contentType }),
        },
        poolSignal,
      )
      if (outcome.status === 'unindexed') return { ...base, outcome, inputTruncated: false }
      const bounded = truncateText(outcome.text, deps.limits.maxFulltextChars)
      return {
        ...base,
        outcome: { ...outcome, text: bounded.text },
        inputTruncated: bounded.truncated,
      }
    },
    { signal },
  )
  const quotas = new Map<number, number>()
  const contributors = loaded
    .flatMap((source, index) =>
      source.outcome.status === 'indexed' && source.outcome.text.length > 0
        ? [{ index, length: source.outcome.text.length }]
        : [],
    )
    .sort((a, b) => a.length - b.length || a.index - b.index)
  let remaining = deps.limits.maxFulltextChars
  for (let index = 0; index < contributors.length; index++) {
    const source = contributors[index]!
    const quota = Math.min(source.length, Math.floor(remaining / (contributors.length - index)))
    quotas.set(source.index, quota)
    remaining -= quota
  }
  const results = loaded.map((source, index): FulltextSource => {
    const { outcome, key, contentType } = source
    const base = { key, ...(contentType === undefined ? {} : { contentType }) }
    if (outcome.status === 'unindexed') return { ...base, status: 'unindexed' }
    const chunked = chunkFulltext(outcome.text, quotas.get(index) ?? 0, deps.limits)
    return {
      ...base,
      status: 'indexed',
      textFormat: outcome.textFormat,
      ...(outcome.artifact === undefined ? {} : { artifact: outcome.artifact }),
      ...(outcome.coverage === undefined ? {} : { coverage: outcome.coverage }),
      inputTruncated: source.inputTruncated === true || chunked.inputTruncated,
      chunks: chunked.chunks,
    }
  })
  return [
    ...results,
    ...candidates.slice(deps.limits.retrieveAttachmentCap).map((candidate): FulltextSource => ({
      key: candidate.key,
      ...(candidate.contentType !== undefined ? { contentType: candidate.contentType } : {}),
      status: 'unread',
    })),
  ]
}

export async function fetchFulltext(
  deps: { client: ZoteroHttpClient },
  attachmentKey: string,
  library: SupportedLocalLibrary,
  serverId: string | undefined,
  signal: AbortSignal | undefined,
): Promise<ZoteroFulltextPayload> {
  try {
    const response = await deps.client.getJson<ZoteroFulltextPayload>(
      `${libraryPrefix(library)}/items/${attachmentKey}/fulltext`,
      undefined,
      { signal, serverId, sendServerId: false },
    )
    assertServerIdMatches(serverIdFromHeaders(response.headers, serverId), serverId)
    const payload = asRecord(response.json)
    if (payload === undefined || typeof payload.content !== 'string') {
      throw new ZoteroError('Zotero returned an invalid full-text payload.', ZOTERO_UNEXPECTED)
    }
    for (const field of ['indexedChars', 'totalChars', 'indexedPages', 'totalPages'] as const) {
      const value = payload[field]
      if (
        value !== undefined &&
        (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0)
      ) {
        throw new ZoteroError('Zotero returned invalid full-text coverage.', ZOTERO_UNEXPECTED)
      }
    }
    return payload as unknown as ZoteroFulltextPayload
  } catch (error) {
    if (isNotFoundError(error)) {
      throw new ZoteroError(NO_FULLTEXT_MESSAGE, ZOTERO_NO_FULLTEXT)
    }
    throw error
  }
}
