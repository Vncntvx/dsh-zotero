import type { ArtifactReaderPreferences } from './artifact-reader-preferences.js'
export { tooLargeLimitOf } from './too-large-limit.js'
import { brandString, type Branded } from '@deepseek-ai/dsh-brand'
/**
 * The zotero wire contract's shared structural surface: types, wire identity,
 * and the invocation factory both halves use. This module has no host-authority
 * dependency, so the browser bundle inlines it (with the pure constants it
 * reads) without pulling host-only schema materialization (zod) into the
 * client graph.
 *
 * Boundary codecs are defined elsewhere. The strict wire schemas and the one
 * shared invocation list live once in `src/wire-schemas.ts` (client-safe: only
 * `zod` and this module's types); the host manifest and client Remote face
 * both consume that list
 * instead of materializing their own descriptors. `zod` stays a platform module
 * the shell serves.
 *
 * Host result encode and Client result decode both validate the strict schema.
 * Strict input validation runs through the Host Gateway's create() boundary.
 *
 * The Remote namespace carries the one fact the settings plane does not: live
 * connectivity of the configured Zotero provider. Configuration uses the
 * shared configuration form (`ctx.configForms`).
 */

import type {
  InvocationDescriptor,
  RemoteResult,
  RemoteStreamHandle,
} from '@deepseek-ai/dsh-typert-protocol'
import type { ZoteroErrorCode } from './error-codes.js'
import type { JournalMetricFailure } from './journal-metrics.js'
import type {
  ZoteroBrowseKind,
  ZoteroSearchScope,
  ZoteroInclude,
  ZoteroExportFormat,
  ZoteroSortField,
  ZoteroNoteTextEdit,
  ZoteroUpdatableItemField,
} from './types.js'
import type { SourceWorkspace } from './sources/model.js'
import type { SourceFilter } from './sources/filters.js'
import type { SessionProjectionSummaryExcluded } from '@deepseek-ai/dsh-session-projection/types'
import { ZOTERO_READER_TRANSLATION_LANGUAGES } from './constants.js'
import { ZOTERO_SETTINGS_NAMESPACE, ZOTERO_ENRICHMENT_SERVICE_KEY } from './settings-namespace.js'

declare module '@deepseek-ai/dsh-session-projection/types' {
  interface SessionProjectionMap {
    /** The session's literature trail; excluded from Session list summaries. */
    zoteroSources: SessionProjectionSummaryExcluded<SourceWorkspace>
  }
}

/** Evidence anchors used to move between Reader, Agent output, and source data. */
export type EvidenceSourceType =
  | 'document'
  | 'selection'
  | 'annotation'
  | 'page'
  | 'search'
  | 'bm25'
  | 'semantic'
  | 'hybrid'
  | 'mineru'
  | 'screenshot'
  | 'note'
export type EvidencePrecision = 'region' | 'text' | 'page' | 'document'

export interface PdfRect {
  readonly x: number
  readonly y: number
  readonly width: number
  readonly height: number
}

export interface PdfPageRegion {
  readonly pageIndex: number
  readonly rects: readonly PdfRect[]
}

/** A verified attachment may carry geometry or a passage to locate after opening it. */
export type PdfEvidenceQuote = {
  readonly sourceType: EvidenceSourceType
  readonly contentFingerprint?: string
  readonly quote: string
}
export type PdfArtifactRegion = Pick<ZoteroArtifactLocationView, 'pageIndex' | 'box'>
export interface PdfArtifactEvidence {
  readonly artifactRegion: PdfArtifactRegion
  readonly contentFingerprint: string
}
export type PdfEvidenceTarget = PdfPageRegion | PdfEvidenceQuote | PdfArtifactEvidence

/** Identity carried by PDF quotes in the Composer, without any document bytes. */
export interface PdfQuoteSource {
  readonly attachmentRef: string
  readonly itemRef?: string
  readonly instanceId?: string
  readonly libraryRef: string
  readonly fingerprint: string
  readonly title: string
}

/** One page of a text selection with the coordinates and ordering data Zotero needs. */
export interface PdfAnnotationSelectionPage extends PdfPageRegion {
  readonly text: string
  readonly pageLabel: string
  readonly textOffset: number
  readonly top: number
}

export interface TextRange {
  readonly start: number
  readonly end: number
}

export type ReaderFitMode = 'free' | 'width' | 'page'

export interface ReaderPanelLayout {
  readonly pinned?: boolean
  readonly width?: number
  readonly x?: number
  readonly y?: number
}

export interface ReaderPanelState {
  readonly outline: boolean
  readonly info: boolean
  readonly infoTab?: 'annotations' | 'details' | 'recent'
  readonly outlineLayout?: ReaderPanelLayout
  readonly infoLayout?: ReaderPanelLayout
}

export interface ReadingState {
  readonly pageIndex: number
  readonly pageOffset: number
  readonly zoom: number
  readonly fitMode: ReaderFitMode
  readonly rotation: 0 | 90 | 180 | 270
  readonly attachmentRef: string
  readonly sectionPath?: readonly string[]
  readonly panels: ReaderPanelState
  readonly readingSeconds: number
  readonly lastVisitedAt: number
}

export type ReaderTranslationTarget = 'auto' | (typeof ZOTERO_READER_TRANSLATION_LANGUAGES)[number]
export type ReaderTranslationEngine = 'browser' | 'model'
export type ReaderDefaultFitMode = 'width' | 'page'
export type ReaderDefaultPanel = 'none' | 'outline' | 'annotations'

export interface ResolvedReaderConfig {
  readonly historyLimit: number
  readonly persistReadingState: boolean
  readonly defaultFitMode: ReaderDefaultFitMode
  readonly defaultPanel: ReaderDefaultPanel
  readonly annotationColor: string
  readonly captureScale: number
  readonly defaultTranslationTarget: ReaderTranslationTarget
  readonly translationEngine: ReaderTranslationEngine
  readonly translationProvider?: string
  readonly translationModel?: string
  readonly translationConcurrency: number
  readonly captureWatermark: boolean
}

export type CitationKeySource = 'native' | 'extra'

export interface CitationKeyConflict {
  readonly native: string
  readonly extra: string
}

export interface ResolvedConfig {
  readonly maxInlineResultTokens: number
  readonly maxInlineResultBytes: number
  readonly baseUrl: string
  readonly provider: string
  readonly timeoutMs: number
  readonly maxInFlightRequests: number
  readonly maxSearchResults: number
  readonly maxNoteScanRecords: number
  readonly searchConcurrency: number
  readonly maxEvidenceChars: number
  readonly maxEvidencePassages: number
  readonly maxNoteChars: number
  readonly maxNoteRecords: number
  readonly maxAnnotationRecords: number
  readonly maxAttachmentRecords: number
  readonly fulltextChunkWords: number
  readonly maxFulltextChars: number
  readonly fulltextWindowChars: number
  readonly retrieveAttachmentCap: number
  readonly graphConcurrency: number
  readonly maxResponseBytes: number
  readonly maxExportChars: number
  readonly maxExportRefs: number
  readonly maxBrowseResults: number
  readonly maxChangesResults: number
  readonly scopeListingTtlMs: number
  readonly defaultStyle: string
  readonly defaultLocale: string
  readonly writeEnabled: boolean
  readonly userWriteEnabled: boolean
  readonly writePersistKey: boolean
  readonly writeNoteMaxChars: number
  readonly writeFieldMaxChars: number
  readonly writeListMaxItems: number
  readonly writeAuthorizeDeadlineMs: number
  readonly webEnabled: boolean
  readonly researchEnabled: boolean
  readonly researchSkills: string[]
  readonly enableRunInBackground: boolean
  readonly promoteOnTimeout: boolean
  readonly foregroundWaitMs: number
  readonly debug: boolean
}

export interface ReaderTranslationRoute {
  readonly provider: string
  readonly model: string
}

export interface ReaderTranslationPreferences {
  readonly target: ResolvedReaderConfig['defaultTranslationTarget']
  readonly engine: ResolvedReaderConfig['translationEngine']
  readonly route?: ReaderTranslationRoute
  readonly invalidRoute?: true
}

export const DEFAULT_READER_TRANSLATION_PREFERENCES: ReaderTranslationPreferences = {
  target: 'auto',
  engine: 'browser',
}

export function readerTranslationPreferences(
  config: ResolvedReaderConfig,
): ReaderTranslationPreferences {
  const provider = config.translationProvider
  const model = config.translationModel
  return {
    target: config.defaultTranslationTarget,
    engine: config.translationEngine,
    ...(provider?.trim() && model?.trim()
      ? { route: { provider, model } }
      : provider?.trim() || model?.trim()
        ? { invalidRoute: true }
        : {}),
  }
}

/** Shared parse and URL-PDF boundary identities. */
export const ZOTERO_URL_PDF_TYPE_SYMBOL = 'dsh-zotero#ZoteroUrlPdfView'
export const ZOTERO_START_DOCUMENT_PARSE_REQUEST_TYPE_SYMBOL =
  'dsh-zotero#ZoteroStartDocumentParseRequestView'
export const ZOTERO_START_DOCUMENT_PARSE_RESULT_TYPE_SYMBOL =
  'dsh-zotero#ZoteroStartDocumentParseResultView'
export const ZOTERO_DOCUMENT_ARTIFACT_REQUEST_TYPE_SYMBOL =
  'dsh-zotero#ZoteroDocumentArtifactRequestView'
export const ZOTERO_DOCUMENT_ARTIFACT_RESULT_TYPE_SYMBOL =
  'dsh-zotero#ZoteroDocumentArtifactResultView'
export const ZOTERO_DOCUMENT_PARSE_RECEIPT_REQUEST_TYPE_SYMBOL =
  'dsh-zotero#ZoteroDocumentParseReceiptRequestView'
export const ZOTERO_DOCUMENT_PARSE_RECEIPT_RESULT_TYPE_SYMBOL =
  'dsh-zotero#ZoteroDocumentParseReceiptResultView'
export const ZOTERO_LIST_PARSED_DOCUMENTS_REQUEST_TYPE_SYMBOL =
  'dsh-zotero#ZoteroListParsedDocumentsRequestView'
export const ZOTERO_LIST_PARSED_DOCUMENTS_RESULT_TYPE_SYMBOL =
  'dsh-zotero#ZoteroListParsedDocumentsResultView'
export const ZOTERO_DISCARD_PARSED_DOCUMENT_REQUEST_TYPE_SYMBOL =
  'dsh-zotero#ZoteroDiscardParsedDocumentRequestView'
export const ZOTERO_DISCARD_PARSED_DOCUMENT_RESULT_TYPE_SYMBOL =
  'dsh-zotero#ZoteroDiscardParsedDocumentResultView'
export const ZOTERO_RELEASE_URL_PDF_REQUEST_TYPE_SYMBOL = 'dsh-zotero#ReleaseUrlPdfRequest'
export const ZOTERO_PDF_RELEASE_RESULT_TYPE_SYMBOL = 'dsh-zotero#PdfReleaseResult'
export const ZOTERO_READ_URL_PDF_REQUEST_TYPE_SYMBOL = 'dsh-zotero#ReadUrlPdfRequest'

declare module '@deepseek-ai/dsh-typert-protocol' {
  interface RemoteErrorDetailsMap {
    /**
     * One wire reason per actionable failure class, each carrying the stable
     * domain code it came from. `zotero/domain` is deliberately absent: a
     * single collapsed code hid every reason behind an untyped field.
     */
    'zotero/not-running': { readonly code: ZoteroErrorCode }
    'zotero/api-disabled': { readonly code: ZoteroErrorCode }
    'zotero/api-version': { readonly code: ZoteroErrorCode }
    'zotero/not-implemented': { readonly code: ZoteroErrorCode }
    'zotero/server-mismatch': { readonly code: ZoteroErrorCode }
    'zotero/not-found': { readonly code: ZoteroErrorCode }
    'zotero/range-unsupported': { readonly code: ZoteroErrorCode }
    'zotero/no-attachment': { readonly code: ZoteroErrorCode }
    'zotero/no-fulltext': { readonly code: ZoteroErrorCode }
    'zotero/file-missing': { readonly code: ZoteroErrorCode }
    'zotero/file-unreadable': { readonly code: ZoteroErrorCode }
    'zotero/invalid-argument': { readonly code: ZoteroErrorCode }
    'zotero/invalid-ref': { readonly code: ZoteroErrorCode }
    'zotero/scope-ambiguous': { readonly code: ZoteroErrorCode }
    'zotero/timeout': { readonly code: ZoteroErrorCode }
    'zotero/response-too-large': { readonly code: ZoteroErrorCode }
    'zotero/output-too-large': { readonly code: ZoteroErrorCode }
    'zotero/capability-unavailable': { readonly code: ZoteroErrorCode }
    'zotero/provider-unavailable': { readonly code: ZoteroErrorCode }
    'zotero/source-page-stale': { readonly code: ZoteroErrorCode }
    'zotero/url-pdf': { readonly code: ZoteroErrorCode }
    'zotero/jobs/unavailable': { readonly code: ZoteroErrorCode }
    'zotero/jobs/limit-reached': { readonly code: ZoteroErrorCode }
    'zotero/enrichment': { readonly code: ZoteroErrorCode }
    'zotero/scholarly': { readonly code: ZoteroErrorCode }
    'zotero/write': { readonly code: ZoteroErrorCode }
    'zotero/unexpected': { readonly code: ZoteroErrorCode }
    'zotero/protocol-failed': { readonly url: string; readonly reason: string }
    /**
     * A failure raised inside the browser while preparing a parsed-document
     * read (figure decode, address parse, capacity, page fetch). It never
     * crosses the wire from the host, so it carries no domain code — the
     * message (a localized parsedError* string) is the actionable part, and
     * the reason keeps it distinguishable from a genuine gateway failure.
     */
    'zotero/parsed-preparation-failed': {}
    'zotero/item-address': {}
    'zotero/item-read': {}
    'zotero/item-stale': {}
  }
}

/** Wire namespace both halves spell; re-exported so contract is one import site. */
export { ZOTERO_SETTINGS_NAMESPACE }

/** The canonical personal library: the local API's logged-in user. */
export type PersonalLibrary = { type: 'user'; id: 0 }
/** A synced group library by its positive group id. */
export type GroupLibrary = { type: 'group'; id: number }
/** The local libraries this plugin contract supports: canonical personal + any group. */
export type SupportedLocalLibrary = PersonalLibrary | GroupLibrary

/**
 * Resolved scope echoed back to the Agent so pagination reuses a stable ref.
 * The `library` property identifies the target personal (`user/0`) or group library.
 * The `trash` kind is the library panel's own scope: the Local API's
 * `/items/trash` listing; the model-facing tool schema does not include it.
 */
export type ZoteroResolvedScope =
  | { kind: 'library'; library: SupportedLocalLibrary }
  | { kind: 'publications'; library: PersonalLibrary }
  | { kind: 'collection'; ref: string; name: string }
  | { kind: 'savedSearch'; ref: string; name: string }
  | { kind: 'trash'; library: SupportedLocalLibrary }

/** Stable wire code reported when the full-session literature-trail projection fails to register. */
export const ZOTERO_SOURCE_PROJECTION_FAILED = 'ZOTERO_SOURCE_PROJECTION_FAILED' as const
/** Stable wire code reported when a committed transport configuration could not be built. */
export const ZOTERO_TRANSPORT_FAILED = 'ZOTERO_TRANSPORT_FAILED' as const

/** The zotero connectivity view the web tab renders (optional facts omitted when absent). */
export interface ZoteroStatusView {
  readonly providerId: string
  /** Composition state of the full-session literature-trail projection. */
  readonly sourceProjection:
    | { readonly state: 'not-composed' }
    | { readonly state: 'pending' }
    | { readonly state: 'ready' }
    | { readonly state: 'failed'; readonly code: typeof ZOTERO_SOURCE_PROJECTION_FAILED }
  /** A committed transport configuration failed to build; calls fail closed. */
  readonly transport?: {
    readonly state: 'failed'
    readonly code: typeof ZOTERO_TRANSPORT_FAILED
  }
  /** The write tool surface failed to reconcile; writes fail closed. */
  readonly writeSurface?: {
    readonly state: 'degraded'
    readonly code: 'ZOTERO_WRITE_SURFACE_FAILED'
  }
  /**
   * The authority the probe dialled, e.g. `127.0.0.1:23119`. Optional on the
   * wire view only because one answer has no endpoint to report: a service that
   * is not composed at all dialled nothing. Every answer that reached a
   * provider carries one, on the connected and the disconnected arm alike.
   */
  readonly endpoint?: string
  readonly connected: boolean
  readonly apiVersion?: string
  readonly serverId?: string
  readonly schemaVersion?: string
  /** The answering Zotero build (`X-Zotero-Version`); the only version fact that names a release. */
  readonly zoteroVersion?: string
  /** The write state; absent when the serving provider wires no write capability. */
  readonly write?: { readonly enabled: boolean; readonly authorized: boolean }
  /** Whether direct owner submissions from Reader and Literature panel are enabled. */
  readonly userWriteEnabled?: boolean
  /**
   * What the probe wants explained, localized by the client. Present only when
   * there is something to explain: a connected probe carries none. The
   * host-internal status keeps a total field with the {@link ZOTERO_DIAGNOSIS_OK}
   * sentinel; the wire producer strips it so a success never renders a
   * diagnosis box.
   */
  readonly diagnosis?: string
}

/** The attachment location view returned by the resolveAttachment Remote invocation. */
export interface ZoteroAttachmentLocationView {
  readonly ref: string
  readonly parentRef?: string
  readonly kind: 'file' | 'url'
  readonly title: string
  readonly contentType: string
  readonly path?: string
  readonly url?: string
}

/** Severity of one diagnostics entry, mirroring the host ring's levels. */
type ZoteroDiagnosticLevel = 'debug' | 'info' | 'warn' | 'error'

/** One retained diagnostics entry, newest-first within the snapshot. */
export interface ZoteroDiagnosticEntry {
  readonly seq: number
  readonly ts: number
  readonly level: ZoteroDiagnosticLevel
  readonly event: string
  readonly message: string
  /** Consecutive repeats of the same `(event, level, message)` coalesce into a count. */
  readonly count: number
  readonly detail?: { readonly [key: string]: string | number | boolean }
}

/** The diagnostics snapshot the web panel renders. */
export interface ZoteroDiagnosticsView {
  readonly entries: readonly ZoteroDiagnosticEntry[]
  /** Entries currently retained (after capacity eviction, before this snapshot's limit). */
  readonly total: number
  /** Whether `entries` was cut to the endpoint's serving limit. */
  readonly truncated: boolean
  /** Whether the host ring currently retains debug-level entries (the `debug` config flag). */
  readonly debug: boolean
}

/** What a crashed client surface reports back into the host ring. */
export interface ZoteroClientErrorReport {
  /** Which UI surface crashed, e.g. `sources`, a tool wire name, or `detail`. */
  readonly surface: string
  readonly message: string
  readonly stack?: string
  readonly componentStack?: string
}

/** The host's receipt for a client error report: the ring sequence it was assigned. */
export interface ZoteroReportResultView {
  readonly seq: number
}

/** The result of revoking the persisted Zotero write grant. */
export interface ZoteroWriteGrantRevokeView {
  /** Whether a stored credential record was removed. */
  readonly removed: boolean
}

/** The result of launching a zotero:// protocol URL via the host. */
export interface ZoteroOpenProtocolResultView {
  readonly success: true
}

/** Package identity every Typert contribution from this plugin claims. */
export const ZOTERO_REMOTE_PACKAGE = 'dsh-zotero'

/**
 * Success sentinel the host status probe writes into its total `diagnosis`
 * field (`src/local/provider.ts`). The wire view strips it: a connected probe
 * has nothing to diagnose: so this constant is the single spelling both the
 * writer and the stripper compare against.
 */
export const ZOTERO_DIAGNOSIS_OK = 'ok'

export const ZOTERO_STATUS_TYPE_SYMBOL = 'dsh-zotero#ZoteroStatusView'

export const ZOTERO_REF_PARAM_TYPE_SYMBOL = 'dsh-zotero#AttachmentRef'

export const ZOTERO_RESOLVE_ATTACHMENT_TYPE_SYMBOL = 'dsh-zotero#ZoteroAttachmentLocationView'

export const ZOTERO_DIAGNOSTICS_TYPE_SYMBOL = 'dsh-zotero#ZoteroDiagnosticsView'

export const ZOTERO_CLIENT_ERROR_REPORT_TYPE_SYMBOL = 'dsh-zotero#ZoteroClientErrorReport'

export const ZOTERO_REPORT_RESULT_TYPE_SYMBOL = 'dsh-zotero#ZoteroReportResultView'

export const ZOTERO_OPEN_PROTOCOL_PARAM_TYPE_SYMBOL = 'dsh-zotero#ProtocolUrl'

export const ZOTERO_OPEN_PROTOCOL_RESULT_TYPE_SYMBOL = 'dsh-zotero#ZoteroOpenProtocolResultView'

export const ZOTERO_WRITE_GRANT_REVOKE_TYPE_SYMBOL = 'dsh-zotero#ZoteroWriteGrantRevokeView'

export const ZOTERO_STATUS_INVOCATION_ID = 'dsh-zotero#zotero/status'

const ZOTERO_RESOLVE_ATTACHMENT_INVOCATION_ID = 'dsh-zotero#zotero/resolveAttachment'

const ZOTERO_DIAGNOSTICS_INVOCATION_ID = 'dsh-zotero#zotero/diagnostics'

const ZOTERO_REPORT_CLIENT_ERROR_INVOCATION_ID = 'dsh-zotero#zotero/reportClientError'

const ZOTERO_OPEN_PROTOCOL_INVOCATION_ID = 'dsh-zotero#zotero/openProtocol'

const ZOTERO_REVOKE_WRITE_GRANT_INVOCATION_ID = 'dsh-zotero#zotero/revokeWriteGrant'

/**
 * Cordis service key that owns the status method on the host half.
 * The host Remote service (`src/remote.ts`) and the Typert model must both
 * spell this key from here, never as a second literal.
 */
export const ZOTERO_STATUS_SERVICE_KEY = 'zoteroRemote'

export const ZOTERO_STATUS_METHOD = 'status'

const ZOTERO_RESOLVE_ATTACHMENT_METHOD = 'resolveAttachment'

const ZOTERO_DIAGNOSTICS_METHOD = 'diagnostics'

const ZOTERO_REPORT_CLIENT_ERROR_METHOD = 'reportClientError'

const ZOTERO_OPEN_PROTOCOL_METHOD = 'openProtocol'

const ZOTERO_REVOKE_WRITE_GRANT_METHOD = 'revokeWriteGrant'

/** Invocation kind for direct service calls (no Context receiver). */
export const ZOTERO_STATUS_INVOCATION_KIND = 'direct'

/**
 * Build one status invocation descriptor around a result codec. Host and
 * client both call this so endpoint identity cannot drift; only the codec arm
 * differs by side. Every structural field is copied, so a caller never shares
 * a mutable reference with the descriptor it built.
 */
export function zoteroStatusInvocation(
  result: InvocationDescriptor['result'],
): InvocationDescriptor {
  return {
    id: ZOTERO_STATUS_INVOCATION_ID,
    service: ZOTERO_STATUS_SERVICE_KEY,
    namespace: ZOTERO_SETTINGS_NAMESPACE,
    method: ZOTERO_STATUS_METHOD,
    invocation: { kind: ZOTERO_STATUS_INVOCATION_KIND },
    cancellation: { parameter: 'signal' },
    parameters: [],
    result,
  }
}

/**
 * Build one revokeWriteGrant invocation descriptor: no parameters, direct
 * dispatch, and the caller's cancellation signal.
 */
export function zoteroRevokeWriteGrantInvocation(
  result: InvocationDescriptor['result'],
): InvocationDescriptor {
  return {
    id: ZOTERO_REVOKE_WRITE_GRANT_INVOCATION_ID,
    service: ZOTERO_STATUS_SERVICE_KEY,
    namespace: ZOTERO_SETTINGS_NAMESPACE,
    method: ZOTERO_REVOKE_WRITE_GRANT_METHOD,
    invocation: { kind: ZOTERO_STATUS_INVOCATION_KIND },
    cancellation: { parameter: 'signal' },
    parameters: [],
    result,
  }
}

/**
 * Build one resolveAttachment invocation descriptor around parameter and result codecs.
 */
export function zoteroResolveAttachmentInvocation(
  param: InvocationDescriptor['parameters'][number]['codec'],
  result: InvocationDescriptor['result'],
): InvocationDescriptor {
  return {
    id: ZOTERO_RESOLVE_ATTACHMENT_INVOCATION_ID,
    service: ZOTERO_STATUS_SERVICE_KEY,
    namespace: ZOTERO_SETTINGS_NAMESPACE,
    method: ZOTERO_RESOLVE_ATTACHMENT_METHOD,
    invocation: { kind: ZOTERO_STATUS_INVOCATION_KIND },
    cancellation: { parameter: 'signal' },
    parameters: [
      {
        name: 'ref',
        wire: 'ref',
        source: 'json',
        codec: param,
      },
    ],
    result,
  }
}

/**
 * Build one diagnostics invocation descriptor around a result codec. Zero
 * parameters, like the status probe: the endpoint serves its own capped
 * newest-first slice and the `debug` fact.
 */
export function zoteroDiagnosticsInvocation(
  result: InvocationDescriptor['result'],
): InvocationDescriptor {
  return {
    id: ZOTERO_DIAGNOSTICS_INVOCATION_ID,
    service: ZOTERO_STATUS_SERVICE_KEY,
    namespace: ZOTERO_SETTINGS_NAMESPACE,
    method: ZOTERO_DIAGNOSTICS_METHOD,
    invocation: { kind: ZOTERO_STATUS_INVOCATION_KIND },
    cancellation: { parameter: 'signal' },
    parameters: [],
    result,
  }
}

/**
 * Build one reportClientError invocation descriptor around parameter and result codecs.
 */
export function zoteroReportClientErrorInvocation(
  param: InvocationDescriptor['parameters'][number]['codec'],
  result: InvocationDescriptor['result'],
): InvocationDescriptor {
  return {
    id: ZOTERO_REPORT_CLIENT_ERROR_INVOCATION_ID,
    service: ZOTERO_STATUS_SERVICE_KEY,
    namespace: ZOTERO_SETTINGS_NAMESPACE,
    method: ZOTERO_REPORT_CLIENT_ERROR_METHOD,
    invocation: { kind: ZOTERO_STATUS_INVOCATION_KIND },
    cancellation: { parameter: 'signal' },
    parameters: [
      {
        name: 'report',
        wire: 'report',
        source: 'json',
        codec: param,
      },
    ],
    result,
  }
}

/**
 * Build one openProtocol invocation descriptor around parameter and result codecs.
 */
export function zoteroOpenProtocolInvocation(
  param: InvocationDescriptor['parameters'][number]['codec'],
  result: InvocationDescriptor['result'],
): InvocationDescriptor {
  return {
    id: ZOTERO_OPEN_PROTOCOL_INVOCATION_ID,
    service: ZOTERO_STATUS_SERVICE_KEY,
    namespace: ZOTERO_SETTINGS_NAMESPACE,
    method: ZOTERO_OPEN_PROTOCOL_METHOD,
    invocation: { kind: ZOTERO_STATUS_INVOCATION_KIND },
    cancellation: { parameter: 'signal' },
    parameters: [
      {
        name: 'url',
        wire: 'url',
        source: 'json',
        codec: param,
      },
    ],
    result,
  }
}

/*
 * ── Library panel endpoints ──────────────────────────────────────────────
 *
 * The read endpoints below serve the browser library panel. They are a
 * wire-only surface: the model tools do not call them, and the panel does not
 * call the tools. Every type here mirrors a domain shape from `src/types.ts`
 * by hand; that module is host-only, while both halves and the browser bundle
 * import this contract file.
 */

/** One bounded literature-trail list, always read from the full session ledger. */
export type ZoteroSourcePageTarget =
  | { readonly kind: 'sources'; readonly filter: SourceFilter }
  | {
      readonly kind: 'source'
      readonly key: string
      readonly rows: 'searches' | 'evidence' | 'exports' | 'fulltext'
    }
  | { readonly kind: 'session'; readonly rows: 'exports' }
  | {
      readonly kind: 'research'
      readonly id: string
      readonly revision: string
      readonly rowIds?: readonly string[] | undefined
    }
  | { readonly kind: 'research-list' }
  | { readonly kind: 'research-history'; readonly id: string }

export interface ZoteroSourcePageRequestView {
  readonly sessionId: string
  readonly target: ZoteroSourcePageTarget
  /** Scope holding the research artifacts: this session, its workspace, or the profile store. */
  readonly researchScope?: 'session' | 'workspace' | 'profile'
  /** Connected instance fact used by the issues filter; never triggers a probe. */
  readonly currentServerId?: string
  /** Page size; the host clamps it to the target's serving cap. */
  readonly limit?: number
  /** How many rows of the target list the caller already shows; the host continues from there. */
  readonly offset?: number
  /**
   * Inclusive session watermark; -1 denotes an empty log. A continuation must
   * carry it: a trail that moved since the caller's page is refused rather
   * than silently continued against a different fold.
   */
  readonly revision?: number
}

export interface ZoteroSourcePageResultView {
  readonly sessionId: string
  readonly target: ZoteroSourcePageTarget
  readonly revision: number
  readonly offset: number
  readonly limit: number
  readonly total: number
  /** Bounded rows only, with exact session-wide and per-source totals. */
  readonly workspace: SourceWorkspace
}

export interface ZoteroResearchOriginRequest {
  readonly sessionId: string
  readonly scope: 'session' | 'workspace' | 'profile'
  readonly artifactId: string
  readonly revision: string
  readonly rowId?: string | undefined
  readonly sourceId?: string | undefined
  readonly kind: 'session' | 'settlement' | 'producer'
  readonly offset?: number | undefined
}

export type ZoteroResearchOriginResult =
  | { readonly kind: 'session'; readonly sessionId: string }
  | { readonly kind: 'unrecorded' | 'missing' | 'ambiguous' | 'denied' | 'budget' }
  | {
      readonly kind: 'call'
      readonly sessionId: string
      readonly callId: string
      readonly tool: string
      readonly seq: number
      readonly time: number
      readonly text: string
      readonly nextOffset?: number | undefined
    }

/** One selected-text locate request for the conversation answer-to-source action. */
export interface ZoteroLocatePassageRequestView {
  readonly sessionId: string
  readonly scope: 'session' | 'library'
  /** The selected text; bounded before it reaches any index. */
  readonly text: string
  /** Maximum candidates to return. */
  readonly limit?: number
}

interface PassageCandidateCommon {
  readonly ref: string
  readonly sourceRef: string
  readonly title?: string
  /** Bounded excerpt from the matching source field. */
  readonly text: string
  readonly previewTruncated: boolean
  readonly matchKind?: 'lexical' | 'semantic' | 'hybrid'
}

type PassageCandidateLocation =
  | {
      readonly source: 'annotation'
      readonly attachmentRef?: string
      readonly matchedField: 'text' | 'comment'
      readonly pageLabel?: string
      readonly position?: PdfPageRegion
    }
  | {
      readonly source: 'note'
      readonly noteVersion?: number
      readonly start?: number
      readonly end?: number
    }
  | {
      readonly source: 'fulltext'
      readonly attachmentRef?: string
      readonly start?: number
      readonly end?: number
    }
  | { readonly source: 'abstract' }
  | {
      readonly source: 'parsed'
      readonly attachmentRef?: string
      readonly artifactId: string
      readonly fingerprint: string
      readonly start: number
      readonly end: number
    }

type PassageLocationKeys<T> = T extends unknown ? keyof T : never
type PassageCandidateShape<T> = T extends PassageCandidateLocation
  ? PassageCandidateCommon &
      T & {
        readonly [K in Exclude<PassageLocationKeys<PassageCandidateLocation>, keyof T>]?: never
      }
  : never

/** One passage the host proved for the selected text. */
export type ZoteroLocatePassageCandidateView = PassageCandidateShape<PassageCandidateLocation>

export interface ZoteroLocatePassageResultView {
  readonly candidates: readonly ZoteroLocatePassageCandidateView[]
}

const ZOTERO_LOCATE_PASSAGE_METHOD = 'locatePassage'
const ZOTERO_LOCATE_PASSAGE_INVOCATION_ID = 'dsh-zotero#zotero/locatePassage'
export const ZOTERO_LOCATE_PASSAGE_REQUEST_TYPE_SYMBOL = 'dsh-zotero#ZoteroLocatePassageRequestView'
export const ZOTERO_LOCATE_PASSAGE_RESULT_TYPE_SYMBOL = 'dsh-zotero#ZoteroLocatePassageResultView'

const ZOTERO_SOURCE_PAGE_METHOD = 'sourcePage'
const ZOTERO_SOURCE_PAGE_INVOCATION_ID = 'dsh-zotero#zotero/sourcePage'
export const ZOTERO_SOURCE_PAGE_REQUEST_TYPE_SYMBOL = 'dsh-zotero#ZoteroSourcePageRequestView'
export const ZOTERO_SOURCE_PAGE_RESULT_TYPE_SYMBOL = 'dsh-zotero#ZoteroSourcePageResultView'

/**
 * Build one sourcePage invocation descriptor around parameter and result codecs.
 *
 * The endpoint rides the core service: the literature trail is a conversation
 * surface, so it must page whether or not the optional library component is
 * mounted.
 */
export function zoteroSourcePageInvocation(
  param: InvocationDescriptor['parameters'][number]['codec'],
  result: InvocationDescriptor['result'],
): InvocationDescriptor {
  return {
    id: ZOTERO_SOURCE_PAGE_INVOCATION_ID,
    service: ZOTERO_STATUS_SERVICE_KEY,
    namespace: ZOTERO_SETTINGS_NAMESPACE,
    method: ZOTERO_SOURCE_PAGE_METHOD,
    invocation: { kind: ZOTERO_STATUS_INVOCATION_KIND },
    cancellation: { parameter: 'signal' },
    parameters: [{ name: 'request', wire: 'request', source: 'json', codec: param }],
    result,
  }
}

export function zoteroResearchOriginInvocation(
  param: InvocationDescriptor['parameters'][number]['codec'],
  result: InvocationDescriptor['result'],
): InvocationDescriptor {
  return {
    ...zoteroSourcePageInvocation(param, result),
    id: 'dsh-zotero#zotero/researchOrigin',
    method: 'researchOrigin',
  }
}

/**
 * Build one locatePassage invocation descriptor around parameter and result codecs.
 *
 * The endpoint rides the core service: the answer-to-source action is a
 * conversation surface and must work whether or not the optional library or
 * enrichment rows are mounted.
 */
export function zoteroLocatePassageInvocation(
  param: InvocationDescriptor['parameters'][number]['codec'],
  result: InvocationDescriptor['result'],
): InvocationDescriptor {
  return {
    id: ZOTERO_LOCATE_PASSAGE_INVOCATION_ID,
    service: ZOTERO_STATUS_SERVICE_KEY,
    namespace: ZOTERO_SETTINGS_NAMESPACE,
    method: ZOTERO_LOCATE_PASSAGE_METHOD,
    invocation: { kind: ZOTERO_STATUS_INVOCATION_KIND },
    cancellation: { parameter: 'signal' },
    parameters: [{ name: 'request', wire: 'request', source: 'json', codec: param }],
    result,
  }
}

/** A user-selected PDF, never a host path or caller-supplied document bytes. */
export type ZoteroParseTargetView =
  | { readonly kind: 'attachment'; readonly ref: string }
  | { readonly kind: 'url'; readonly url: string }
  /** An opaque stored artifact id; the host resolves it to a concrete source. */
  | { readonly kind: 'artifact'; readonly artifactId: ArtifactId }

export interface ZoteroStartDocumentParseRequestView {
  readonly sessionId: string
  /** Replaying this exact operation joins its job; it does not submit twice. */
  readonly operationId: string
  readonly target: ZoteroParseTargetView
  readonly action: 'parse' | 'reparse' | 'retry'
}

export interface ZoteroParseReceiptView {
  readonly operationId: string
  readonly generation: string
  readonly sourceId: string
  readonly targetLabel: string
  readonly mode: 'free' | 'pro'
  readonly cached: boolean
  readonly artifactId: string
  readonly fingerprint: string
  readonly format: 'markdown'
  readonly characterCount: number
  readonly preview: string
  readonly pageCount?: number
}

export interface ZoteroStartDocumentParseResultView {
  readonly operationId: string
  readonly generation: string
  readonly jobId: string
  readonly status: 'started' | 'joined' | 'completed'
  readonly receipt?: ZoteroParseReceiptView
}

/** The largest slice of a parsed document one read may return. */
export const ZOTERO_ARTIFACT_PAGE_CHARS = 65_536

/** The largest figure one read may return, before base64 expansion. */
export const ZOTERO_ARTIFACT_IMAGE_BYTES = 8 * 1024 * 1024

/**
 * The artifact id is the store's cache key: a SHA-256 hex string. One shared
 * pattern serves the wire schemas, the host modules and the client controller.
 */
export const ZOTERO_ARTIFACT_ID_PATTERN = /^[a-f0-9]{64}$/

/**
 * An opaque parsed-artifact id: the store's cache key as a compile-time brand.
 *
 * The brand is the point of this type: an artifact id and a content
 * fingerprint are both 64-character hex strings, and the read seam that
 * resolves one is exactly where a fingerprint would silently name no stored
 * artifact ("the artifact no longer exists"). A string only becomes an
 * {@link ArtifactId} at an admission point — the wire schema's parse or
 * {@link artifactIdOf} — and the seam refuses a plain string at compile time.
 */
export type ArtifactId = Branded<'ArtifactId'>

/**
 * Admit a string as an artifact id when it is the store's own syntax.
 * @param value - the candidate id.
 * @returns the branded id, or `undefined` when the syntax does not match.
 */
export function artifactIdOf(value: string): ArtifactId | undefined {
  return ZOTERO_ARTIFACT_ID_PATTERN.test(value) ? brandString<ArtifactId>(value) : undefined
}

/** The figure formats a parsed artifact carries. */
export type ZoteroArtifactImageMediaType =
  'image/png' | 'image/jpeg' | 'image/gif' | 'image/webp' | 'image/bmp'

export type ZoteroDocumentArtifactRequestView =
  | {
      readonly sessionId: string
      readonly op: 'inspect'
      readonly target: ZoteroParseTargetView
      readonly regionText?: {
        readonly fingerprint: string
        readonly regions: readonly ZoteroArtifactTextRegion[]
      }
    }
  | {
      readonly sessionId: string
      readonly op: 'open'
      readonly requestId: string
      readonly target: ZoteroParseTargetView
    }
  | {
      readonly sessionId: string
      readonly op: 'page'
      readonly lease: string
      readonly offset: number
    }
  | {
      readonly sessionId: string
      readonly op: 'image'
      readonly lease: string
      readonly name: string
    }
  | { readonly sessionId: string; readonly op: 'release'; readonly requestId: string }
  /** Lease-free metadata for one stored artifact; no source probe, no lease. */
  | { readonly sessionId: string; readonly op: 'meta'; readonly target: ZoteroParseTargetView }
  /** One freshness probe per visible attachment row, answered in a single call. */
  | { readonly sessionId: string; readonly op: 'probe'; readonly refs: readonly string[] }

/** How one probed attachment relates to its committed artifact. */
type ZoteroArtifactProbeState = 'ready' | 'missing' | 'expired'

export interface ZoteroArtifactImageView {
  readonly name: string
  readonly mediaType: ZoteroArtifactImageMediaType
  readonly bytes: number
}

export interface ZoteroArtifactMetadataView {
  readonly sourceId: string
  readonly generation?: string
  readonly sourceRef?: string
  readonly targetLabel: string
  readonly mode: 'free' | 'pro'
  readonly artifactId: string
  readonly fingerprint: string
  readonly characterCount: number
  readonly pageCount?: number
  readonly images: readonly ZoteroArtifactImageView[]
  /** The Markdown H1 captured at commit time, present for newer artifacts. */
  readonly title?: string
}

interface ZoteroArtifactProbeResultView {
  readonly ref: string
  readonly state: ZoteroArtifactProbeState
}

export interface ZoteroArtifactPageView {
  readonly offset: number
  readonly text: string
  readonly totalChars: number
}

export const ZOTERO_ARTIFACT_LOCATION_LIMIT = 240
export const ZOTERO_ARTIFACT_LOCATION_LABEL_CHARS = 160
export const ZOTERO_ARTIFACT_REGION_TEXT_CHARS = 8_000

export interface ZoteroArtifactLocationView {
  readonly kind: 'text' | 'heading' | 'image' | 'chart' | 'table' | 'equation'
  readonly pageIndex: number
  /** MinerU's visual page coordinates, top-left origin and 0–1000 scale. */
  readonly box?: readonly [number, number, number, number]
  readonly label?: string
}

export interface ZoteroArtifactRegionTextView {
  readonly text: string
  readonly incomplete: boolean
}

export type ZoteroArtifactTextRegion = Required<
  Pick<ZoteroArtifactLocationView, 'pageIndex' | 'box'>
>

export type ZoteroDocumentArtifactResultView =
  | { readonly kind: 'missing' | 'expired' }
  | { readonly kind: 'released' }
  | ({
      readonly kind: 'ready'
      readonly regionText?: ZoteroArtifactRegionTextView
    } & ZoteroArtifactMetadataView)
  | ({ readonly kind: 'meta'; readonly currentArtifactId?: string } & ZoteroArtifactMetadataView)
  | { readonly kind: 'probed'; readonly results: readonly ZoteroArtifactProbeResultView[] }
  | ({
      readonly kind: 'opened'
      readonly lease: string
      readonly expiresAt: number
      readonly policy: ArtifactReaderPreferences
      readonly page: ZoteroArtifactPageView
      readonly locations?: readonly ZoteroArtifactLocationView[]
    } & ZoteroArtifactMetadataView)
  | {
      readonly kind: 'page'
      readonly lease: string
      readonly artifactId: string
      readonly page: ZoteroArtifactPageView
    }
  | {
      readonly kind: 'image'
      readonly lease: string
      readonly artifactId: string
      readonly name: string
      readonly mediaType: ZoteroArtifactImageMediaType
      readonly base64: string
    }

export interface ZoteroDocumentParseReceiptRequestView {
  readonly sessionId: string
  readonly operationId: string
}

export const ZOTERO_PARSE_PHASES = [
  'acquiring',
  'uploading',
  'waiting',
  'downloading',
  'validating',
  'writing',
] as const

export type ZoteroParsePhase = (typeof ZOTERO_PARSE_PHASES)[number]

/** The persisted receipt contains no transient progress. */
export type ZoteroParseReceiptState =
  | { readonly kind: 'pending'; readonly jobId: string; readonly generation: string }
  | { readonly kind: 'completed'; readonly receipt: ZoteroParseReceiptView }
  | { readonly kind: 'failed' | 'cancelled'; readonly code: string; readonly message: string }

export type ZoteroDocumentParseReceiptResultView =
  | (Extract<ZoteroParseReceiptState, { kind: 'pending' }> & { readonly phase?: ZoteroParsePhase })
  | Exclude<ZoteroParseReceiptState, { kind: 'pending' }>

export const ZOTERO_START_DOCUMENT_PARSE_METHOD = 'startDocumentParse'
export const ZOTERO_DOCUMENT_ARTIFACT_METHOD = 'documentArtifact'
export const ZOTERO_DOCUMENT_PARSE_RECEIPT_METHOD = 'documentParseReceipt'

export function zoteroDocumentParseInvocation(
  method:
    | typeof ZOTERO_START_DOCUMENT_PARSE_METHOD
    | typeof ZOTERO_DOCUMENT_ARTIFACT_METHOD
    | typeof ZOTERO_DOCUMENT_PARSE_RECEIPT_METHOD
    | typeof ZOTERO_LIST_PARSED_DOCUMENTS_METHOD
    | typeof ZOTERO_DISCARD_PARSED_DOCUMENT_METHOD
    | 'discardParsedDocuments'
    | 'parsedIndexStatus'
    | 'rebuildParsedIndex'
    | 'batchPdfCatalog'
    | 'startBatchParse'
    | 'batchParseStatus'
    | 'watchBatchParse'
    | 'cancelBatchParse',
  param: InvocationDescriptor['parameters'][number]['codec'],
  result: InvocationDescriptor['result'],
): InvocationDescriptor {
  return {
    id: `dsh-zotero#zotero/${method}`,
    service: ZOTERO_ENRICHMENT_SERVICE_KEY,
    namespace: ZOTERO_SETTINGS_NAMESPACE,
    method,
    ...(method === 'discardParsedDocuments' || method === 'watchBatchParse'
      ? { mode: 'stream' }
      : {}),
    invocation: { kind: ZOTERO_STATUS_INVOCATION_KIND },
    cancellation: { parameter: 'signal' },
    parameters: [{ name: 'request', wire: 'request', source: 'json', codec: param }],
    result,
  }
}

/** One inventory row's health: indexed by the source index, orphaned on disk, or broken. */
export type ZoteroParsedDocumentState = 'indexed' | 'orphan' | 'broken'

/** A server-side page of committed parsed artifacts, newest first. */
export interface ZoteroListParsedDocumentsRequestView {
  readonly sessionId: string
  readonly offset: number
  readonly limit: number
  /** Keep only rows in this state; absence keeps every state. */
  readonly state?: ZoteroParsedDocumentState
  /** Case-insensitive match over the row title, its safe source label and its artifact id. */
  readonly query?: string
}

/** Why one row's meta could not be read; the detail is sanitized at the boundary. */
interface ZoteroParsedDocumentBrokenView {
  readonly code: 'missing-meta' | 'unreadable-meta'
  readonly detail?: string
}

export interface ZoteroParsedDocumentRowView {
  readonly artifactId: string
  readonly state: ZoteroParsedDocumentState
  readonly sourceKind: 'attachment' | 'url'
  /** The Markdown H1 captured at commit; absent for older artifacts and broken rows. */
  readonly title?: string
  /** Safe display: a canonical Zotero attachment ref or an origin-only URL. */
  readonly targetLabel: string
  readonly mode: 'free' | 'pro'
  readonly generation: string
  readonly fingerprint: string
  readonly characterCount: number
  readonly pageCount?: number
  readonly images: readonly {
    readonly name: string
    readonly mediaType: ZoteroArtifactImageMediaType
    readonly bytes: number
  }[]
  readonly markdownBytes: number
  readonly committedAt: number
  readonly aliases: readonly string[]
  readonly broken?: ZoteroParsedDocumentBrokenView
  readonly actionable: boolean
}

export interface ZoteroListParsedDocumentsResultView {
  readonly rows: readonly ZoteroParsedDocumentRowView[]
  readonly total: number
}

export interface ZoteroDiscardParsedDocumentRequestView {
  readonly sessionId: string
  readonly artifactId: string
}

export type ZoteroDiscardParsedDocumentResultView =
  | { readonly kind: 'missing' }
  | {
      readonly kind: 'discarded'
      readonly removedAliases: number
      readonly removedReceipts: number
    }

export interface ZoteroDiscardParsedDocumentsRequestView {
  readonly sessionId: string
  readonly artifactIds: readonly string[]
}

export interface ZoteroDiscardParsedDocumentOutcomeView {
  readonly artifactId: string
  readonly result:
    ZoteroDiscardParsedDocumentResultView | { readonly kind: 'failed'; readonly message: string }
}

export const ZOTERO_LIST_PARSED_DOCUMENTS_METHOD = 'listParsedDocuments'
export const ZOTERO_DISCARD_PARSED_DOCUMENT_METHOD = 'discardParsedDocument'

export interface ZoteroSessionRequestView {
  readonly sessionId: string
}

export interface ZoteroParsedIndexStatusView {
  readonly indexed: number
  readonly total: number
  readonly unreadable: number
  readonly obsolete: number
  readonly progress?: { readonly done: number; readonly total: number }
  readonly rebuild?: {
    readonly jobId: string
    readonly state: 'running' | 'stopping' | 'completed' | 'cancelled' | 'failed'
    readonly error?: string
  }
}

export type ZoteroBatchCatalogRequestView = ZoteroSessionRequestView &
  (
    | { readonly kind: 'libraries' }
    | {
        readonly kind: 'pdfs'
        readonly source:
          { readonly library: SupportedLocalLibrary } | { readonly catalogId: string }
        readonly query: string
        readonly offset: number
      }
  )

export interface ZoteroBatchPdfView {
  readonly ref: string
  readonly title: string
  readonly authors?: string
  readonly venue?: string
  readonly year?: number
  readonly fileLabel?: string
}

export type ZoteroBatchCatalogView =
  | {
      readonly kind: 'libraries'
      readonly libraries: readonly { library: SupportedLocalLibrary; name: string }[]
    }
  | {
      readonly kind: 'pdfs'
      readonly catalogId: string
      readonly rows: readonly ZoteroBatchPdfView[]
      readonly total: number
      readonly matching: number
    }

export interface ZoteroStartBatchParseRequestView extends ZoteroSessionRequestView {
  readonly catalogId: string
  readonly operationId: string
  readonly selection: { readonly all: boolean; readonly refs: readonly string[] }
}

export interface ZoteroBatchParseStatusRequestView extends ZoteroSessionRequestView {
  readonly offset: number
  readonly operationId?: string
}

export interface ZoteroBatchParseView {
  readonly operationId: string
  readonly state: 'running' | 'stopping' | 'completed' | 'cancelled' | 'failed'
  readonly total: number
  readonly parsed: number
  readonly reused: number
  readonly failed: number
  readonly skipped: number
  readonly current?: ZoteroBatchPdfView
  readonly error?: string
  readonly failures: readonly {
    readonly target: ZoteroBatchPdfView
    readonly code: string
    readonly message: string
  }[]
}

export interface ZoteroDocumentMaintenanceRemote {
  watchBatchParse: (
    request: ZoteroSessionRequestView,
    signal?: AbortSignal,
  ) => AsyncIterable<ZoteroBatchParseFrame>
  parsedIndexStatus: (
    request: ZoteroSessionRequestView,
    signal?: AbortSignal,
  ) => Promise<RemoteResult<ZoteroParsedIndexStatusView>>
  rebuildParsedIndex: (
    request: ZoteroSessionRequestView,
    signal?: AbortSignal,
  ) => Promise<RemoteResult<{ readonly jobId: string }>>
  batchPdfCatalog: (
    request: ZoteroBatchCatalogRequestView,
    signal?: AbortSignal,
  ) => Promise<RemoteResult<ZoteroBatchCatalogView>>
  startBatchParse: (
    request: ZoteroStartBatchParseRequestView,
    signal?: AbortSignal,
  ) => Promise<RemoteResult<ZoteroBatchParseView>>
  batchParseStatus: (
    request: ZoteroBatchParseStatusRequestView,
    signal?: AbortSignal,
  ) => Promise<RemoteResult<ZoteroBatchParseView | null>>
  cancelBatchParse: (
    request: ZoteroSessionRequestView & { operationId: string },
    signal?: AbortSignal,
  ) => Promise<RemoteResult<ZoteroBatchParseView>>
}

export type ZoteroBatchParseSummary = Omit<ZoteroBatchParseView, 'failures' | 'current'> & {
  readonly current?: { readonly title: string }
  readonly startedAt: number
  readonly finishedAt?: number
  readonly revision: number
}

export interface ZoteroBatchParseFrame {
  readonly batch: ZoteroBatchParseSummary | null
}

export interface ZoteroSemanticModelStatusRequestView {
  readonly model?: string
  readonly modelDir?: string
}

export interface ZoteroSemanticModelStatusResultView {
  readonly model: string
  readonly ready: boolean
  readonly downloading: boolean
  readonly path: string
  readonly downloadedBytes: number
  readonly totalBytes: number
  readonly percent: number
  readonly currentFile?: string
  readonly error?: string
  /** A committed install whose staging cleanup failed; the model still works. */
  readonly warning?: string
}

const ZOTERO_SEMANTIC_MODEL_STATUS_METHOD = 'semanticModelStatus'
const ZOTERO_SEMANTIC_MODEL_STATUS_INVOCATION_ID = 'dsh-zotero#zotero/semanticModelStatus'
export const ZOTERO_SEMANTIC_MODEL_STATUS_REQUEST_TYPE_SYMBOL =
  'dsh-zotero#ZoteroSemanticModelStatusRequestView'
export const ZOTERO_SEMANTIC_MODEL_STATUS_RESULT_TYPE_SYMBOL =
  'dsh-zotero#ZoteroSemanticModelStatusResultView'

export function zoteroSemanticModelStatusInvocation(
  param: InvocationDescriptor['parameters'][number]['codec'],
  result: InvocationDescriptor['result'],
): InvocationDescriptor {
  return {
    id: ZOTERO_SEMANTIC_MODEL_STATUS_INVOCATION_ID,
    service: ZOTERO_ENRICHMENT_SERVICE_KEY,
    namespace: ZOTERO_SETTINGS_NAMESPACE,
    method: ZOTERO_SEMANTIC_MODEL_STATUS_METHOD,
    invocation: { kind: ZOTERO_STATUS_INVOCATION_KIND },
    cancellation: { parameter: 'signal' },
    parameters: [{ name: 'request', wire: 'request', source: 'json', codec: param }],
    result,
  }
}

export interface ZoteroSemanticModelDownloadRequestView {
  readonly model?: string
  readonly source?: string
  readonly modelDir?: string
  /** Replace an existing bundle instead of answering `already-ready`. */
  readonly force?: boolean
}

export interface ZoteroSemanticModelDownloadResultView {
  readonly success: boolean
  readonly model: string
  readonly status: 'started' | 'already-ready' | 'downloading'
  readonly path: string
}

const ZOTERO_SEMANTIC_MODEL_DOWNLOAD_METHOD = 'downloadSemanticModel'
const ZOTERO_SEMANTIC_MODEL_DOWNLOAD_INVOCATION_ID = 'dsh-zotero#zotero/downloadSemanticModel'
export const ZOTERO_SEMANTIC_MODEL_DOWNLOAD_REQUEST_TYPE_SYMBOL =
  'dsh-zotero#ZoteroSemanticModelDownloadRequestView'
export const ZOTERO_SEMANTIC_MODEL_DOWNLOAD_RESULT_TYPE_SYMBOL =
  'dsh-zotero#ZoteroSemanticModelDownloadResultView'

export function zoteroSemanticModelDownloadInvocation(
  param: InvocationDescriptor['parameters'][number]['codec'],
  result: InvocationDescriptor['result'],
): InvocationDescriptor {
  return {
    id: ZOTERO_SEMANTIC_MODEL_DOWNLOAD_INVOCATION_ID,
    service: ZOTERO_ENRICHMENT_SERVICE_KEY,
    namespace: ZOTERO_SETTINGS_NAMESPACE,
    method: ZOTERO_SEMANTIC_MODEL_DOWNLOAD_METHOD,
    invocation: { kind: ZOTERO_STATUS_INVOCATION_KIND },
    cancellation: { parameter: 'signal' },
    parameters: [{ name: 'request', wire: 'request', source: 'json', codec: param }],
    result,
  }
}

export interface ZoteroSemanticModelCancelRequestView {
  readonly model?: string
  readonly modelDir?: string
}

export interface ZoteroSemanticModelCancelResultView {
  readonly cancelled: boolean
}

const ZOTERO_SEMANTIC_MODEL_CANCEL_METHOD = 'cancelSemanticModelDownload'
const ZOTERO_SEMANTIC_MODEL_CANCEL_INVOCATION_ID = 'dsh-zotero#zotero/cancelSemanticModelDownload'
export const ZOTERO_SEMANTIC_MODEL_CANCEL_REQUEST_TYPE_SYMBOL =
  'dsh-zotero#ZoteroSemanticModelCancelRequestView'
export const ZOTERO_SEMANTIC_MODEL_CANCEL_RESULT_TYPE_SYMBOL =
  'dsh-zotero#ZoteroSemanticModelCancelResultView'

export function zoteroSemanticModelCancelInvocation(
  param: InvocationDescriptor['parameters'][number]['codec'],
  result: InvocationDescriptor['result'],
): InvocationDescriptor {
  return {
    id: ZOTERO_SEMANTIC_MODEL_CANCEL_INVOCATION_ID,
    service: ZOTERO_ENRICHMENT_SERVICE_KEY,
    namespace: ZOTERO_SETTINGS_NAMESPACE,
    method: ZOTERO_SEMANTIC_MODEL_CANCEL_METHOD,
    invocation: { kind: ZOTERO_STATUS_INVOCATION_KIND },
    cancellation: { parameter: 'signal' },
    parameters: [{ name: 'request', wire: 'request', source: 'json', codec: param }],
    result,
  }
}

export interface ZoteroSemanticModelDeleteRequestView {
  readonly model?: string
  readonly modelDir?: string
}

export interface ZoteroSemanticModelDeleteResultView {
  readonly success: boolean
  readonly model: string
  readonly path: string
  readonly removed: boolean
  readonly removedFiles: number
  readonly removedBytes: number
}

const ZOTERO_SEMANTIC_MODEL_DELETE_METHOD = 'deleteSemanticModel'
const ZOTERO_SEMANTIC_MODEL_DELETE_INVOCATION_ID = 'dsh-zotero#zotero/deleteSemanticModel'
export const ZOTERO_SEMANTIC_MODEL_DELETE_REQUEST_TYPE_SYMBOL =
  'dsh-zotero#ZoteroSemanticModelDeleteRequestView'
export const ZOTERO_SEMANTIC_MODEL_DELETE_RESULT_TYPE_SYMBOL =
  'dsh-zotero#ZoteroSemanticModelDeleteResultView'

export function zoteroSemanticModelDeleteInvocation(
  param: InvocationDescriptor['parameters'][number]['codec'],
  result: InvocationDescriptor['result'],
): InvocationDescriptor {
  return {
    id: ZOTERO_SEMANTIC_MODEL_DELETE_INVOCATION_ID,
    service: ZOTERO_ENRICHMENT_SERVICE_KEY,
    namespace: ZOTERO_SETTINGS_NAMESPACE,
    method: ZOTERO_SEMANTIC_MODEL_DELETE_METHOD,
    invocation: { kind: ZOTERO_STATUS_INVOCATION_KIND },
    cancellation: { parameter: 'signal' },
    parameters: [{ name: 'request', wire: 'request', source: 'json', codec: param }],
    result,
  }
}

/** The browse kinds the library panel lists; the tool-facing kinds stay tool-only. */
type ZoteroLibraryBrowseKind = Exclude<ZoteroBrowseKind, 'itemFields'>

/** A panel browse request: one bounded listing of a navigation endpoint. */
export interface ZoteroLibraryBrowseRequestView {
  readonly kind: ZoteroLibraryBrowseKind
  /** The library whose collections/saved searches to list; omitted defaults to user/0. */
  readonly library?: SupportedLocalLibrary
  /** Collections only: the parent collection ref whose children to list; omitted lists top-level. */
  readonly parentRef?: string
  /** Tags only: the tag-name search text the Local API filters by. */
  readonly q?: string
  /** Tags only: how `q` matches a tag name. */
  readonly match?: 'contains' | 'startsWith'
  readonly offset: number
  readonly limit: number
}

/** One library row (from `kind: 'libraries'`), discriminated for the wire. */
export interface ZoteroLibraryRowView {
  readonly kind: 'library'
  readonly library: SupportedLocalLibrary
  readonly name: string
}

/** One collection row with its breadcrumb path (from `kind: 'collections'`). */
export interface ZoteroCollectionRowView {
  readonly kind: 'collection'
  readonly ref: string
  readonly name: string
  readonly parentRef?: string
  readonly path: readonly string[]
  readonly depth: number
  /** Sub-collections Zotero counted (`meta.numCollections`); absent when unreported. */
  readonly childCount?: number
  /** Items Zotero counted directly (`meta.numItems`); absent when unreported. */
  readonly itemCount?: number
}

/** One stored Zotero condition; unknown condition names are preserved as strings. */
export interface ZoteroSavedSearchConditionView {
  readonly condition: string
  readonly operator: string
  readonly value: string
}

/** One saved-search row (from `kind: 'savedSearches'`). */
export interface ZoteroSavedSearchRowView {
  readonly kind: 'savedSearch'
  readonly ref: string
  readonly name: string
  readonly conditions: readonly ZoteroSavedSearchConditionView[]
}

/** One row of a panel browse listing, discriminated by `kind` (unlike the domain union). */
export type ZoteroLibraryBrowseItemView =
  | ZoteroLibraryRowView
  | ZoteroCollectionRowView
  | ZoteroSavedSearchRowView
  | { readonly kind: 'tag'; readonly tag: string }
  | { readonly kind: 'itemType'; readonly itemType: string; readonly localized?: string }

/** A panel browse result: the requested page of one navigation listing. */
export interface ZoteroLibraryBrowseResultView {
  readonly libraryVersion?: number
  readonly kind: ZoteroLibraryBrowseKind
  readonly items: readonly ZoteroLibraryBrowseItemView[]
  readonly total: number
  readonly offset: number
  readonly returned: number
  /** The page size the host actually served (`min(request.limit, maxBrowseResults)`). */
  readonly limit: number
  readonly nextOffset?: number
}

/** The item-set scopes the panel lists; `trash` is panel-only and absent from the tool scopes. */
export type ZoteroLibrarySearchScopeView = ZoteroSearchScope

/** Sort fields the panel offers; the domain union is the one source. */
export type ZoteroLibrarySortField = ZoteroSortField

/** A panel item-list request over one scope. */
export interface ZoteroLibrarySearchRequestView {
  readonly scope: ZoteroLibrarySearchScopeView
  /** Library for library/trash scopes and name resolution; omitted defaults to user/0. */
  readonly library?: SupportedLocalLibrary
  readonly q?: string
  readonly sort: ZoteroLibrarySortField
  readonly direction: 'asc' | 'desc'
  readonly offset: number
  readonly limit: number
  readonly itemLevel?: 'top' | 'all'
  readonly itemTypes?: readonly string[]
  readonly tags?: readonly string[]
  readonly tagMatch?: 'all' | 'any'
  readonly yearFrom?: number
  readonly yearTo?: number
  readonly hasAttachment?: boolean
  /**
   * The panel's data generation: every refresh and invalidation bumps it, so
   * the host's filtered-search index treats the request as a new filter
   * definition instead of serving a page of the previous scan.
   */
  readonly cacheGeneration?: number
}

/** One item row of a panel listing (the domain's compact search hit, mirrored). */
export interface ZoteroSearchItemView {
  readonly ref: string
  readonly title: string
  readonly creatorSummary: string
  /**
   * The structured author names, ready for display; absent when Zotero reported
   * no author-type creators. The panel renders these instead of the opaque
   * `creatorSummary`, whose locale-formatted conjunction is outside our control.
   */
  readonly authors?: readonly string[]
  /** The venue Zotero reports (journal, proceedings, book, conference). */
  readonly venue?: string
  readonly publicationTitle?: string
  readonly year?: number
  readonly itemType: string
  readonly parentRef?: string
  readonly bestAttachmentRef?: string
  readonly bestAttachmentType?: string
  readonly attachmentSize?: number
  readonly extra?: string
  readonly doi?: string
}

/** A panel item-list result: the paged primary hits only (no note supplement). */
export interface ZoteroSearchResultView {
  readonly scope: ZoteroResolvedScope
  readonly items: readonly ZoteroSearchItemView[]
  readonly total: number
  readonly offset: number
  readonly returned: number
  /** The page size the host actually served (`min(request.limit, maxSearchResults)`). */
  readonly limit: number
  readonly nextOffset?: number
}

/** The child listings an item detail serves and pages through. */
export type ZoteroChildListingKind = ZoteroInclude

export type ZoteroLibraryChangeView =
  | { readonly kind: 'baseline' | 'resync'; readonly sequence: number }
  | {
      readonly kind: 'committed' | 'uncertain'
      readonly sequence: number
      readonly source: 'owner' | 'agent'
      readonly library: SupportedLocalLibrary
      readonly serverId?: string
      /** Absent when the affected objects cannot be enumerated. */
      readonly refs?: readonly string[]
    }

/** A panel item-detail request: one ref plus the child kinds to include. */
export interface ZoteroLibraryItemRequestView {
  readonly sessionId?: string
  readonly ref: string
  readonly include: readonly ZoteroChildListingKind[]
  readonly childPages?: Readonly<
    Partial<Record<ZoteroChildListingKind, { readonly offset: number; readonly limit: number }>>
  >
}

/** A panel child-page request: one ref, one kind, and its page window. */
export interface ZoteroLibraryChildPageRequestView {
  readonly parentProof?: string
  readonly ref: string
  readonly kind: ZoteroChildListingKind
  readonly offset: number
  readonly limit: number
}

/** One creator of an item (the domain's creator record, mirrored). */
interface ZoteroCreatorView {
  readonly creatorType: string
  readonly name?: string
  readonly firstName?: string
  readonly lastName?: string
}

/** One note row of an item's notes listing. */
export interface ZoteroNoteRowView {
  readonly ref: string
  readonly text: string
  readonly truncated: boolean
  readonly parentRef?: string
}

/** One annotation row of an attachment's annotation listing. */
export interface ZoteroAnnotationRowView {
  readonly ref: string
  readonly type: string
  readonly text: string
  readonly comment?: string
  readonly color?: string
  readonly pageLabel?: string
  readonly version?: number
  readonly tags?: readonly string[]
  readonly position?: PdfPageRegion
  readonly parentRef?: string
}

export type ZoteroReaderAnnotationsRequest = Pick<
  ZoteroLibraryChildPageRequestView,
  'ref' | 'offset' | 'limit'
> & { readonly sessionId: string }

export interface ZoteroReaderAnnotationsView extends ZoteroChildRowsView<ZoteroAnnotationRowView> {
  readonly userWriteEnabled: boolean
}

export type ZoteroReaderDetailsRequest = Pick<
  ZoteroReaderAnnotationsRequest,
  'ref' | 'sessionId'
> & {
  readonly offset: number
  readonly notesOffset?: number
}

export type ZoteroReaderNoteRequest = Pick<ZoteroReaderDetailsRequest, 'ref' | 'sessionId'>
export type ZoteroReaderTitleRequest = Pick<ZoteroReaderDetailsRequest, 'ref' | 'sessionId'>

export interface ZoteroReaderPdfDigestRequest {
  readonly sessionId: string
  readonly path: string
  readonly absolutePath: string
  readonly version: string
  readonly length: number
}

export interface ZoteroReaderTranslateRequest {
  readonly sessionId: string
  readonly text: string
  readonly target: (typeof import('./constants.js').ZOTERO_READER_TRANSLATION_LANGUAGES)[number]
  /** `markdown` asks the model to preserve document structure. */
  readonly format?: 'text' | 'markdown'
  /**
   * Bounded reference about the surrounding document. It is never translated
   * and only helps a long Markdown document keep one vocabulary across chunks.
   */
  readonly context?: string
}

export interface ZoteroReaderNoteView {
  readonly ref: string
  readonly title: string
  readonly html?: string
  readonly text: string
  readonly truncated: boolean
  readonly version?: number
  readonly editableRuns?: readonly Pick<ZoteroNoteTextEdit, 'offset' | 'text'>[]
}

export type ZoteroReaderWriteNoteRequest = ZoteroReaderNoteRequest &
  (
    | { readonly operation: 'create'; readonly markdown: string }
    | {
        readonly operation: 'edit'
        readonly expectedVersion: number
        readonly edits: readonly ZoteroNoteTextEdit[]
      }
    | {
        readonly operation: 'replace'
        readonly expectedVersion: number
        readonly markdown: string
      }
    | { readonly operation: 'delete'; readonly expectedVersion: number }
  )

export interface ZoteroReaderUpdateAnnotationRequest {
  readonly sessionId: string
  readonly ref: string
  readonly expectedVersion: number
  readonly tagChanges?: { readonly add?: readonly string[]; readonly remove?: readonly string[] }
  readonly set: {
    readonly annotationComment?: string
    readonly annotationColor?: string
    readonly annotationPageLabel?: string
    readonly annotationType?: 'highlight' | 'underline'
  }
}

export interface ZoteroReaderCreateAnnotationsRequest {
  readonly sessionId: string
  readonly ref: string
  readonly type: 'highlight' | 'underline'
  readonly color: string
  readonly comment?: string
  readonly file: {
    readonly path: string
    readonly absolutePath: string
    readonly version: string
    readonly length: number
    readonly fingerprint: string
  }
  readonly pages: readonly PdfAnnotationSelectionPage[]
}

export type ZoteroReaderDeleteAnnotationRequest = Pick<
  ZoteroReaderUpdateAnnotationRequest,
  'sessionId' | 'ref' | 'expectedVersion'
>

export type ZoteroReaderCreateAnnotationsView =
  | { readonly kind: 'declined' }
  | {
      readonly kind: 'settled'
      readonly operation: 'createAnnotations'
      readonly attachmentRef: string
      readonly serverId: string
      readonly pages: readonly (
        | { readonly pageIndex: number; readonly status: 'applied'; readonly ref: string }
        | {
            readonly pageIndex: number
            readonly status: 'committed-unverified'
            readonly ref?: string
          }
        | { readonly pageIndex: number; readonly status: 'failed'; readonly message: string }
      )[]
    }

/** One attachment row of an item's attachment listing. */
export interface ZoteroAttachmentRowView {
  readonly ref: string
  readonly title: string
  readonly contentType: string
}

/** One bounded child listing the detail view serves: a total plus the rows returned. */
export interface ZoteroChildRowsView<T> {
  readonly total: number
  readonly returned: number
  readonly offset: number
  /** The page size the host actually served (the include's configured record cap). */
  readonly limit: number
  readonly nextOffset?: number
  readonly items: readonly T[]
}

/** The panel's item detail: the domain's normalized record with the panel's include set applied. */
export interface ZoteroItemDetailView {
  readonly parentProof?: string
  readonly ref: string
  /** Local Zotero object version used to fence panel edits. */
  readonly version?: number
  readonly itemType: string
  readonly title: string
  readonly creators: readonly ZoteroCreatorView[]
  readonly extra?: string
  readonly date?: string
  readonly year?: number
  readonly venue?: string
  readonly publicationTitle?: string
  readonly doi?: string
  readonly url?: string
  readonly abstract?: string
  readonly abstractTruncated: boolean
  readonly noteBody?: { readonly text: string; readonly truncated: boolean }
  readonly noteWriteEnabled?: boolean
  readonly tags: readonly string[]
  readonly collections: readonly { ref: string; name?: string }[]
  readonly children: { readonly total: number }
  readonly bestAttachment?: ZoteroAttachmentRowView
  readonly notes?: ZoteroChildRowsView<ZoteroNoteRowView>
  readonly annotations?: ZoteroChildRowsView<ZoteroAnnotationRowView>
  readonly attachments?: ZoteroChildRowsView<ZoteroAttachmentRowView>
}

/** One child page, discriminated by the kind it carries. */
export type ZoteroChildPageView =
  | { readonly kind: 'notes'; readonly page: ZoteroChildRowsView<ZoteroNoteRowView> }
  | { readonly kind: 'attachments'; readonly page: ZoteroChildRowsView<ZoteroAttachmentRowView> }
  | { readonly kind: 'annotations'; readonly page: ZoteroChildRowsView<ZoteroAnnotationRowView> }

/** The export formats the panel offers; the domain union is the one source. */
export type ZoteroLibraryExportFormatView = ZoteroExportFormat

/**
 * A panel export request: the item refs and format, plus the optional CSL
 * style/locale for citation and bibliography. Omitted style/locale let the
 * host apply its configured defaults, exactly like the tool request.
 */
export interface ZoteroLibraryExportRequestView {
  readonly refs: readonly string[]
  readonly format: ZoteroLibraryExportFormatView
  readonly style?: string
  readonly locale?: string
}

/**
 * A panel export result, discriminated by `format` and mirroring the domain's
 * text arm ({@link ZoteroExportTextResult}): citation pairs each ref with
 * Zotero's own HTML citation, bibliography yields the joined CSL body, and the
 * translator formats carry the merged body only. The panel renders text and
 * citations; per-document itemization stays on the tool's `zotero_export`
 * result and never crosses this boundary.
 */
export type ZoteroLibraryExportResultView =
  | {
      readonly format: 'citation'
      readonly style?: string
      readonly locale?: string
      readonly citations: readonly { readonly ref: string; readonly text: string }[]
    }
  | {
      readonly format: 'bibliography'
      readonly style?: string
      readonly locale?: string
      readonly text: string
    }
  | {
      readonly format: 'bibtex' | 'biblatex' | 'ris' | 'csljson'
      readonly style?: string
      readonly locale?: string
      readonly text: string
    }
  | {
      readonly format: 'csv'
      readonly text: string
    }

export const ZOTERO_LIBRARY_BROWSE_REQUEST_TYPE_SYMBOL = 'dsh-zotero#ZoteroLibraryBrowseRequestView'

export const ZOTERO_LIBRARY_BROWSE_RESULT_TYPE_SYMBOL = 'dsh-zotero#ZoteroLibraryBrowseResultView'

export const ZOTERO_LIBRARY_SEARCH_REQUEST_TYPE_SYMBOL = 'dsh-zotero#ZoteroLibrarySearchRequestView'

export const ZOTERO_LIBRARY_SEARCH_RESULT_TYPE_SYMBOL = 'dsh-zotero#ZoteroSearchResultView'

export const ZOTERO_LIBRARY_ITEM_REQUEST_TYPE_SYMBOL = 'dsh-zotero#ZoteroLibraryItemRequestView'

export const ZOTERO_LIBRARY_ITEM_RESULT_TYPE_SYMBOL = 'dsh-zotero#ZoteroItemDetailView'

export const ZOTERO_LIBRARY_CHILD_PAGE_REQUEST_TYPE_SYMBOL =
  'dsh-zotero#ZoteroLibraryChildPageRequestView'

export const ZOTERO_LIBRARY_CHILD_PAGE_RESULT_TYPE_SYMBOL = 'dsh-zotero#ZoteroChildPageView'

export const ZOTERO_LIBRARY_EXPORT_REQUEST_TYPE_SYMBOL = 'dsh-zotero#ZoteroLibraryExportRequestView'

export const ZOTERO_LIBRARY_EXPORT_RESULT_TYPE_SYMBOL = 'dsh-zotero#ZoteroLibraryExportResultView'

const ZOTERO_LIBRARY_BROWSE_INVOCATION_ID = 'dsh-zotero#zotero/browse'

const ZOTERO_LIBRARY_SEARCH_INVOCATION_ID = 'dsh-zotero#zotero/search'

const ZOTERO_LIBRARY_ITEM_INVOCATION_ID = 'dsh-zotero#zotero/item'

const ZOTERO_LIBRARY_CHILD_PAGE_INVOCATION_ID = 'dsh-zotero#zotero/childPage'

const ZOTERO_LIBRARY_EXPORT_INVOCATION_ID = 'dsh-zotero#zotero/export'

const ZOTERO_LIBRARY_BROWSE_METHOD = 'browse'

const ZOTERO_LIBRARY_SEARCH_METHOD = 'search'

const ZOTERO_LIBRARY_ITEM_METHOD = 'item'

const ZOTERO_LIBRARY_CHILD_PAGE_METHOD = 'childPage'

const ZOTERO_LIBRARY_EXPORT_METHOD = 'export'

/**
 * Settings namespace of the library panel's configuration section. Must spell
 * the `cordis.patch.yml` row id (`library`): the harness settings plane
 * addresses every section by its loader entry id, so any other spelling
 * leaves the form permanently unavailable.
 */
export const ZOTERO_LIBRARY_SETTINGS_NAMESPACE = 'library'

/** Cordis service key for the library panel remote service. */
export const ZOTERO_LIBRARY_SERVICE_KEY = 'zoteroLibrary'
export const ZOTERO_READER_SERVICE_KEY = 'reader'
export { ZOTERO_ENRICHMENT_SERVICE_KEY }

export interface ZoteroLibraryWriteResultView {
  readonly kind: 'applied' | 'restored' | 'partial' | 'declined' | 'committed-unverified' | 'failed'
  readonly message: string
  readonly code?: string
  readonly operation?:
    | 'create'
    | 'edit'
    | 'replace'
    | 'delete'
    | 'update'
    | 'createAnnotations'
    | 'updateAnnotation'
    | 'deleteAnnotation'
  readonly ref?: string
  readonly key?: string
  readonly serverId?: string
  readonly items?: readonly {
    readonly ref: string
    readonly status: 'restored' | 'trashed' | 'committed-unverified' | 'failed' | 'unchanged'
    readonly message?: string
  }[]
}
export const ZOTERO_LIBRARY_WRITE_RESULT_TYPE_SYMBOL = 'dsh-zotero#ZoteroLibraryWriteResultView'

/** Owner-submitted scalar metadata edit from the Literature panel. */
export interface ZoteroLibraryWriteItemRequestView {
  readonly ref: string
  readonly expectedVersion: number
  readonly set: Partial<Readonly<Record<ZoteroUpdatableItemField, string>>>
}
export const ZOTERO_LIBRARY_WRITE_ITEM_REQUEST_TYPE_SYMBOL =
  'dsh-zotero#ZoteroLibraryWriteItemRequestView'

/** Owner-submitted tag changes for one item. Add/remove are exact tag operations. */
export interface ZoteroLibraryWriteItemTagsRequestView {
  readonly ref: string
  readonly expectedVersion: number
  readonly add?: readonly string[]
  readonly remove?: readonly string[]
}
export const ZOTERO_LIBRARY_WRITE_ITEM_TAGS_REQUEST_TYPE_SYMBOL =
  'dsh-zotero#ZoteroLibraryWriteItemTagsRequestView'

/** Owner-submitted collection membership changes for one item. */
export interface ZoteroLibraryWriteItemCollectionsRequestView {
  readonly ref: string
  readonly expectedVersion: number
  readonly add?: readonly string[]
  readonly remove?: readonly string[]
}
export const ZOTERO_LIBRARY_WRITE_ITEM_COLLECTIONS_REQUEST_TYPE_SYMBOL =
  'dsh-zotero#ZoteroLibraryWriteItemCollectionsRequestView'

/** Owner-submitted linked note creation from the Literature panel. */
export interface ZoteroLibraryWriteNoteRequestView {
  readonly ref: string
  readonly markdown: string
}
export const ZOTERO_LIBRARY_WRITE_NOTE_REQUEST_TYPE_SYMBOL =
  'dsh-zotero#ZoteroLibraryWriteNoteRequestView'
export interface ZoteroLibraryRestoreRequestView {
  readonly ref: string
}
export const ZOTERO_LIBRARY_RESTORE_REQUEST_TYPE_SYMBOL =
  'dsh-zotero#ZoteroLibraryRestoreRequestView'
export interface ZoteroLibraryCreateCollectionRequestView {
  readonly name: string
  readonly parentRef?: string
}
export const ZOTERO_LIBRARY_CREATE_COLLECTION_REQUEST_TYPE_SYMBOL =
  'dsh-zotero#ZoteroLibraryCreateCollectionRequestView'
export interface ZoteroLibraryRenameCollectionRequestView {
  readonly ref: string
  readonly name: string
}
export const ZOTERO_LIBRARY_RENAME_COLLECTION_REQUEST_TYPE_SYMBOL =
  'dsh-zotero#ZoteroLibraryRenameCollectionRequestView'
export interface ZoteroCollectionDeleteTargetView {
  readonly ref: string
  readonly serverId: string
  readonly version: number
  readonly libraryVersion: number
  readonly descendants: readonly { readonly ref: string; readonly version: number }[]
}
export interface ZoteroLibraryCollectionDeletePreviewRequestView {
  readonly ref: string
}
export interface ZoteroLibraryCollectionDeletePreviewView {
  readonly target: ZoteroCollectionDeleteTargetView
}
export interface ZoteroLibraryDeleteCollectionRequestView {
  readonly target: ZoteroCollectionDeleteTargetView
}
export const ZOTERO_LIBRARY_COLLECTION_DELETE_PREVIEW_REQUEST_TYPE_SYMBOL =
  'dsh-zotero#ZoteroLibraryCollectionDeletePreviewRequestView'
export const ZOTERO_LIBRARY_COLLECTION_DELETE_PREVIEW_TYPE_SYMBOL =
  'dsh-zotero#ZoteroLibraryCollectionDeletePreviewView'
export const ZOTERO_LIBRARY_DELETE_COLLECTION_REQUEST_TYPE_SYMBOL =
  'dsh-zotero#ZoteroLibraryDeleteCollectionRequestView'
export interface ZoteroItemTrashTargetView {
  readonly ref: string
  readonly serverId: string
  readonly version: number
  readonly descendants: readonly { readonly ref: string; readonly version: number }[]
}
export interface ZoteroLibraryItemTrashPreviewRequestView {
  readonly ref: string
}
export interface ZoteroLibraryItemTrashPreviewView {
  readonly target: ZoteroItemTrashTargetView
}
export interface ZoteroLibraryTrashItemRequestView {
  readonly target: ZoteroItemTrashTargetView
}
export const ZOTERO_LIBRARY_ITEM_TRASH_PREVIEW_REQUEST_TYPE_SYMBOL =
  'dsh-zotero#ZoteroLibraryItemTrashPreviewRequestView'
export const ZOTERO_LIBRARY_ITEM_TRASH_PREVIEW_TYPE_SYMBOL =
  'dsh-zotero#ZoteroLibraryItemTrashPreviewView'
export const ZOTERO_LIBRARY_TRASH_ITEM_REQUEST_TYPE_SYMBOL =
  'dsh-zotero#ZoteroLibraryTrashItemRequestView'
export interface ZoteroLibraryCreateItemRequestView {
  readonly itemType: (typeof import('./constants.js').ZOTERO_CREATABLE_ITEM_TYPES)[number]
  readonly title?: string
  readonly url?: string
  readonly date?: string
  readonly doi?: string
  readonly abstractNote?: string
  readonly publicationTitle?: string
  readonly creators?: readonly {
    readonly creatorType: string
    readonly name?: string
    readonly firstName?: string
    readonly lastName?: string
  }[]
  readonly tags?: readonly string[]
  readonly collections?: readonly string[]
}
export const ZOTERO_LIBRARY_CREATE_ITEM_REQUEST_TYPE_SYMBOL =
  'dsh-zotero#ZoteroLibraryCreateItemRequestView'
export type ZoteroLibraryManageSavedSearchRequestView =
  | {
      readonly operation: 'create'
      readonly name: string
      readonly query: string
    }
  | {
      readonly operation: 'rename'
      readonly ref: string
      readonly name: string
    }
  | {
      readonly operation: 'delete'
      readonly ref: string
    }
export const ZOTERO_LIBRARY_MANAGE_SAVED_SEARCH_REQUEST_TYPE_SYMBOL =
  'dsh-zotero#ZoteroLibraryManageSavedSearchRequestView'
/**
 * Build one library invocation descriptor: every panel endpoint takes a single
 * named `request` object, so only the id and method differ between them.
 * @param id - the endpoint's generated identity.
 * @param method - the service method the endpoint calls.
 */
function libraryInvocation(
  id: string,
  method: string,
  param: InvocationDescriptor['parameters'][number]['codec'],
  result: InvocationDescriptor['result'],
  service = ZOTERO_LIBRARY_SERVICE_KEY,
): InvocationDescriptor {
  return {
    id,
    service,
    namespace: ZOTERO_SETTINGS_NAMESPACE,
    method,
    invocation: { kind: ZOTERO_STATUS_INVOCATION_KIND },
    cancellation: { parameter: 'signal' },
    parameters: [{ name: 'request', wire: 'request', source: 'json', codec: param }],
    result,
  }
}

export function zoteroReaderInvocation(
  method: Extract<keyof ZoteroRemoteContract, `reader${string}`>,
  param: InvocationDescriptor['parameters'][number]['codec'],
  result: InvocationDescriptor['result'],
): InvocationDescriptor {
  return libraryInvocation(
    `dsh-zotero#zotero/${method}`,
    method,
    param,
    result,
    ZOTERO_READER_SERVICE_KEY,
  )
}

/** The panel browse invocation (one navigation listing). */
export function zoteroLibraryBrowseInvocation(
  param: InvocationDescriptor['parameters'][number]['codec'],
  result: InvocationDescriptor['result'],
): InvocationDescriptor {
  return libraryInvocation(
    ZOTERO_LIBRARY_BROWSE_INVOCATION_ID,
    ZOTERO_LIBRARY_BROWSE_METHOD,
    param,
    result,
  )
}

/** The panel search invocation (one item-list page over one scope). */
export function zoteroLibrarySearchInvocation(
  param: InvocationDescriptor['parameters'][number]['codec'],
  result: InvocationDescriptor['result'],
): InvocationDescriptor {
  return libraryInvocation(
    ZOTERO_LIBRARY_SEARCH_INVOCATION_ID,
    ZOTERO_LIBRARY_SEARCH_METHOD,
    param,
    result,
  )
}

export function zoteroLibraryChangesInvocation(
  param: InvocationDescriptor['parameters'][number]['codec'],
  result: InvocationDescriptor['result'],
): InvocationDescriptor {
  return {
    ...libraryInvocation('dsh-zotero#zotero/libraryChanges', 'libraryChanges', param, result),
    mode: 'stream',
  }
}

/** The panel item-detail invocation (one ref plus its child pages). */
export function zoteroLibraryItemInvocation(
  param: InvocationDescriptor['parameters'][number]['codec'],
  result: InvocationDescriptor['result'],
): InvocationDescriptor {
  return libraryInvocation(
    ZOTERO_LIBRARY_ITEM_INVOCATION_ID,
    ZOTERO_LIBRARY_ITEM_METHOD,
    param,
    result,
  )
}

/** The panel child-page invocation (one ref, one kind, one page window). */
export function zoteroLibraryChildPageInvocation(
  param: InvocationDescriptor['parameters'][number]['codec'],
  result: InvocationDescriptor['result'],
): InvocationDescriptor {
  return libraryInvocation(
    ZOTERO_LIBRARY_CHILD_PAGE_INVOCATION_ID,
    ZOTERO_LIBRARY_CHILD_PAGE_METHOD,
    param,
    result,
  )
}

/** The panel export invocation (one item ref plus the citation/BibTeX format). */
export function zoteroLibraryExportInvocation(
  param: InvocationDescriptor['parameters'][number]['codec'],
  result: InvocationDescriptor['result'],
): InvocationDescriptor {
  return libraryInvocation(
    ZOTERO_LIBRARY_EXPORT_INVOCATION_ID,
    ZOTERO_LIBRARY_EXPORT_METHOD,
    param,
    result,
  )
}

/** The panel's owner-submitted scalar item edit. */
export function zoteroLibraryWriteItemInvocation(
  param: InvocationDescriptor['parameters'][number]['codec'],
  result: InvocationDescriptor['result'],
): InvocationDescriptor {
  return libraryInvocation('dsh-zotero#zotero/writeItem', 'writeItem', param, result)
}

/** The panel's owner-submitted tag edit. */
export function zoteroLibraryWriteItemTagsInvocation(
  param: InvocationDescriptor['parameters'][number]['codec'],
  result: InvocationDescriptor['result'],
): InvocationDescriptor {
  return libraryInvocation('dsh-zotero#zotero/writeItemTags', 'writeItemTags', param, result)
}

/** The panel's owner-submitted collection membership edit. */
export function zoteroLibraryWriteItemCollectionsInvocation(
  param: InvocationDescriptor['parameters'][number]['codec'],
  result: InvocationDescriptor['result'],
): InvocationDescriptor {
  return libraryInvocation(
    'dsh-zotero#zotero/writeItemCollections',
    'writeItemCollections',
    param,
    result,
  )
}

/** Owner-submitted linked note creation from the Literature panel. */
export function zoteroLibraryWriteNoteInvocation(
  param: InvocationDescriptor['parameters'][number]['codec'],
  result: InvocationDescriptor['result'],
): InvocationDescriptor {
  return libraryInvocation('dsh-zotero#zotero/writeNote', 'writeNote', param, result)
}

/** Owner-submitted Trash restoration from the Literature panel. */
export function zoteroLibraryRestoreInvocation(
  param: InvocationDescriptor['parameters'][number]['codec'],
  result: InvocationDescriptor['result'],
): InvocationDescriptor {
  return libraryInvocation('dsh-zotero#zotero/restoreItem', 'restoreItem', param, result)
}

export function zoteroLibraryCreateCollectionInvocation(
  param: InvocationDescriptor['parameters'][number]['codec'],
  result: InvocationDescriptor['result'],
): InvocationDescriptor {
  return libraryInvocation('dsh-zotero#zotero/createCollection', 'createCollection', param, result)
}

export function zoteroLibraryRenameCollectionInvocation(
  param: InvocationDescriptor['parameters'][number]['codec'],
  result: InvocationDescriptor['result'],
): InvocationDescriptor {
  return libraryInvocation('dsh-zotero#zotero/renameCollection', 'renameCollection', param, result)
}

export function zoteroLibraryCollectionDeletePreviewInvocation(
  param: InvocationDescriptor['parameters'][number]['codec'],
  result: InvocationDescriptor['result'],
): InvocationDescriptor {
  return libraryInvocation(
    'dsh-zotero#zotero/previewCollectionDelete',
    'previewCollectionDelete',
    param,
    result,
  )
}

export function zoteroLibraryDeleteCollectionInvocation(
  param: InvocationDescriptor['parameters'][number]['codec'],
  result: InvocationDescriptor['result'],
): InvocationDescriptor {
  return libraryInvocation('dsh-zotero#zotero/deleteCollection', 'deleteCollection', param, result)
}

export function zoteroLibraryItemTrashPreviewInvocation(
  param: InvocationDescriptor['parameters'][number]['codec'],
  result: InvocationDescriptor['result'],
): InvocationDescriptor {
  return libraryInvocation('dsh-zotero#zotero/previewItemTrash', 'previewItemTrash', param, result)
}

export function zoteroLibraryTrashItemInvocation(
  param: InvocationDescriptor['parameters'][number]['codec'],
  result: InvocationDescriptor['result'],
): InvocationDescriptor {
  return libraryInvocation('dsh-zotero#zotero/trashItem', 'trashItem', param, result)
}

export function zoteroLibraryCreateItemInvocation(
  param: InvocationDescriptor['parameters'][number]['codec'],
  result: InvocationDescriptor['result'],
): InvocationDescriptor {
  return libraryInvocation('dsh-zotero#zotero/createItem', 'createItem', param, result)
}

export function zoteroLibraryManageSavedSearchInvocation(
  param: InvocationDescriptor['parameters'][number]['codec'],
  result: InvocationDescriptor['result'],
): InvocationDescriptor {
  return libraryInvocation(
    'dsh-zotero#zotero/manageSavedSearch',
    'manageSavedSearch',
    param,
    result,
  )
}

export interface ZoteroCollectionPathRequestView {
  readonly library: SupportedLocalLibrary
  readonly ref: string
  readonly libraryVersion: number
}
export interface ZoteroCollectionPathResultView {
  readonly library: SupportedLocalLibrary
  readonly libraryVersion: number
  readonly path: readonly ZoteroCollectionRowView[]
}
export const ZOTERO_COLLECTION_PATH_REQUEST_TYPE_SYMBOL =
  'dsh-zotero#ZoteroCollectionPathRequestView'
export const ZOTERO_COLLECTION_PATH_RESULT_TYPE_SYMBOL = 'dsh-zotero#ZoteroCollectionPathResultView'
export function zoteroCollectionPathInvocation(
  param: InvocationDescriptor['parameters'][number]['codec'],
  result: InvocationDescriptor['result'],
): InvocationDescriptor {
  return libraryInvocation('dsh-zotero#zotero/collectionPath', 'collectionPath', param, result)
}

/** A private reading file, released when its last reader closes or the plugin unloads. */
export interface ZoteroUrlPdfView {
  readonly ref: string
  readonly title: string
  readonly contentType: 'application/pdf'
  readonly path: string
  readonly lease: string
}

export interface ZoteroReadUrlPdfRequestView {
  readonly ref: string
}
export interface ZoteroJournalMetricsRequestView {
  readonly publicationName: string
  readonly priority: 'list' | 'detail'
}
export type ZoteroJournalMetricsFailure = 'disabled' | JournalMetricFailure
export type ZoteroJournalMetricsRefreshView =
  | { readonly status: 'disabled' | 'credential' | 'running' }
  | {
      readonly status: 'finished'
      readonly total: number
      readonly refreshed: number
      readonly failure?: JournalMetricFailure
    }
export type ZoteroJournalMetricsView =
  | {
      readonly status: 'ready'
      readonly fetchedAt: number
      readonly refreshFailure?: JournalMetricFailure
      readonly official: readonly { readonly field: string; readonly value: string }[]
      readonly custom: readonly {
        readonly id: string
        readonly label: string
        readonly value: string
      }[]
    }
  | { readonly status: ZoteroJournalMetricsFailure }

export function zoteroJournalMetricsInvocation(
  param: InvocationDescriptor['parameters'][number]['codec'],
  result: InvocationDescriptor['result'],
): InvocationDescriptor {
  return libraryInvocation('dsh-zotero#zotero/journalMetrics', 'journalMetrics', param, result)
}

export function zoteroRefreshJournalMetricsInvocation(
  param: InvocationDescriptor['parameters'][number]['codec'],
  result: InvocationDescriptor['result'],
): InvocationDescriptor {
  return libraryInvocation(
    'dsh-zotero#zotero/refreshJournalMetrics',
    'refreshJournalMetrics',
    param,
    result,
  )
}

export interface ZoteroReleaseUrlPdfRequestView {
  readonly lease: string
}
interface ZoteroPdfReleaseResultView {
  readonly released: true
}
export function zoteroReadUrlPdfInvocation(
  param: InvocationDescriptor['parameters'][number]['codec'],
  result: InvocationDescriptor['result'],
): InvocationDescriptor {
  return libraryInvocation('dsh-zotero#zotero/readUrlPdf', 'readUrlPdf', param, result)
}

export function zoteroReleaseUrlPdfInvocation(
  param: InvocationDescriptor['parameters'][number]['codec'],
  result: InvocationDescriptor['result'],
): InvocationDescriptor {
  return libraryInvocation('dsh-zotero#zotero/releaseUrlPdf', 'releaseUrlPdf', param, result)
}

export interface ZoteroSemanticModelVerifyRequestView {
  readonly model?: string
  readonly modelDir?: string
}

const ZOTERO_SEMANTIC_MODEL_VERIFY_METHOD = 'verifySemanticModel'
const ZOTERO_SEMANTIC_MODEL_VERIFY_INVOCATION_ID = 'dsh-zotero#zotero/verifySemanticModel'
export const ZOTERO_SEMANTIC_MODEL_VERIFY_REQUEST_TYPE_SYMBOL =
  'dsh-zotero#ZoteroSemanticModelVerifyRequestView'
export const ZOTERO_SEMANTIC_MODEL_VERIFY_RESULT_TYPE_SYMBOL =
  'dsh-zotero#ZoteroSemanticModelStatusResultView'

export function zoteroSemanticModelVerifyInvocation(
  param: InvocationDescriptor['parameters'][number]['codec'],
  result: InvocationDescriptor['result'],
): InvocationDescriptor {
  return {
    id: ZOTERO_SEMANTIC_MODEL_VERIFY_INVOCATION_ID,
    service: ZOTERO_ENRICHMENT_SERVICE_KEY,
    namespace: ZOTERO_SETTINGS_NAMESPACE,
    method: ZOTERO_SEMANTIC_MODEL_VERIFY_METHOD,
    invocation: { kind: ZOTERO_STATUS_INVOCATION_KIND },
    cancellation: { parameter: 'signal' },
    parameters: [{ name: 'request', wire: 'request', source: 'json', codec: param }],
    result,
  }
}

/** Typed wire methods; both client endpoint and namespace maps derive from this face. */
export interface ZoteroRemoteContract extends ZoteroDocumentMaintenanceRemote {
  libraryChanges: (
    request: Record<string, never>,
    signal?: AbortSignal,
  ) => RemoteStreamHandle<ZoteroLibraryChangeView, never>
  startDocumentParse: (
    request: ZoteroStartDocumentParseRequestView,
    signal?: AbortSignal,
  ) => Promise<RemoteResult<ZoteroStartDocumentParseResultView>>
  documentArtifact: (
    request: ZoteroDocumentArtifactRequestView,
    signal?: AbortSignal,
  ) => Promise<RemoteResult<ZoteroDocumentArtifactResultView>>
  documentParseReceipt: (
    request: ZoteroDocumentParseReceiptRequestView,
    signal?: AbortSignal,
  ) => Promise<RemoteResult<ZoteroDocumentParseReceiptResultView>>
  listParsedDocuments: (
    request: ZoteroListParsedDocumentsRequestView,
    signal?: AbortSignal,
  ) => Promise<RemoteResult<ZoteroListParsedDocumentsResultView>>
  discardParsedDocument: (
    request: ZoteroDiscardParsedDocumentRequestView,
    signal?: AbortSignal,
  ) => Promise<RemoteResult<ZoteroDiscardParsedDocumentResultView>>
  discardParsedDocuments: (
    request: ZoteroDiscardParsedDocumentsRequestView,
    signal?: AbortSignal,
  ) => RemoteStreamHandle<ZoteroDiscardParsedDocumentOutcomeView, never>
  semanticModelStatus: (
    request: ZoteroSemanticModelStatusRequestView,
    signal?: AbortSignal,
  ) => Promise<RemoteResult<ZoteroSemanticModelStatusResultView>>
  downloadSemanticModel: (
    request: ZoteroSemanticModelDownloadRequestView,
    signal?: AbortSignal,
  ) => Promise<RemoteResult<ZoteroSemanticModelDownloadResultView>>
  cancelSemanticModelDownload: (
    request: ZoteroSemanticModelCancelRequestView,
    signal?: AbortSignal,
  ) => Promise<RemoteResult<ZoteroSemanticModelCancelResultView>>
  deleteSemanticModel: (
    request: ZoteroSemanticModelDeleteRequestView,
    signal?: AbortSignal,
  ) => Promise<RemoteResult<ZoteroSemanticModelDeleteResultView>>
  verifySemanticModel: (
    request: ZoteroSemanticModelVerifyRequestView,
    signal?: AbortSignal,
  ) => Promise<RemoteResult<ZoteroSemanticModelStatusResultView>>
  sourcePage: (
    request: ZoteroSourcePageRequestView,
    signal?: AbortSignal,
  ) => Promise<RemoteResult<ZoteroSourcePageResultView>>
  researchOrigin: (
    request: ZoteroResearchOriginRequest,
    signal?: AbortSignal,
  ) => Promise<RemoteResult<ZoteroResearchOriginResult>>
  locatePassage: (
    request: ZoteroLocatePassageRequestView,
    signal?: AbortSignal,
  ) => Promise<RemoteResult<ZoteroLocatePassageResultView>>
  releaseUrlPdf: (
    request: ZoteroReleaseUrlPdfRequestView,
  ) => Promise<RemoteResult<ZoteroPdfReleaseResultView>>
  readUrlPdf: (
    request: ZoteroReadUrlPdfRequestView,
    signal?: AbortSignal,
  ) => Promise<RemoteResult<ZoteroUrlPdfView>>
  journalMetrics: (
    request: ZoteroJournalMetricsRequestView,
    signal?: AbortSignal,
  ) => Promise<RemoteResult<ZoteroJournalMetricsView>>
  refreshJournalMetrics: (
    request: Record<string, never>,
    signal?: AbortSignal,
  ) => Promise<RemoteResult<ZoteroJournalMetricsRefreshView>>
  status: (signal?: AbortSignal) => Promise<RemoteResult<ZoteroStatusView>>
  resolveAttachment: (
    ref: string,
    signal?: AbortSignal,
  ) => Promise<RemoteResult<ZoteroAttachmentLocationView>>
  diagnostics: () => Promise<RemoteResult<ZoteroDiagnosticsView>>
  reportClientError: (
    report: ZoteroClientErrorReport,
  ) => Promise<RemoteResult<ZoteroReportResultView>>
  openProtocol: (
    url: string,
    signal?: AbortSignal,
  ) => Promise<RemoteResult<ZoteroOpenProtocolResultView>>
  revokeWriteGrant: () => Promise<RemoteResult<ZoteroWriteGrantRevokeView>>
  collectionPath: (
    request: ZoteroCollectionPathRequestView,
    signal?: AbortSignal,
  ) => Promise<RemoteResult<ZoteroCollectionPathResultView>>
  browse: (
    request: ZoteroLibraryBrowseRequestView,
    signal?: AbortSignal,
  ) => Promise<RemoteResult<ZoteroLibraryBrowseResultView>>
  search: (
    request: ZoteroLibrarySearchRequestView,
    signal?: AbortSignal,
  ) => Promise<RemoteResult<ZoteroSearchResultView>>
  item: (
    request: ZoteroLibraryItemRequestView,
    signal?: AbortSignal,
  ) => Promise<RemoteResult<ZoteroItemDetailView>>
  childPage: (
    request: ZoteroLibraryChildPageRequestView,
    signal?: AbortSignal,
  ) => Promise<RemoteResult<ZoteroChildPageView>>
  readerDetails: (
    request: ZoteroReaderDetailsRequest,
    signal?: AbortSignal,
  ) => Promise<RemoteResult<ZoteroItemDetailView>>
  readerTitle: (
    request: ZoteroReaderTitleRequest,
    signal?: AbortSignal,
  ) => Promise<RemoteResult<string>>
  readerPdfDigest: (
    request: ZoteroReaderPdfDigestRequest,
    signal?: AbortSignal,
  ) => Promise<RemoteResult<string>>
  readerNote: (
    request: ZoteroReaderNoteRequest,
    signal?: AbortSignal,
  ) => Promise<RemoteResult<ZoteroReaderNoteView>>
  readerTranslate: (
    request: ZoteroReaderTranslateRequest,
    signal?: AbortSignal,
  ) => Promise<RemoteResult<string>>
  readerWriteNote: (
    request: ZoteroReaderWriteNoteRequest,
    signal?: AbortSignal,
  ) => Promise<RemoteResult<ZoteroLibraryWriteResultView>>
  readerAnnotations: (
    request: ZoteroReaderAnnotationsRequest,
    signal?: AbortSignal,
  ) => Promise<RemoteResult<ZoteroReaderAnnotationsView>>
  readerUpdateAnnotation: (
    request: ZoteroReaderUpdateAnnotationRequest,
    signal?: AbortSignal,
  ) => Promise<RemoteResult<ZoteroLibraryWriteResultView>>
  readerCreateAnnotations: (
    request: ZoteroReaderCreateAnnotationsRequest,
    signal?: AbortSignal,
  ) => Promise<RemoteResult<ZoteroReaderCreateAnnotationsView>>
  readerDeleteAnnotation: (
    request: ZoteroReaderDeleteAnnotationRequest,
    signal?: AbortSignal,
  ) => Promise<RemoteResult<ZoteroLibraryWriteResultView>>
  export: (
    request: ZoteroLibraryExportRequestView,
    signal?: AbortSignal,
  ) => Promise<RemoteResult<ZoteroLibraryExportResultView>>
  writeItem: (
    request: ZoteroLibraryWriteItemRequestView,
    signal?: AbortSignal,
  ) => Promise<RemoteResult<ZoteroLibraryWriteResultView>>
  writeItemTags: (
    request: ZoteroLibraryWriteItemTagsRequestView,
    signal?: AbortSignal,
  ) => Promise<RemoteResult<ZoteroLibraryWriteResultView>>
  writeItemCollections: (
    request: ZoteroLibraryWriteItemCollectionsRequestView,
    signal?: AbortSignal,
  ) => Promise<RemoteResult<ZoteroLibraryWriteResultView>>
  writeNote: (
    request: ZoteroLibraryWriteNoteRequestView,
    signal?: AbortSignal,
  ) => Promise<RemoteResult<ZoteroLibraryWriteResultView>>
  restoreItem: (
    request: ZoteroLibraryRestoreRequestView,
    signal?: AbortSignal,
  ) => Promise<RemoteResult<ZoteroLibraryWriteResultView>>
  createCollection: (
    request: ZoteroLibraryCreateCollectionRequestView,
    signal?: AbortSignal,
  ) => Promise<RemoteResult<ZoteroLibraryWriteResultView>>
  renameCollection: (
    request: ZoteroLibraryRenameCollectionRequestView,
    signal?: AbortSignal,
  ) => Promise<RemoteResult<ZoteroLibraryWriteResultView>>
  previewCollectionDelete: (
    request: ZoteroLibraryCollectionDeletePreviewRequestView,
    signal?: AbortSignal,
  ) => Promise<RemoteResult<ZoteroLibraryCollectionDeletePreviewView>>
  deleteCollection: (
    request: ZoteroLibraryDeleteCollectionRequestView,
    signal?: AbortSignal,
  ) => Promise<RemoteResult<ZoteroLibraryWriteResultView>>
  previewItemTrash: (
    request: ZoteroLibraryItemTrashPreviewRequestView,
    signal?: AbortSignal,
  ) => Promise<RemoteResult<ZoteroLibraryItemTrashPreviewView>>
  trashItem: (
    request: ZoteroLibraryTrashItemRequestView,
    signal?: AbortSignal,
  ) => Promise<RemoteResult<ZoteroLibraryWriteResultView>>
  createItem: (
    request: ZoteroLibraryCreateItemRequestView,
    signal?: AbortSignal,
  ) => Promise<RemoteResult<ZoteroLibraryWriteResultView>>
  manageSavedSearch: (
    request: ZoteroLibraryManageSavedSearchRequestView,
    signal?: AbortSignal,
  ) => Promise<RemoteResult<ZoteroLibraryWriteResultView>>
}

export type ZoteroRemoteEndpointMap = {
  [Method in keyof ZoteroRemoteContract as `zotero/${Method}`]: ZoteroRemoteContract[Method]
}
