import { JOURNAL_METRIC_FAILURES, JOURNAL_NAME_MAX_LENGTH } from './journal-metrics.js'
import type * as Contract from './contract.js'
import { isLiteralSearchTag } from './search-tags.js'
import type { ZoteroRemoteContract } from './contract.js'
import {
  ZOTERO_URL_PDF_TYPE_SYMBOL,
  ZOTERO_START_DOCUMENT_PARSE_REQUEST_TYPE_SYMBOL,
  ZOTERO_START_DOCUMENT_PARSE_RESULT_TYPE_SYMBOL,
  ZOTERO_DOCUMENT_ARTIFACT_REQUEST_TYPE_SYMBOL,
  ZOTERO_DOCUMENT_ARTIFACT_RESULT_TYPE_SYMBOL,
  ZOTERO_DOCUMENT_PARSE_RECEIPT_REQUEST_TYPE_SYMBOL,
  ZOTERO_DOCUMENT_PARSE_RECEIPT_RESULT_TYPE_SYMBOL,
  ZOTERO_PARSE_PHASES,
  ZOTERO_LIST_PARSED_DOCUMENTS_REQUEST_TYPE_SYMBOL,
  ZOTERO_LIST_PARSED_DOCUMENTS_RESULT_TYPE_SYMBOL,
  ZOTERO_DISCARD_PARSED_DOCUMENT_REQUEST_TYPE_SYMBOL,
  ZOTERO_DISCARD_PARSED_DOCUMENT_RESULT_TYPE_SYMBOL,
  ZOTERO_RELEASE_URL_PDF_REQUEST_TYPE_SYMBOL,
  ZOTERO_PDF_RELEASE_RESULT_TYPE_SYMBOL,
  ZOTERO_READ_URL_PDF_REQUEST_TYPE_SYMBOL,
  ZOTERO_LIBRARY_CREATE_COLLECTION_REQUEST_TYPE_SYMBOL,
  ZOTERO_LIBRARY_MANAGE_SAVED_SEARCH_REQUEST_TYPE_SYMBOL,
  ZOTERO_LIBRARY_RENAME_COLLECTION_REQUEST_TYPE_SYMBOL,
  ZOTERO_LIBRARY_COLLECTION_DELETE_PREVIEW_REQUEST_TYPE_SYMBOL,
  ZOTERO_LIBRARY_COLLECTION_DELETE_PREVIEW_TYPE_SYMBOL,
  ZOTERO_LIBRARY_DELETE_COLLECTION_REQUEST_TYPE_SYMBOL,
  ZOTERO_LIBRARY_ITEM_TRASH_PREVIEW_REQUEST_TYPE_SYMBOL,
  ZOTERO_LIBRARY_ITEM_TRASH_PREVIEW_TYPE_SYMBOL,
  ZOTERO_LIBRARY_TRASH_ITEM_REQUEST_TYPE_SYMBOL,
  ZOTERO_LIBRARY_CREATE_ITEM_REQUEST_TYPE_SYMBOL,
} from './contract.js'
import { ARTIFACT_IMAGE_NAME_PATTERN } from './artifact-images.js'
import { ARCHIVE_MAX_IMAGES } from './artifact-images.js'
import {
  zoteroReadUrlPdfInvocation,
  zoteroReaderInvocation,
  zoteroJournalMetricsInvocation,
  zoteroRefreshJournalMetricsInvocation,
  zoteroReleaseUrlPdfInvocation,
  zoteroLibraryRestoreInvocation,
  zoteroLibraryCreateCollectionInvocation,
  zoteroLibraryRenameCollectionInvocation,
  zoteroLibraryCollectionDeletePreviewInvocation,
  zoteroLibraryDeleteCollectionInvocation,
  zoteroLibraryItemTrashPreviewInvocation,
  zoteroLibraryTrashItemInvocation,
  zoteroLibraryCreateItemInvocation,
  zoteroLibraryManageSavedSearchInvocation,
  type ZoteroUrlPdfView,
} from './contract.js'
import { REF_PATTERN, SERVER_ID_SOURCE, refFieldsOf } from './ref-grammar.js'
import { sourceWorkspaceSchema } from './sources/workspace-schema.js'
import { ENRICHMENT_OUTPUT_DIR_PATTERN } from './enrichment-preferences.js'
import { SEMANTIC_DOWNLOAD_SOURCES, SEMANTIC_MODEL_KEYS } from './enrichment-model-catalog.js'
import type {
  ZoteroSourcePageRequestView,
  ZoteroSourcePageResultView,
  ZoteroLocatePassageRequestView,
  ZoteroLocatePassageResultView,
  ZoteroStartDocumentParseRequestView,
  ZoteroStartDocumentParseResultView,
  ZoteroDocumentArtifactRequestView,
  ZoteroDocumentArtifactResultView,
  ZoteroDocumentParseReceiptRequestView,
  ZoteroDocumentParseReceiptResultView,
  ZoteroListParsedDocumentsRequestView,
  ZoteroListParsedDocumentsResultView,
  ZoteroDiscardParsedDocumentRequestView,
  ZoteroDiscardParsedDocumentResultView,
  ZoteroDiscardParsedDocumentsRequestView,
  ZoteroDiscardParsedDocumentOutcomeView,
  ZoteroParseReceiptView,
} from './contract.js'
import {
  artifactIdOf,
  zoteroDocumentParseInvocation,
  ZOTERO_ARTIFACT_ID_PATTERN,
  ZOTERO_ARTIFACT_IMAGE_BYTES,
  ZOTERO_ARTIFACT_LOCATION_LABEL_CHARS,
  ZOTERO_ARTIFACT_REGION_TEXT_CHARS,
  ZOTERO_ARTIFACT_LOCATION_LIMIT,
  ZOTERO_ARTIFACT_PAGE_CHARS,
  ZOTERO_START_DOCUMENT_PARSE_METHOD,
  ZOTERO_DOCUMENT_ARTIFACT_METHOD,
  ZOTERO_DOCUMENT_PARSE_RECEIPT_METHOD,
  ZOTERO_LIST_PARSED_DOCUMENTS_METHOD,
  ZOTERO_DISCARD_PARSED_DOCUMENT_METHOD,
} from './contract.js'
import {
  ZOTERO_SOURCE_PAGE_REQUEST_TYPE_SYMBOL,
  ZOTERO_SOURCE_PAGE_RESULT_TYPE_SYMBOL,
  ZOTERO_LOCATE_PASSAGE_REQUEST_TYPE_SYMBOL,
  ZOTERO_LOCATE_PASSAGE_RESULT_TYPE_SYMBOL,
  zoteroSourcePageInvocation,
  zoteroResearchOriginInvocation,
  zoteroLocatePassageInvocation,
  type ZoteroSemanticModelStatusRequestView,
  type ZoteroSemanticModelStatusResultView,
  type ZoteroSemanticModelDownloadRequestView,
  type ZoteroSemanticModelDownloadResultView,
  type ZoteroSemanticModelCancelRequestView,
  type ZoteroSemanticModelCancelResultView,
  type ZoteroSemanticModelDeleteRequestView,
  type ZoteroSemanticModelDeleteResultView,
  ZOTERO_SEMANTIC_MODEL_STATUS_REQUEST_TYPE_SYMBOL,
  ZOTERO_SEMANTIC_MODEL_STATUS_RESULT_TYPE_SYMBOL,
  ZOTERO_SEMANTIC_MODEL_DOWNLOAD_REQUEST_TYPE_SYMBOL,
  ZOTERO_SEMANTIC_MODEL_DOWNLOAD_RESULT_TYPE_SYMBOL,
  ZOTERO_SEMANTIC_MODEL_CANCEL_REQUEST_TYPE_SYMBOL,
  ZOTERO_SEMANTIC_MODEL_CANCEL_RESULT_TYPE_SYMBOL,
  ZOTERO_SEMANTIC_MODEL_DELETE_REQUEST_TYPE_SYMBOL,
  ZOTERO_SEMANTIC_MODEL_DELETE_RESULT_TYPE_SYMBOL,
  ZOTERO_SEMANTIC_MODEL_VERIFY_REQUEST_TYPE_SYMBOL,
  ZOTERO_SEMANTIC_MODEL_VERIFY_RESULT_TYPE_SYMBOL,
  zoteroSemanticModelStatusInvocation,
  zoteroSemanticModelDownloadInvocation,
  zoteroSemanticModelCancelInvocation,
  zoteroSemanticModelDeleteInvocation,
  zoteroSemanticModelVerifyInvocation,
  type ZoteroSemanticModelVerifyRequestView,
} from './contract.js'
/**
 * The wire boundary's single source: every zod schema the `zotero` namespace
 * validates with, and the one shared invocation list both halves register.
 * `ZOTERO_COMMON_INVOCATIONS` names lazy schemas through
 * `strictCodec()`; the host manifest and browser face consume that list directly. Neither half
 * imports the other's module or builds its own descriptor list, so the two
 * sides cannot disagree about a boundary.
 *
 * Client-safe: its imports are `zod`, the contract's own types, type-only
 * domain unions from `types.ts` (erased at build), and the runtime constants
 * module (values and type-only imports only), all of which
 * `scripts/client-graph-authority.mjs` allowlists. The sort enum derives from
 * `src/constants.ts`, the export enums derive from the sibling arrays there,
 * and the updatable-field set is pinned to it by
 * `tests/unit/wire-schemas.spec.ts`. The parity specs read both arms and keep
 * a hand-written refusal table per schema.
 */

import { z } from 'zod'
import type { InvocationDescriptor, TypertCodec } from '@deepseek-ai/dsh-typert-protocol'
import type { ZoteroLibraryExportRequestView, ZoteroLibraryExportResultView } from './contract.js'
import {
  ZOTERO_CLIENT_ERROR_REPORT_TYPE_SYMBOL,
  ZOTERO_COLLECTION_PATH_REQUEST_TYPE_SYMBOL,
  ZOTERO_COLLECTION_PATH_RESULT_TYPE_SYMBOL,
  ZOTERO_DIAGNOSTICS_TYPE_SYMBOL,
  ZOTERO_LIBRARY_BROWSE_REQUEST_TYPE_SYMBOL,
  ZOTERO_LIBRARY_BROWSE_RESULT_TYPE_SYMBOL,
  ZOTERO_LIBRARY_CHILD_PAGE_REQUEST_TYPE_SYMBOL,
  ZOTERO_LIBRARY_CHILD_PAGE_RESULT_TYPE_SYMBOL,
  ZOTERO_LIBRARY_EXPORT_REQUEST_TYPE_SYMBOL,
  ZOTERO_LIBRARY_EXPORT_RESULT_TYPE_SYMBOL,
  ZOTERO_LIBRARY_ITEM_REQUEST_TYPE_SYMBOL,
  ZOTERO_LIBRARY_ITEM_RESULT_TYPE_SYMBOL,
  ZOTERO_LIBRARY_SEARCH_REQUEST_TYPE_SYMBOL,
  ZOTERO_LIBRARY_SEARCH_RESULT_TYPE_SYMBOL,
  ZOTERO_LIBRARY_WRITE_RESULT_TYPE_SYMBOL,
  ZOTERO_LIBRARY_WRITE_ITEM_REQUEST_TYPE_SYMBOL,
  ZOTERO_LIBRARY_WRITE_ITEM_TAGS_REQUEST_TYPE_SYMBOL,
  ZOTERO_LIBRARY_WRITE_ITEM_COLLECTIONS_REQUEST_TYPE_SYMBOL,
  ZOTERO_LIBRARY_WRITE_NOTE_REQUEST_TYPE_SYMBOL,
  ZOTERO_LIBRARY_RESTORE_REQUEST_TYPE_SYMBOL,
  ZOTERO_OPEN_PROTOCOL_PARAM_TYPE_SYMBOL,
  ZOTERO_OPEN_PROTOCOL_RESULT_TYPE_SYMBOL,
  ZOTERO_REF_PARAM_TYPE_SYMBOL,
  ZOTERO_REPORT_RESULT_TYPE_SYMBOL,
  ZOTERO_RESOLVE_ATTACHMENT_TYPE_SYMBOL,
  ZOTERO_SOURCE_PROJECTION_FAILED,
  ZOTERO_STATUS_TYPE_SYMBOL,
  ZOTERO_WRITE_GRANT_REVOKE_TYPE_SYMBOL,
  zoteroCollectionPathInvocation,
  zoteroDiagnosticsInvocation,
  zoteroLibraryBrowseInvocation,
  zoteroLibraryChildPageInvocation,
  zoteroLibraryExportInvocation,
  zoteroLibraryItemInvocation,
  zoteroLibraryChangesInvocation,
  zoteroLibrarySearchInvocation,
  zoteroLibraryWriteItemInvocation,
  zoteroLibraryWriteItemTagsInvocation,
  zoteroLibraryWriteItemCollectionsInvocation,
  zoteroLibraryWriteNoteInvocation,
  zoteroOpenProtocolInvocation,
  zoteroReportClientErrorInvocation,
  zoteroResolveAttachmentInvocation,
  zoteroRevokeWriteGrantInvocation,
  zoteroStatusInvocation,
} from './contract.js'
import {
  ZOTERO_CHILD_PAGE_MAX_ROWS,
  ZOTERO_READER_NOTE_HTML_CHARS,
  ZOTERO_READER_NOTE_EDIT_RUNS,
  ZOTERO_READER_NOTE_FORMATS,
  ZOTERO_READER_NOTE_TEXT_CHARS,
  ZOTERO_READER_TRANSLATION_LANGUAGES,
  ZOTERO_READER_TRANSLATION_CONTEXT_CHARS,
  ZOTERO_READER_TRANSLATION_RESULT_CHARS,
  ZOTERO_READER_TRANSLATION_SOURCE_CHARS,
  ZOTERO_WRITE_OBJECT_BATCH,
  ZOTERO_SOURCE_WORKSPACE_MAX_SOURCES,
  ZOTERO_SOURCE_WORKSPACE_MAX_ITEM_ROWS,
  ZOTERO_EXPORT_FORMATS,
  ZOTERO_SORT_FIELDS,
  ZOTERO_UPDATABLE_ITEM_FIELDS,
  ZOTERO_ITEMIZED_EXPORT_FORMATS,
  ZOTERO_YEAR_MAX,
  ZOTERO_YEAR_MIN,
  ZOTERO_CREATABLE_ITEM_TYPES,
} from './constants.js'

/** Return the host Typert remote service method name for a wire method. */
export const remoteImplementationOf = (method: string): string => `wire_${method}`

/** Memoize each boundary only when it is first parsed or reflected. */
function lazySchema<S extends z.ZodType>(factory: () => S): z.ZodLazy<S> {
  let schema: S | undefined
  return z.lazy(() => (schema ??= factory()))
}

export const zoteroLibrarySortSchema = lazySchema(() =>
  z.enum(ZOTERO_SORT_FIELDS),
) satisfies z.ZodType<Contract.ZoteroLibrarySortField>

/**
 * Wrap a wire schema in the strict codec arm Typert expects. The codec
 * validates at both result boundaries: the Host encodes and the Client decodes.
 * Input validation continues to use create() through the Gateway.
 * @param typeSymbol - the boundary type identity the manifest declares.
 * @param schema - the shared wire schema both halves validate through.
 * @returns the strict codec arm.
 */
function strictCodec(
  typeSymbol: string,
  schema: z.ZodType,
): Extract<TypertCodec, { mode: 'strict' }> & { create: () => z.ZodType } {
  return {
    mode: 'strict',
    typeSymbol,
    create: () => schema,
    encode: (value) => schema.parse(value),
    decode: (value) => schema.parse(value),
  }
}

/** Wire schema: one status view (strict; absent optional facts stay absent). */
export const zoteroStatusSchema = lazySchema(() =>
  z
    .object({
      providerId: z.string(),
      sourceProjection: z.discriminatedUnion('state', [
        z.object({ state: z.literal('not-composed') }).strict(),
        z.object({ state: z.literal('pending') }).strict(),
        z.object({ state: z.literal('ready') }).strict(),
        z
          .object({
            state: z.literal('failed'),
            code: z.literal(ZOTERO_SOURCE_PROJECTION_FAILED),
          })
          .strict(),
      ]),
      // Optional on the wire because a service that is not composed dialled
      // nothing; required of every answer that reached a provider, which is what
      // `ZoteroStatus` (the provider's own record) carries.
      endpoint: z.string().optional(),
      connected: z.boolean(),
      apiVersion: z.string().optional(),
      serverId: z.string().optional(),
      schemaVersion: z.string().optional(),
      zoteroVersion: z.string().optional(),
      write: z.object({ enabled: z.boolean(), authorized: z.boolean() }).strict().optional(),
      userWriteEnabled: z.boolean().optional(),
      transport: z
        .object({ state: z.literal('failed'), code: z.literal('ZOTERO_TRANSPORT_FAILED') })
        .strict()
        .optional(),
      writeSurface: z
        .object({
          state: z.literal('degraded'),
          code: z.literal('ZOTERO_WRITE_SURFACE_FAILED'),
        })
        .strict()
        .optional(),
      // Optional on the wire because a connected probe has nothing to diagnose;
      // the host-internal `ZoteroStatus` keeps the total field with the
      // `ZOTERO_DIAGNOSIS_OK` sentinel, which the wire producer strips.
      diagnosis: z.string().optional(),
    })
    .strict()
    .readonly(),
) satisfies z.ZodType<Contract.ZoteroStatusView>

/** Wire schema: resolveAttachment parameter (a non-empty string ref). */
const zoteroRefSchema = lazySchema(() => z.string().min(1))

const zoteroAttachmentLocationSchema = lazySchema(() =>
  z
    .object({
      ref: z.string(),
      parentRef: z.string().optional(),
      kind: z.enum(['file', 'url']),
      title: z.string(),
      contentType: z.string(),
      path: z.string().optional(),
      url: z.string().optional(),
    })
    .strict()
    .readonly(),
) satisfies z.ZodType<Contract.ZoteroAttachmentLocationView>

/** Wire schema: the write-grant revocation result (strict). */
const zoteroWriteGrantRevokeSchema = lazySchema(() =>
  z.object({ removed: z.boolean() }).strict(),
) satisfies z.ZodType<Contract.ZoteroWriteGrantRevokeView>

/** Wire schema: one diagnostics snapshot (strict; the ring pre-strips absent optionals). */
const zoteroDiagnosticsSchema = lazySchema(() =>
  z
    .object({
      entries: z
        .array(
          z
            .object({
              seq: z.number(),
              ts: z.number(),
              level: z.enum(['debug', 'info', 'warn', 'error']),
              event: z.string(),
              message: z.string(),
              count: z.number(),
              detail: z
                .record(z.string(), z.union([z.string(), z.number(), z.boolean()]))
                .optional(),
            })
            .strict()
            .readonly(),
        )
        .readonly(),
      total: z.number(),
      truncated: z.boolean(),
      debug: z.boolean(),
    })
    .strict()
    .readonly(),
) satisfies z.ZodType<Contract.ZoteroDiagnosticsView>

/** Wire schema: reportClientError parameter (surface + message required, stacks optional). */
const zoteroClientErrorReportSchema = lazySchema(() =>
  z
    .object({
      surface: z.string().min(1),
      message: z.string().min(1),
      stack: z.string().optional(),
      componentStack: z.string().optional(),
    })
    .strict()
    .readonly(),
) satisfies z.ZodType<Contract.ZoteroClientErrorReport>

/** Wire schema: reportClientError result (the ring sequence the report was assigned). */
const zoteroReportResultSchema = lazySchema(() =>
  z.object({ seq: z.number() }).strict().readonly(),
) satisfies z.ZodType<Contract.ZoteroReportResultView>

/** Wire schema: openProtocol parameter (a string starting with zotero://). */
export const zoteroProtocolUrlSchema = lazySchema(() =>
  z.string().max(2048).startsWith('zotero://'),
)

const zoteroOpenProtocolResultSchema = lazySchema(() =>
  z
    .object({
      success: z.literal(true),
    })
    .strict()
    .readonly(),
) satisfies z.ZodType<Contract.ZoteroOpenProtocolResultView>

const zoteroSourcePageTargetSchema = lazySchema(() =>
  z.discriminatedUnion('kind', [
    z
      .object({
        kind: z.literal('sources'),
        filter: z.enum(['all', 'pdf', 'retrieved', 'evidence', 'exported', 'issues']),
      })
      .strict(),
    z
      .object({
        kind: z.literal('source'),
        key: z.string().min(1),
        rows: z.enum(['searches', 'evidence', 'exports', 'fulltext']),
      })
      .strict(),
    z.object({ kind: z.literal('session'), rows: z.literal('exports') }).strict(),
    z.strictObject({ kind: z.literal('research-list') }),
    z.strictObject({ kind: z.literal('research-history'), id: z.string().min(1).max(256) }),
    z
      .object({
        kind: z.literal('research'),
        id: z.string().min(1).max(256),
        revision: z.hash('sha256'),
        rowIds: z.array(z.string().min(1).max(256)).min(1).max(500).optional(),
      })
      .strict(),
  ]),
) satisfies z.ZodType<Contract.ZoteroSourcePageTarget>

export const zoteroSourcePageRequestSchema = lazySchema(() =>
  z
    .object({
      sessionId: z.string().min(1),
      target: zoteroSourcePageTargetSchema,
      researchScope: z.enum(['session', 'workspace', 'profile']).optional(),
      currentServerId: z.string().min(1).max(128).optional(),
      limit: z.number().int().positive().max(ZOTERO_SOURCE_WORKSPACE_MAX_SOURCES).optional(),
      offset: z.number().int().nonnegative().optional(),
      revision: z.number().int().min(-1).optional(),
    })
    .strict()
    .refine(
      (request) =>
        request.offset === undefined || request.offset === 0 || request.revision !== undefined,
      {
        message: 'A continuation requires its revision.',
      },
    ),
) satisfies z.ZodType<ZoteroSourcePageRequestView>

export const zoteroSourcePageResultSchema = lazySchema(() =>
  z
    .object({
      sessionId: z.string().min(1),
      target: zoteroSourcePageTargetSchema,
      revision: z.number().int().min(-1),
      offset: z.number().int().nonnegative(),
      limit: z.number().int().positive().max(ZOTERO_SOURCE_WORKSPACE_MAX_SOURCES),
      total: z.number().int().nonnegative(),
      workspace: sourceWorkspaceSchema,
    })
    .strict()
    .refine(
      (result) =>
        result.workspace.sources.length <= ZOTERO_SOURCE_WORKSPACE_MAX_SOURCES &&
        result.workspace.exports.length <= ZOTERO_SOURCE_WORKSPACE_MAX_ITEM_ROWS &&
        result.workspace.sources.every(
          (item) =>
            item.searches.length <= ZOTERO_SOURCE_WORKSPACE_MAX_ITEM_ROWS &&
            item.evidence.length <= ZOTERO_SOURCE_WORKSPACE_MAX_ITEM_ROWS &&
            item.exports.length <= ZOTERO_SOURCE_WORKSPACE_MAX_ITEM_ROWS &&
            item.fulltextReads.length <= ZOTERO_SOURCE_WORKSPACE_MAX_ITEM_ROWS,
        ),
      { message: 'Source pages must remain bounded.' },
    ),
) satisfies z.ZodType<ZoteroSourcePageResultView>

export const zoteroLocatePassageRequestSchema = lazySchema(() =>
  z
    .object({
      sessionId: z.string().min(1).max(256),
      scope: z.enum(['session', 'library']),
      text: z.string().min(12).max(2_000),
      limit: z.number().int().min(1).max(5).optional(),
    })
    .strict(),
) satisfies z.ZodType<ZoteroLocatePassageRequestView>

const zoteroLocatePassageCandidateSchema = lazySchema(() => {
  const reference = z.string().min(1).max(2_048)
  const identity = z.string().regex(/^[a-f0-9]{64}$/u)
  const start = z.number().int().nonnegative()
  const end = z.number().int().positive()
  const optionalRange = { start: start.optional(), end: end.optional() }
  const common = {
    ref: reference,
    sourceRef: reference,
    title: z.string().max(500).optional(),
    text: z.string().min(1).max(2_000),
    previewTruncated: z.boolean(),
    matchKind: z.enum(['lexical', 'semantic', 'hybrid']).optional(),
  }
  return z.discriminatedUnion('source', [
    z
      .strictObject({
        ...common,
        source: z.literal('annotation'),
        attachmentRef: reference.optional(),
        matchedField: z.enum(['text', 'comment']),
        pageLabel: z.string().min(1).max(256).optional(),
        position: z
          .strictObject({
            pageIndex: z.number().int().nonnegative().max(1_000_000),
            rects: z.array(pdfRectSchema).max(1024),
          })
          .optional(),
      })
      .refine(
        ({ position, attachmentRef }) => position === undefined || attachmentRef !== undefined,
      ),
    z
      .strictObject({
        ...common,
        ...optionalRange,
        source: z.literal('note'),
        noteVersion: z.number().int().nonnegative().optional(),
      })
      .refine(({ start, end }) =>
        start === undefined ? end === undefined : end !== undefined && start < end,
      ),
    z
      .strictObject({
        ...common,
        ...optionalRange,
        source: z.literal('fulltext'),
        attachmentRef: reference.optional(),
      })
      .refine(({ start, end }) =>
        start === undefined ? end === undefined : end !== undefined && start < end,
      ),
    z.strictObject({ ...common, source: z.literal('abstract') }),
    z
      .strictObject({
        ...common,
        source: z.literal('parsed'),
        attachmentRef: reference.optional(),
        artifactId: identity,
        fingerprint: identity,
        start,
        end,
      })
      .refine(({ start, end }) => start < end),
  ])
})

export const zoteroLocatePassageResultSchema = lazySchema(() =>
  z
    .object({
      candidates: z.array(zoteroLocatePassageCandidateSchema).max(5),
    })
    .strict(),
) satisfies z.ZodType<ZoteroLocatePassageResultView>

// ── Library panel endpoints ────────────────────────────────────────────────

/** Wire schema: the canonical personal library (user/0) on its own. */
const zoteroPersonalLibrarySchema = lazySchema(() =>
  z
    .object({ type: z.literal('user'), id: z.literal(0) })
    .strict()
    .readonly(),
) satisfies z.ZodType<Contract.PersonalLibrary>

/** Wire schema: one supported local library (canonical personal or a group). */
export const zoteroLibrarySchema = lazySchema(() =>
  z.union([
    zoteroPersonalLibrarySchema,
    z
      .object({ type: z.literal('group'), id: z.number().int().positive() })
      .strict()
      .readonly(),
  ]),
) satisfies z.ZodType<Contract.SupportedLocalLibrary>

/** Wire schema: the resolved scope a search result echoes back. */
const zoteroResolvedScopeSchema = lazySchema(() =>
  z.discriminatedUnion('kind', [
    z
      .object({ kind: z.literal('library'), library: zoteroLibrarySchema })
      .strict()
      .readonly(),
    z
      .object({ kind: z.literal('publications'), library: zoteroPersonalLibrarySchema })
      .strict()
      .readonly(),
    z
      .object({ kind: z.literal('collection'), ref: z.string(), name: z.string() })
      .strict()
      .readonly(),
    z
      .object({ kind: z.literal('savedSearch'), ref: z.string(), name: z.string() })
      .strict()
      .readonly(),
    z
      .object({ kind: z.literal('trash'), library: zoteroLibrarySchema })
      .strict()
      .readonly(),
  ]),
) satisfies z.ZodType<Contract.ZoteroResolvedScope>

/** Wire schema: browse request (one bounded navigation listing). */
const zoteroLibraryBrowseRequestSchema = lazySchema(() =>
  z
    .object({
      kind: z.enum(['libraries', 'collections', 'savedSearches', 'tags', 'itemTypes']),
      library: zoteroLibrarySchema.optional(),
      parentRef: z.string().min(1).optional(),
      q: z.string().min(1).optional(),
      match: z.enum(['contains', 'startsWith']).optional(),
      offset: z.number().int().nonnegative(),
      limit: z.number().int().positive(),
    })
    .strict()
    .readonly(),
) satisfies z.ZodType<Contract.ZoteroLibraryBrowseRequestView>

/** Wire schema: browse result rows, discriminated by `kind` unlike the domain union. */
const zoteroSavedSearchConditionSchema = lazySchema(() =>
  z
    .object({
      condition: z.string(),
      operator: z.string(),
      value: z.string(),
    })
    .strict()
    .readonly(),
) satisfies z.ZodType<Contract.ZoteroSavedSearchConditionView>

/** Wire schema: one collection row, shared by browse listings and path breadcrumbs. */
const zoteroCollectionRowSchema = lazySchema(() =>
  z
    .object({
      kind: z.literal('collection'),
      ref: z.string(),
      name: z.string(),
      parentRef: z.string().optional(),
      path: z.array(z.string()).readonly(),
      depth: z.number().int().nonnegative(),
      childCount: z.number().int().nonnegative().optional(),
      itemCount: z.number().int().nonnegative().optional(),
    })
    .strict()
    .readonly(),
) satisfies z.ZodType<Contract.ZoteroCollectionRowView>

const zoteroLibraryBrowseItemSchema = lazySchema(() =>
  z.discriminatedUnion('kind', [
    z
      .object({ kind: z.literal('tag'), tag: z.string() })
      .strict()
      .readonly(),
    z
      .object({
        kind: z.literal('itemType'),
        itemType: z.string(),
        localized: z.string().optional(),
      })
      .strict()
      .readonly(),
    z
      .object({ kind: z.literal('library'), library: zoteroLibrarySchema, name: z.string() })
      .strict()
      .readonly(),
    zoteroCollectionRowSchema,
    z
      .object({
        kind: z.literal('savedSearch'),
        ref: z.string(),
        name: z.string(),
        conditions: z.array(zoteroSavedSearchConditionSchema).readonly(),
      })
      .strict()
      .readonly(),
  ]),
) satisfies z.ZodType<Contract.ZoteroLibraryBrowseItemView>

/** Wire schema: browse result (the requested page of one navigation listing). */
const zoteroLibraryBrowseResultSchema = lazySchema(() =>
  z
    .object({
      libraryVersion: z.number().int().nonnegative().optional(),
      kind: z.enum(['libraries', 'collections', 'savedSearches', 'tags', 'itemTypes']),
      items: z.array(zoteroLibraryBrowseItemSchema).readonly(),
      total: z.number().int().nonnegative(),
      offset: z.number().int().nonnegative(),
      returned: z.number().int().nonnegative(),
      limit: z.number().int().positive(),
      nextOffset: z.number().int().nonnegative().optional(),
    })
    .strict()
    .refine(
      (value) =>
        !['collections', 'savedSearches'].includes(value.kind) ||
        value.libraryVersion !== undefined,
      { message: 'Navigation results require a library version.' },
    )
    .readonly(),
) satisfies z.ZodType<Contract.ZoteroLibraryBrowseResultView>

/** Wire schema: search request scope (the panel's scope set, including trash). */
const zoteroLibrarySearchScopeSchema = lazySchema(() =>
  z.discriminatedUnion('kind', [
    z
      .object({ kind: z.literal('library') })
      .strict()
      .readonly(),
    z
      .object({ kind: z.literal('publications') })
      .strict()
      .readonly(),
    z
      .object({ kind: z.literal('collection'), refOrName: z.string().min(1) })
      .strict()
      .readonly(),
    z
      .object({ kind: z.literal('savedSearch'), refOrName: z.string().min(1) })
      .strict()
      .readonly(),
    z
      .object({ kind: z.literal('trash') })
      .strict()
      .readonly(),
  ]),
) satisfies z.ZodType<Contract.ZoteroLibrarySearchScopeView>

/**
 * The library panel's item-list filters: one schema for the wire request and
 * the panel's stored state, so the two cannot drift (a tag spelling the wire
 * refuses must not survive in localStorage either).
 */
export const zoteroLibraryFiltersSchema = lazySchema(() =>
  z
    .object({
      itemTypes: z.array(z.string().min(1)).readonly().optional(),
      tags: z
        .array(z.string().refine(isLiteralSearchTag, 'Expected a non-blank literal tag without ||'))
        .readonly()
        .optional(),
      tagMatch: z.enum(['all', 'any']).optional(),
      yearFrom: z.number().int().min(ZOTERO_YEAR_MIN).max(ZOTERO_YEAR_MAX).optional(),
      yearTo: z.number().int().min(ZOTERO_YEAR_MIN).max(ZOTERO_YEAR_MAX).optional(),
      hasAttachment: z.boolean().optional(),
    })
    .strict(),
)

export const researchOriginRequestSchema = lazySchema(() =>
  z
    .strictObject({
      sessionId: z.string().min(1).max(256),
      scope: z.enum(['session', 'workspace', 'profile']),
      artifactId: z.string().min(1).max(256),
      revision: z.hash('sha256'),
      rowId: z.string().min(1).max(256).optional(),
      sourceId: z.string().min(1).max(512).optional(),
      kind: z.enum(['session', 'settlement', 'producer']),
      offset: z.number().int().nonnegative().optional(),
    })
    .refine(
      ({ rowId, sourceId, kind }) =>
        (rowId === undefined) === (sourceId === undefined) &&
        (kind !== 'producer' || sourceId !== undefined),
    ),
)

const researchOriginResultSchema = lazySchema(() =>
  z.discriminatedUnion('kind', [
    z.strictObject({ kind: z.literal('session'), sessionId: z.string() }),
    z.strictObject({ kind: z.enum(['unrecorded', 'missing', 'ambiguous', 'denied', 'budget']) }),
    z.strictObject({
      kind: z.literal('call'),
      sessionId: z.string(),
      callId: z.string(),
      tool: z.string(),
      seq: z.number().int().nonnegative(),
      time: z.number().nonnegative(),
      text: z.string().max(8000),
      nextOffset: z.number().int().nonnegative().optional(),
    }),
  ]),
)

/** Wire schema: search request (one item-list page over one scope). */
export const zoteroLibrarySearchRequestSchema = lazySchema(() =>
  z
    .object({
      scope: zoteroLibrarySearchScopeSchema,
      library: zoteroLibrarySchema.optional(),
      q: z.string().optional(),
      sort: zoteroLibrarySortSchema,
      direction: z.enum(['asc', 'desc']),
      offset: z.number().int().nonnegative(),
      limit: z.number().int().positive(),
      itemLevel: z.enum(['top', 'all']).optional(),
      ...zoteroLibraryFiltersSchema.unwrap().shape,
      cacheGeneration: z.number().int().nonnegative().optional(),
    })
    .strict()
    .readonly(),
) satisfies z.ZodType<Contract.ZoteroLibrarySearchRequestView>

/** Wire schema: one item row of a listing (the domain's compact hit, mirrored). */
const zoteroSearchItemSchema = lazySchema(() =>
  z
    .object({
      ref: z.string(),
      title: z.string(),
      creatorSummary: z.string(),
      authors: z.array(z.string()).readonly().optional(),
      venue: z.string().optional(),
      publicationTitle: z.string().max(JOURNAL_NAME_MAX_LENGTH).optional(),
      year: z.number().optional(),
      itemType: z.string(),
      parentRef: z.string().optional(),
      bestAttachmentRef: z.string().optional(),
      bestAttachmentType: z.string().optional(),
      attachmentSize: z.number().optional(),
      extra: z.string().optional(),
      doi: z.string().optional(),
    })
    .strict()
    .readonly(),
) satisfies z.ZodType<Contract.ZoteroSearchItemView>

/** Wire schema: search result (paged primary hits only; no note supplement crosses). */
const zoteroSearchResultSchema = lazySchema(() =>
  z
    .object({
      scope: zoteroResolvedScopeSchema,
      items: z.array(zoteroSearchItemSchema).readonly(),
      total: z.number().int().nonnegative(),
      offset: z.number().int().nonnegative(),
      returned: z.number().int().nonnegative(),
      limit: z.number().int().positive(),
      nextOffset: z.number().int().nonnegative().optional(),
    })
    .strict()
    .readonly(),
) satisfies z.ZodType<Contract.ZoteroSearchResultView>

/** Wire schema: one child listing's page window. */
const childPageSchema = lazySchema(() =>
  z
    .object({
      offset: z.number().int().nonnegative(),
      limit: z.number().int().positive().max(ZOTERO_CHILD_PAGE_MAX_ROWS),
    })
    .strict()
    .readonly(),
)

/** Wire schema: item-detail request (one ref plus the child kinds to include). */
const zoteroLibraryItemRequestSchema = lazySchema(() =>
  z
    .object({
      ref: z.string().min(1),
      sessionId: z.string().min(1).optional(),
      include: z.array(z.enum(['notes', 'attachments', 'annotations'])).readonly(),
      childPages: z
        .object({
          notes: childPageSchema.optional(),
          attachments: childPageSchema.optional(),
          annotations: childPageSchema.optional(),
        })
        .strict()
        .readonly()
        .optional(),
    })
    .strict()
    .readonly(),
) satisfies z.ZodType<Contract.ZoteroLibraryItemRequestView>

/** Wire schema: one child listing the detail view serves. */
function childRowsSchema<T>(item: z.ZodType<T>) {
  return z
    .object({
      total: z.number().int().nonnegative(),
      returned: z.number().int().nonnegative(),
      offset: z.number().int().nonnegative(),
      limit: z.number().int().positive(),
      nextOffset: z.number().int().nonnegative().optional(),
      items: z.array(item).readonly(),
    })
    .strict()
    .readonly()
}

const zoteroNoteRowSchema = lazySchema(() =>
  z
    .object({
      ref: z.string(),
      text: z.string(),
      truncated: z.boolean(),
      parentRef: z.string().optional(),
    })
    .strict()
    .readonly(),
) satisfies z.ZodType<Contract.ZoteroNoteRowView>

const pdfRectSchema = lazySchema(() =>
  z
    .object({
      x: z.number(),
      y: z.number(),
      width: z.number().positive(),
      height: z.number().positive(),
    })
    .strict()
    .readonly(),
)

const zoteroAnnotationRowSchema = lazySchema(() =>
  z
    .object({
      ref: z.string(),
      type: z.string(),
      text: z.string(),
      comment: z.string().optional(),
      color: z.string().optional(),
      pageLabel: z.string().optional(),
      version: z.number().int().nonnegative().optional(),
      tags: z.array(z.string()).readonly().optional(),
      position: z
        .object({
          pageIndex: z.number().int().nonnegative(),
          rects: z.array(pdfRectSchema).max(1024).readonly(),
        })
        .strict()
        .readonly()
        .optional(),
      parentRef: z.string().optional(),
    })
    .strict()
    .readonly(),
) satisfies z.ZodType<Contract.ZoteroAnnotationRowView>

const zoteroAttachmentRowSchema = lazySchema(() =>
  z
    .object({
      ref: z.string(),
      title: z.string(),
      contentType: z.string(),
    })
    .strict()
    .readonly(),
) satisfies z.ZodType<Contract.ZoteroAttachmentRowView>

/** Wire schema: one paged child-listing request. */
const zoteroLibraryChildPageRequestSchema = lazySchema(() =>
  z
    .object({
      ref: z.string().min(1),
      parentProof: z.uuid().optional(),
      kind: z.enum(['notes', 'attachments', 'annotations']),
      offset: z.number().int().nonnegative(),
      limit: z.number().int().positive().max(ZOTERO_CHILD_PAGE_MAX_ROWS),
    })
    .strict()
    .readonly(),
) satisfies z.ZodType<Contract.ZoteroLibraryChildPageRequestView>

const zoteroReaderAnnotationsRequestSchema = lazySchema(() =>
  z
    .object({
      sessionId: z.string().min(1),
      ref: z.string().refine((ref) => refFieldsOf(ref)?.kind === 'attachment'),
      offset: z.number().int().nonnegative(),
      limit: z.number().int().positive().max(ZOTERO_CHILD_PAGE_MAX_ROWS),
    })
    .strict()
    .readonly(),
) satisfies z.ZodType<Contract.ZoteroReaderAnnotationsRequest>

const zoteroReaderAnnotationsResultSchema = lazySchema(() =>
  childRowsSchema(zoteroAnnotationRowSchema)
    .unwrap()
    .extend({ userWriteEnabled: z.boolean() })
    .readonly(),
) satisfies z.ZodType<Contract.ZoteroReaderAnnotationsView>

const zoteroReaderDetailsRequestSchema = lazySchema(() =>
  zoteroReaderAnnotationsRequestSchema
    .unwrap()
    .unwrap()
    .omit({ limit: true })
    .extend({ notesOffset: z.number().int().nonnegative().optional() })
    .readonly(),
) satisfies z.ZodType<Contract.ZoteroReaderDetailsRequest>

const readerNoteRequest = () =>
  z.strictObject({
    sessionId: z.string().min(1),
    ref: z.string().refine((ref) => refFieldsOf(ref)?.kind === 'item'),
  })
const zoteroReaderNoteRequestSchema = lazySchema(() =>
  readerNoteRequest().readonly(),
) satisfies z.ZodType<Contract.ZoteroReaderNoteRequest>
const noteRuns = () =>
  z
    .array(
      z.strictObject({
        offset: z.number().int().nonnegative().lt(ZOTERO_READER_NOTE_HTML_CHARS),
        text: z.string().max(ZOTERO_READER_NOTE_TEXT_CHARS),
      }),
    )
    .min(1)
    .max(ZOTERO_READER_NOTE_EDIT_RUNS)

const zoteroReaderWriteNoteRequestSchema = lazySchema(() => {
  const base = readerNoteRequest()
  const expectedVersion = z.number().int().nonnegative()
  return z.discriminatedUnion('operation', [
    base.extend({ operation: z.literal('create'), markdown: z.string().min(1) }),
    base.extend({
      operation: z.literal('edit'),
      expectedVersion,
      edits: noteRuns()
        .unwrap()
        .extend({
          format: z.enum(ZOTERO_READER_NOTE_FORMATS).optional(),
          formatRange: z
            .strictObject({
              start: z.number().int().nonnegative(),
              end: z.number().int().positive().max(ZOTERO_READER_NOTE_TEXT_CHARS),
            })
            .readonly()
            .optional(),
          formatting: z
            .array(
              z.strictObject({
                format: z.enum(ZOTERO_READER_NOTE_FORMATS),
                range: z
                  .strictObject({
                    start: z.number().int().nonnegative(),
                    end: z.number().int().positive().max(ZOTERO_READER_NOTE_TEXT_CHARS),
                  })
                  .readonly()
                  .optional(),
              }),
            )
            .min(1)
            .max(ZOTERO_READER_NOTE_EDIT_RUNS)
            .readonly()
            .optional(),
        })
        .refine(({ format, formatRange, formatting, text }) => {
          if (formatting !== undefined) {
            if (format !== undefined || formatRange !== undefined) return false
            return formatting.every(
              ({ range }) =>
                range === undefined || (range.start < range.end && range.end <= text.length),
            )
          }
          return (
            formatRange === undefined ||
            (format !== undefined &&
              formatRange.start < formatRange.end &&
              formatRange.end <= text.length)
          )
        }, 'Formatting requires valid nonempty ranges in the note text.')
        .array()
        .min(1)
        .max(ZOTERO_READER_NOTE_EDIT_RUNS)
        .readonly(),
    }),
    base.extend({
      operation: z.literal('replace'),
      expectedVersion,
      markdown: z.string().min(1),
    }),
    base.extend({ operation: z.literal('delete'), expectedVersion }),
  ])
}) satisfies z.ZodType<Contract.ZoteroReaderWriteNoteRequest>

const zoteroReaderNoteViewSchema = lazySchema(() =>
  z
    .object({
      ref: z.string(),
      title: z.string(),
      html: z.string().max(ZOTERO_READER_NOTE_HTML_CHARS).optional(),
      text: z.string().max(ZOTERO_READER_NOTE_TEXT_CHARS),
      truncated: z.boolean(),
      version: z.number().int().nonnegative().optional(),
      editableRuns: noteRuns().readonly().optional(),
    })
    .strict()
    .readonly(),
) satisfies z.ZodType<Contract.ZoteroReaderNoteView>

const zoteroReaderUpdateAnnotationRequestSchema = lazySchema(() =>
  z
    .object({
      sessionId: z.string().min(1),
      ref: z.string().refine((ref) => refFieldsOf(ref)?.kind === 'annotation'),
      expectedVersion: z.number().int().nonnegative(),
      tagChanges: z
        .object({
          add: z.array(z.string().min(1)).readonly().optional(),
          remove: z.array(z.string().min(1)).readonly().optional(),
        })
        .strict()
        .optional(),
      set: z
        .object({
          annotationComment: z.string().optional(),
          annotationColor: z.string().optional(),
          annotationPageLabel: z.string().optional(),
          annotationType: z.enum(['highlight', 'underline']).optional(),
        })
        .strict(),
    })
    .strict(),
) satisfies z.ZodType<Contract.ZoteroReaderUpdateAnnotationRequest>

const zoteroReaderCreateAnnotationsRequestSchema = lazySchema(() =>
  z
    .object({
      sessionId: z.string().min(1),
      ref: z.string().refine((ref) => refFieldsOf(ref)?.kind === 'attachment'),
      type: z.enum(['highlight', 'underline']),
      color: z.string().regex(/^#[0-9a-f]{6}$/i),
      comment: z.string().optional(),
      file: z.strictObject({
        path: z.string().min(1),
        absolutePath: z.string().min(1),
        version: z.string().min(1),
        length: z.number().int().positive().max(0x7fffffff),
        fingerprint: z.string().regex(/^sha256:[0-9a-f]{64}$/),
      }),
      pages: z
        .array(
          z
            .object({
              pageIndex: z.number().int().nonnegative().max(99999),
              textOffset: z.number().int().nonnegative().max(999999),
              top: z.number().int().nonnegative().max(99999),
              text: z.string().min(1),
              pageLabel: z.string(),
              rects: z.array(pdfRectSchema).min(1).max(1024),
            })
            .strict(),
        )
        .min(1)
        .max(ZOTERO_WRITE_OBJECT_BATCH),
    })
    .strict(),
) satisfies z.ZodType<Contract.ZoteroReaderCreateAnnotationsRequest>

const zoteroReaderDeleteAnnotationRequestSchema = lazySchema(() =>
  zoteroReaderUpdateAnnotationRequestSchema
    .unwrap()
    .pick({ sessionId: true, ref: true, expectedVersion: true }),
) satisfies z.ZodType<Contract.ZoteroReaderDeleteAnnotationRequest>

const zoteroReaderCreateAnnotationsResultSchema = lazySchema(() => {
  const pageIndex = z.number().int().nonnegative()
  return z.discriminatedUnion('kind', [
    z.object({ kind: z.literal('declined') }).strict(),
    z
      .object({
        kind: z.literal('settled'),
        operation: z.literal('createAnnotations'),
        attachmentRef: z.string(),
        serverId: z.string().min(1),
        pages: z.array(
          z.discriminatedUnion('status', [
            z.object({ pageIndex, status: z.literal('applied'), ref: z.string() }).strict(),
            z
              .object({
                pageIndex,
                status: z.literal('committed-unverified'),
                ref: z.string().optional(),
              })
              .strict(),
            z.object({ pageIndex, status: z.literal('failed'), message: z.string() }).strict(),
          ]),
        ),
      })
      .strict(),
  ])
}) satisfies z.ZodType<Contract.ZoteroReaderCreateAnnotationsView>

/** Wire schema: one child page, discriminated by the kind it carries. */
const zoteroChildPageSchema = lazySchema(() =>
  z.discriminatedUnion('kind', [
    z
      .object({ kind: z.literal('notes'), page: childRowsSchema(zoteroNoteRowSchema) })
      .strict()
      .readonly(),
    z
      .object({ kind: z.literal('attachments'), page: childRowsSchema(zoteroAttachmentRowSchema) })
      .strict()
      .readonly(),
    z
      .object({ kind: z.literal('annotations'), page: childRowsSchema(zoteroAnnotationRowSchema) })
      .strict()
      .readonly(),
  ]),
) satisfies z.ZodType<Contract.ZoteroChildPageView>

/** Wire schema: the item detail view (panel include set applied, absent sets stay absent). */
const zoteroItemDetailSchema = lazySchema(() =>
  z
    .object({
      ref: z.string(),
      parentProof: z.uuid().optional(),
      version: z.number().int().nonnegative().optional(),
      itemType: z.string(),
      title: z.string(),
      creators: z
        .array(
          z
            .object({
              creatorType: z.string(),
              name: z.string().optional(),
              firstName: z.string().optional(),
              lastName: z.string().optional(),
            })
            .strict()
            .readonly(),
        )
        .readonly(),
      extra: z.string().optional(),
      date: z.string().optional(),
      year: z.number().optional(),
      venue: z.string().optional(),
      publicationTitle: z.string().max(JOURNAL_NAME_MAX_LENGTH).optional(),
      doi: z.string().optional(),
      url: z.string().optional(),
      abstract: z.string().optional(),
      abstractTruncated: z.boolean(),
      noteBody: z
        .object({ text: z.string(), truncated: z.boolean() })
        .strict()
        .readonly()
        .optional(),
      noteWriteEnabled: z.boolean().optional(),
      tags: z.array(z.string()).readonly(),
      collections: z
        .array(z.object({ ref: z.string(), name: z.string().optional() }).strict().readonly())
        .readonly(),
      children: z.object({ total: z.number().int().nonnegative() }).strict().readonly(),
      bestAttachment: zoteroAttachmentRowSchema.optional(),
      notes: childRowsSchema(zoteroNoteRowSchema).optional(),
      annotations: childRowsSchema(zoteroAnnotationRowSchema).optional(),
      attachments: childRowsSchema(zoteroAttachmentRowSchema).optional(),
    })
    .strict()
    .readonly(),
) satisfies z.ZodType<Contract.ZoteroItemDetailView>

export const zoteroLibraryExportFormatSchema = lazySchema(() =>
  z.enum(ZOTERO_EXPORT_FORMATS),
) satisfies z.ZodType<Contract.ZoteroLibraryExportFormatView>

export const zoteroLibraryItemizedExportFormatSchema = lazySchema(() =>
  z.enum(ZOTERO_ITEMIZED_EXPORT_FORMATS),
)

/**
 * Wire schema: library export request. The live maxExportRefs policy belongs
 * to the host service; transport batches are an independent domain concern.
 */
export const zoteroLibraryExportRequestSchema = lazySchema(() =>
  z
    .object({
      refs: z.array(z.string().min(1)).min(1).readonly(),
      format: zoteroLibraryExportFormatSchema,
      style: z.string().min(1).optional(),
      locale: z.string().min(1).optional(),
    })
    .strict()
    .readonly(),
) satisfies z.ZodType<ZoteroLibraryExportRequestView>

/**
 * Wire schema: library export result, discriminated by the exported format.
 * The panel endpoint serves rendered text only, so the translator arm carries
 * no per-document itemization.
 */
const zoteroLibraryExportResultSchema = lazySchema(() =>
  z
    .discriminatedUnion('format', [
      z
        .object({
          format: z.literal('citation'),
          style: z.string().optional(),
          locale: z.string().optional(),
          citations: z
            .array(z.object({ ref: z.string(), text: z.string() }).strict().readonly())
            .readonly(),
        })
        .strict()
        .readonly(),
      z
        .object({
          format: z.literal('bibliography'),
          style: z.string().optional(),
          locale: z.string().optional(),
          text: z.string(),
        })
        .strict()
        .readonly(),
      z
        .object({
          format: zoteroLibraryItemizedExportFormatSchema.unwrap(),
          style: z.string().optional(),
          locale: z.string().optional(),
          text: z.string(),
        })
        .strict()
        .readonly(),
      z
        .object({
          format: z.literal('csv'),
          text: z.string(),
        })
        .strict()
        .readonly(),
    ])
    .readonly(),
) satisfies z.ZodType<ZoteroLibraryExportResultView>

const zoteroLibraryWriteResultSchema = lazySchema(() =>
  z
    .object({
      kind: z.enum([
        'applied',
        'restored',
        'partial',
        'declined',
        'committed-unverified',
        'failed',
      ]),
      message: z.string(),
      code: z.string().optional(),
      operation: z
        .enum([
          'create',
          'edit',
          'replace',
          'delete',
          'update',
          'createAnnotations',
          'updateAnnotation',
          'deleteAnnotation',
        ])
        .optional(),
      ref: z.string().optional(),
      key: z.string().optional(),
      serverId: z.string().optional(),
      items: z
        .array(
          z
            .object({
              ref: z.string().min(1),
              status: z.enum([
                'restored',
                'trashed',
                'committed-unverified',
                'failed',
                'unchanged',
              ]),
              message: z.string().optional(),
            })
            .strict(),
        )
        .optional(),
    })
    .strict()
    .readonly(),
) satisfies z.ZodType<Contract.ZoteroLibraryWriteResultView>

const zoteroLibraryWriteItemRequestSchema = lazySchema(() =>
  z
    .object({
      ref: z.string().min(1),
      expectedVersion: z.number().int().nonnegative(),
      set: z
        .object(
          Object.fromEntries(
            ZOTERO_UPDATABLE_ITEM_FIELDS.map((field) => [field, z.string().optional()]),
          ),
        )
        .strict()
        .refine((fields) => Object.values(fields).some((value) => value !== undefined), {
          message: 'At least one item field must be set.',
        }),
    })
    .strict()
    .readonly(),
) satisfies z.ZodType<Contract.ZoteroLibraryWriteItemRequestView>

const zoteroLibraryWriteItemTagsRequestSchema = lazySchema(() =>
  z
    .object({
      ref: z.string().min(1),
      expectedVersion: z.number().int().nonnegative(),
      add: z.array(z.string()).optional(),
      remove: z.array(z.string()).optional(),
    })
    .strict()
    .refine((request) => (request.add?.length ?? 0) + (request.remove?.length ?? 0) > 0, {
      message: 'At least one tag must be added or removed.',
    })
    .readonly(),
) satisfies z.ZodType<Contract.ZoteroLibraryWriteItemTagsRequestView>

const zoteroLibraryWriteItemCollectionsRequestSchema = lazySchema(() =>
  z
    .object({
      ref: z.string().min(1),
      expectedVersion: z.number().int().nonnegative(),
      add: z.array(z.string().min(1)).optional(),
      remove: z.array(z.string().min(1)).optional(),
    })
    .strict()
    .refine((request) => (request.add?.length ?? 0) + (request.remove?.length ?? 0) > 0, {
      message: 'At least one collection must be added or removed.',
    })
    .readonly(),
) satisfies z.ZodType<Contract.ZoteroLibraryWriteItemCollectionsRequestView>

const zoteroLibraryWriteNoteRequestSchema = lazySchema(() =>
  z
    .object({
      ref: z.string().min(1),
      markdown: z.string().trim().min(1),
    })
    .strict()
    .readonly(),
) satisfies z.ZodType<Contract.ZoteroLibraryWriteNoteRequestView>

const zoteroLibraryRestoreRequestSchema = lazySchema(() =>
  z
    .object({ ref: z.string().min(1) })
    .strict()
    .readonly(),
) satisfies z.ZodType<Contract.ZoteroLibraryRestoreRequestView>

const zoteroLibraryCreateCollectionRequestSchema = lazySchema(() =>
  z
    .object({ name: z.string().trim().min(1), parentRef: z.string().min(1).optional() })
    .strict()
    .readonly(),
) satisfies z.ZodType<Contract.ZoteroLibraryCreateCollectionRequestView>

const zoteroLibraryRenameCollectionRequestSchema = lazySchema(() =>
  z
    .object({ ref: z.string().min(1), name: z.string().trim().min(1) })
    .strict()
    .readonly(),
) satisfies z.ZodType<Contract.ZoteroLibraryRenameCollectionRequestView>

const zoteroCollectionDeleteTargetSchema = lazySchema(() =>
  z
    .object({
      ref: z.string().min(1),
      serverId: z.string().min(1),
      version: z.number().int().nonnegative(),
      libraryVersion: z.number().int().nonnegative(),
      descendants: z
        .array(
          z.object({ ref: z.string().min(1), version: z.number().int().nonnegative() }).strict(),
        )
        .readonly(),
    })
    .strict()
    .readonly(),
) satisfies z.ZodType<Contract.ZoteroCollectionDeleteTargetView>
const zoteroLibraryCollectionDeletePreviewRequestSchema = lazySchema(() =>
  z
    .object({ ref: z.string().min(1) })
    .strict()
    .readonly(),
) satisfies z.ZodType<Contract.ZoteroLibraryCollectionDeletePreviewRequestView>
const zoteroLibraryCollectionDeletePreviewSchema = lazySchema(() =>
  z.object({ target: zoteroCollectionDeleteTargetSchema }).strict().readonly(),
) satisfies z.ZodType<Contract.ZoteroLibraryCollectionDeletePreviewView>
const zoteroLibraryDeleteCollectionRequestSchema = lazySchema(() =>
  z.object({ target: zoteroCollectionDeleteTargetSchema }).strict().readonly(),
) satisfies z.ZodType<Contract.ZoteroLibraryDeleteCollectionRequestView>
const zoteroItemTrashTargetSchema = lazySchema(() =>
  z
    .object({
      ref: z.string().min(1),
      serverId: z.string().min(1),
      version: z.number().int().nonnegative(),
      descendants: z
        .array(
          z.object({ ref: z.string().min(1), version: z.number().int().nonnegative() }).strict(),
        )
        .readonly(),
    })
    .strict()
    .readonly(),
) satisfies z.ZodType<Contract.ZoteroItemTrashTargetView>
const zoteroLibraryItemTrashPreviewRequestSchema = lazySchema(() =>
  z
    .object({ ref: z.string().min(1) })
    .strict()
    .readonly(),
) satisfies z.ZodType<Contract.ZoteroLibraryItemTrashPreviewRequestView>
const zoteroLibraryItemTrashPreviewSchema = lazySchema(() =>
  z.object({ target: zoteroItemTrashTargetSchema }).strict().readonly(),
) satisfies z.ZodType<Contract.ZoteroLibraryItemTrashPreviewView>
const zoteroLibraryTrashItemRequestSchema = lazySchema(() =>
  z.object({ target: zoteroItemTrashTargetSchema }).strict().readonly(),
) satisfies z.ZodType<Contract.ZoteroLibraryTrashItemRequestView>

const zoteroLibraryCreateItemRequestSchema = lazySchema(() =>
  z
    .object({
      itemType: z.enum(ZOTERO_CREATABLE_ITEM_TYPES),
      title: z.string().max(1000).optional(),
      url: z.string().max(4000).optional(),
      date: z.string().max(100).optional(),
      doi: z.string().max(500).optional(),
      abstractNote: z.string().max(100_000).optional(),
      publicationTitle: z.string().max(2000).optional(),
      creators: z
        .array(
          z
            .object({
              creatorType: z.string().min(1).max(100),
              name: z.string().max(1000).optional(),
              firstName: z.string().max(500).optional(),
              lastName: z.string().max(500).optional(),
            })
            .strict(),
        )
        .max(100)
        .optional(),
      tags: z.array(z.string().max(255)).max(1000).optional(),
      collections: z.array(z.string().min(1)).max(100).optional(),
    })
    .strict()
    .refine(
      (request) => (request.title?.trim().length ?? 0) > 0 || (request.url?.trim().length ?? 0) > 0,
      { message: 'A title or URL is required.' },
    )
    .readonly(),
) satisfies z.ZodType<Contract.ZoteroLibraryCreateItemRequestView>

const zoteroLibraryManageSavedSearchRequestSchema = lazySchema(() =>
  z
    .discriminatedUnion('operation', [
      z
        .object({
          operation: z.literal('create'),
          name: z.string().trim().min(1),
          query: z.string().trim().min(1),
        })
        .strict(),
      z
        .object({
          operation: z.literal('rename'),
          ref: z.string().min(1),
          name: z.string().trim().min(1),
        })
        .strict(),
      z.object({ operation: z.literal('delete'), ref: z.string().min(1) }).strict(),
    ])
    .readonly(),
) satisfies z.ZodType<Contract.ZoteroLibraryManageSavedSearchRequestView>

const zoteroCollectionPathRequestSchema = lazySchema(() =>
  z
    .object({
      library: zoteroLibrarySchema,
      ref: z.string().min(1),
      libraryVersion: z.number().int().nonnegative(),
    })
    .strict()
    .readonly(),
) satisfies z.ZodType<Contract.ZoteroCollectionPathRequestView>
const zoteroCollectionPathResultSchema = lazySchema(() =>
  z
    .object({
      library: zoteroLibrarySchema,
      libraryVersion: z.number().int().nonnegative(),
      path: z.array(zoteroCollectionRowSchema).readonly(),
    })
    .strict()
    .readonly(),
) satisfies z.ZodType<Contract.ZoteroCollectionPathResultView>

export const ZOTERO_STATUS_RESULT_CODEC = strictCodec(ZOTERO_STATUS_TYPE_SYMBOL, zoteroStatusSchema)

export const zoteroJournalMetricsRequestSchema = lazySchema(() =>
  z
    .object({
      publicationName: z.string().trim().min(1).max(JOURNAL_NAME_MAX_LENGTH),
      priority: z.enum(['list', 'detail']),
    })
    .strict(),
) satisfies z.ZodType<Contract.ZoteroJournalMetricsRequestView>

export const zoteroJournalMetricsReadySchema = lazySchema(() =>
  z
    .object({
      status: z.literal('ready'),
      fetchedAt: z.number().int().nonnegative(),
      official: z.array(z.object({ field: z.string(), value: z.string() }).strict()).readonly(),
      custom: z
        .array(z.object({ id: z.string(), label: z.string(), value: z.string() }).strict())
        .readonly(),
    })
    .strict(),
)

const zoteroJournalMetricsResultSchema = lazySchema(() =>
  z.union([
    zoteroJournalMetricsReadySchema.unwrap().extend({
      refreshFailure: z.enum(JOURNAL_METRIC_FAILURES).optional(),
    }),
    z
      .object({
        status: z.enum(['disabled', ...JOURNAL_METRIC_FAILURES]),
      })
      .strict(),
  ]),
) satisfies z.ZodType<Contract.ZoteroJournalMetricsView>

export const zoteroReadUrlPdfRequestSchema = lazySchema(() =>
  z
    .object({
      ref: z.string().refine((ref) => {
        const fields = refFieldsOf(ref)
        return (
          fields?.kind === 'attachment' &&
          fields.serverId !== undefined &&
          (fields.libraryType === 'group' || fields.libraryId === '0')
        )
      }, 'Expected a qualified local attachment ref'),
    })
    .strict(),
) satisfies z.ZodType<Contract.ZoteroReadUrlPdfRequestView>
const zoteroUrlPdfSchema = lazySchema(() =>
  z
    .object({
      ref: z.string(),
      title: z.string(),
      contentType: z.literal('application/pdf'),
      path: z.string().min(1),
      lease: z.uuid(),
    })
    .strict(),
) satisfies z.ZodType<ZoteroUrlPdfView>
const ZOTERO_URL_PDF_CODEC = strictCodec(ZOTERO_URL_PDF_TYPE_SYMBOL, zoteroUrlPdfSchema)
export const zoteroReleaseUrlPdfSchema = lazySchema(() =>
  z.object({ lease: z.uuid() }).strict(),
) satisfies z.ZodType<Contract.ZoteroReleaseUrlPdfRequestView>

// The directory reaches the filesystem, so the wire carries the same shape
// rule the settings schema enforces: absolute, `~/...`, a drive, or a UNC path.
const semanticModelDirSchema = lazySchema(() =>
  z.string().regex(ENRICHMENT_OUTPUT_DIR_PATTERN, 'expected an absolute directory or a ~ path'),
)
const semanticModelEnum = lazySchema(() =>
  z.enum([...SEMANTIC_MODEL_KEYS] as [string, ...string[]]),
)
const semanticSourceEnum = lazySchema(() =>
  z.enum([...SEMANTIC_DOWNLOAD_SOURCES] as [string, ...string[]]),
)

export const zoteroSemanticModelStatusRequestSchema = lazySchema(() =>
  z
    .object({
      model: semanticModelEnum.optional(),
      modelDir: semanticModelDirSchema.optional(),
    })
    .strict(),
) satisfies z.ZodType<ZoteroSemanticModelStatusRequestView>

const zoteroSemanticModelStatusResultSchema = lazySchema(() =>
  z
    .object({
      model: z.string(),
      ready: z.boolean(),
      downloading: z.boolean(),
      path: z.string(),
      downloadedBytes: z.number().int().nonnegative(),
      totalBytes: z.number().int().nonnegative(),
      percent: z.number().int().min(0).max(100),
      currentFile: z.string().optional(),
      error: z.string().optional(),
      warning: z.string().optional(),
    })
    .strict(),
) satisfies z.ZodType<ZoteroSemanticModelStatusResultView>

export const zoteroSemanticModelDownloadRequestSchema = lazySchema(() =>
  z
    .object({
      model: semanticModelEnum.optional(),
      source: semanticSourceEnum.optional(),
      modelDir: semanticModelDirSchema.optional(),
      force: z.boolean().optional(),
    })
    .strict(),
) satisfies z.ZodType<ZoteroSemanticModelDownloadRequestView>

const zoteroSemanticModelDownloadResultSchema = lazySchema(() =>
  z
    .object({
      success: z.boolean(),
      model: z.string(),
      status: z.union([z.literal('started'), z.literal('already-ready'), z.literal('downloading')]),
      path: z.string(),
    })
    .strict(),
) satisfies z.ZodType<ZoteroSemanticModelDownloadResultView>

export const zoteroSemanticModelCancelRequestSchema = lazySchema(() =>
  z
    .object({
      model: semanticModelEnum.optional(),
      modelDir: semanticModelDirSchema.optional(),
    })
    .strict(),
) satisfies z.ZodType<ZoteroSemanticModelCancelRequestView>

const zoteroSemanticModelCancelResultSchema = lazySchema(() =>
  z
    .object({
      cancelled: z.boolean(),
    })
    .strict(),
) satisfies z.ZodType<ZoteroSemanticModelCancelResultView>

export const zoteroSemanticModelDeleteRequestSchema = lazySchema(() =>
  z
    .object({
      model: semanticModelEnum.optional(),
      modelDir: semanticModelDirSchema.optional(),
    })
    .strict(),
) satisfies z.ZodType<ZoteroSemanticModelDeleteRequestView>

const zoteroSemanticModelDeleteResultSchema = lazySchema(() =>
  z
    .object({
      success: z.boolean(),
      model: z.string(),
      path: z.string(),
      removed: z.boolean(),
      removedFiles: z.number().int().nonnegative(),
      removedBytes: z.number().int().nonnegative(),
    })
    .strict(),
) satisfies z.ZodType<ZoteroSemanticModelDeleteResultView>

export const zoteroSemanticModelVerifyRequestSchema = lazySchema(() =>
  z
    .object({
      model: semanticModelEnum.optional(),
      modelDir: semanticModelDirSchema.optional(),
    })
    .strict(),
) satisfies z.ZodType<ZoteroSemanticModelVerifyRequestView>

export const zoteroParseTargetSchema = lazySchema(() =>
  z.discriminatedUnion('kind', [
    z
      .object({
        kind: z.literal('attachment'),
        ref: z
          .string()
          .max(1024)
          .refine((value) => {
            const ref = refFieldsOf(value)
            return ref?.kind === 'attachment'
          }, 'expected a Zotero attachment reference'),
      })
      .strict(),
    z
      .object({
        kind: z.literal('url'),
        url: z
          .url()
          .max(8192)
          .refine((value) => {
            try {
              const url = new URL(value)
              return (
                (url.protocol === 'https:' || url.protocol === 'http:') &&
                !url.username &&
                !url.password
              )
            } catch {
              return false
            }
          }, 'expected an HTTP(S) URL without credentials'),
      })
      .strict(),
    z
      .object({
        kind: z.literal('artifact'),
        // The parse boundary is where a string becomes an ArtifactId: the
        // brand then travels through every host seam that resolves the id, so
        // a fingerprint or another hex string cannot be passed for an id.
        artifactId: z
          .string()
          .regex(ZOTERO_ARTIFACT_ID_PATTERN)
          .transform((value) => artifactIdOf(value)!),
      })
      .strict(),
  ]),
) satisfies z.ZodType<Contract.ZoteroParseTargetView>

export const zoteroStartDocumentParseRequestSchema = lazySchema(() =>
  z
    .object({
      sessionId: z.string().min(1).max(256),
      operationId: z.uuid(),
      target: zoteroParseTargetSchema,
      action: z.enum(['parse', 'reparse', 'retry']),
    })
    .strict(),
) satisfies z.ZodType<ZoteroStartDocumentParseRequestView>

export const zoteroParseReceiptSchema = lazySchema(() =>
  z
    .object({
      operationId: z.uuid(),
      generation: z.uuid(),
      sourceId: z.string().regex(ZOTERO_ARTIFACT_ID_PATTERN),
      targetLabel: z.string().min(1).max(2048),
      mode: z.enum(['free', 'pro']),
      cached: z.boolean(),
      artifactId: z.string().regex(ZOTERO_ARTIFACT_ID_PATTERN),
      fingerprint: z.string().regex(ZOTERO_ARTIFACT_ID_PATTERN),
      format: z.literal('markdown'),
      characterCount: z.number().int().nonnegative(),
      preview: z.string().max(4096),
      pageCount: z.number().int().positive().optional(),
    })
    .strict(),
) satisfies z.ZodType<ZoteroParseReceiptView>

export const zoteroStartDocumentParseResultSchema = lazySchema(() =>
  z
    .object({
      operationId: z.uuid(),
      generation: z.uuid(),
      jobId: z.string().min(1).max(256),
      status: z.enum(['started', 'joined', 'completed']),
      receipt: zoteroParseReceiptSchema.optional(),
    })
    .strict(),
) satisfies z.ZodType<ZoteroStartDocumentParseResultView>

const artifactSession = lazySchema(() => z.string().min(1).max(256))
const artifactImageNameSchema = lazySchema(() => z.string().regex(ARTIFACT_IMAGE_NAME_PATTERN))
export const zoteroDocumentArtifactRequestSchema = lazySchema(() =>
  z.discriminatedUnion('op', [
    z
      .object({
        sessionId: artifactSession,
        op: z.literal('inspect'),
        target: zoteroParseTargetSchema,
        regionText: z
          .strictObject({
            fingerprint: z.string().regex(ZOTERO_ARTIFACT_ID_PATTERN),
            regions: z
              .array(z.strictObject({ pageIndex: artifactPageIndex, box: artifactBox }))
              .min(1)
              .max(16)
              .refine(
                (regions) =>
                  new Set(regions.map(({ pageIndex }) => pageIndex)).size === regions.length,
              ),
          })
          .optional(),
      })
      .strict(),
    z
      .object({
        sessionId: artifactSession,
        op: z.literal('open'),
        requestId: z.uuid(),
        target: zoteroParseTargetSchema,
      })
      .strict(),
    z
      .object({
        sessionId: artifactSession,
        op: z.literal('page'),
        lease: z.uuid(),
        offset: z
          .number()
          .int()
          .nonnegative()
          .max(2 ** 31 - 1),
      })
      .strict(),
    z
      .object({
        sessionId: artifactSession,
        op: z.literal('image'),
        lease: z.uuid(),
        name: artifactImageNameSchema,
      })
      .strict(),
    z
      .object({ sessionId: artifactSession, op: z.literal('release'), requestId: z.uuid() })
      .strict(),
    z
      .object({
        sessionId: artifactSession,
        op: z.literal('meta'),
        target: zoteroParseTargetSchema,
      })
      .strict(),
    z
      .object({
        sessionId: artifactSession,
        op: z.literal('probe'),
        refs: z.array(z.string().min(1).max(1024)).min(1).max(100),
      })
      .strict(),
  ]),
) satisfies z.ZodType<ZoteroDocumentArtifactRequestView>

const artifactImageMediaType = lazySchema(() =>
  z.enum(['image/png', 'image/jpeg', 'image/gif', 'image/webp', 'image/bmp']),
)
const artifactImageMeta = lazySchema(() =>
  z
    .object({
      name: artifactImageNameSchema,
      mediaType: artifactImageMediaType,
      bytes: z.number().int().positive().max(ZOTERO_ARTIFACT_IMAGE_BYTES),
    })
    .strict(),
)

const artifactMetadata = lazySchema(() =>
  z.object({
    sourceId: z.string().regex(ZOTERO_ARTIFACT_ID_PATTERN),
    generation: z.string().optional(),
    sourceRef: z.string().min(1).max(2048).optional(),
    targetLabel: z.string().min(1).max(2048),
    mode: z.enum(['free', 'pro']),
    artifactId: z.string().regex(ZOTERO_ARTIFACT_ID_PATTERN),
    fingerprint: z.string().regex(ZOTERO_ARTIFACT_ID_PATTERN),
    characterCount: z.number().int().nonnegative(),
    pageCount: z.number().int().positive().optional(),
    images: z.array(artifactImageMeta).max(ARCHIVE_MAX_IMAGES),
    title: z.string().max(2048).optional(),
  }),
)
const artifactPage = lazySchema(() =>
  z
    .object({
      offset: z.number().int().nonnegative(),
      text: z.string().max(ZOTERO_ARTIFACT_PAGE_CHARS),
      totalChars: z.number().int().nonnegative(),
    })
    .strict(),
)
const artifactCoordinate = lazySchema(() => z.number().int().min(0).max(1000))
const artifactPageIndex = lazySchema(() =>
  z
    .number()
    .int()
    .nonnegative()
    .max(2 ** 31 - 1),
)
const artifactBox = lazySchema(() =>
  z
    .tuple([artifactCoordinate, artifactCoordinate, artifactCoordinate, artifactCoordinate])
    .refine(([left, top, right, bottom]) => left < right && top < bottom),
)
const artifactLocation = lazySchema(() =>
  z
    .object({
      kind: z.enum(['text', 'heading', 'image', 'chart', 'table', 'equation']),
      pageIndex: artifactPageIndex,
      box: artifactBox.optional(),
      label: z.string().min(1).max(ZOTERO_ARTIFACT_LOCATION_LABEL_CHARS).optional(),
    })
    .strict(),
)
const artifactLimit = lazySchema(() => z.number().int().positive())
const artifactPolicy = lazySchema(() =>
  z
    .object({
      maxOpen: artifactLimit,
      maxBytes: artifactLimit,
      preparedMaxBytes: artifactLimit,
      idleTimeoutMs: artifactLimit,
      maxLifetimeMs: artifactLimit,
      concurrency: artifactLimit,
      archiveConcurrency: artifactLimit,
      archiveQueueLimit: artifactLimit,
    })
    .strict(),
)
export const zoteroDocumentArtifactResultSchema = lazySchema(() =>
  z.union([
    z.object({ kind: z.enum(['missing', 'expired']) }).strict(),
    z.object({ kind: z.literal('released') }).strict(),
    artifactMetadata
      .unwrap()
      .extend({
        kind: z.literal('ready'),
        regionText: z
          .strictObject({
            text: z.string().min(1).max(ZOTERO_ARTIFACT_REGION_TEXT_CHARS),
            incomplete: z.boolean(),
          })
          .optional(),
      })
      .strict(),
    artifactMetadata
      .unwrap()
      .extend({
        kind: z.literal('meta'),
        currentArtifactId: z.string().regex(ZOTERO_ARTIFACT_ID_PATTERN).optional(),
      })
      .strict(),
    z
      .object({
        kind: z.literal('probed'),
        results: z
          .array(
            z
              .object({
                ref: z.string().min(1).max(1024),
                state: z.enum(['ready', 'missing', 'expired']),
              })
              .strict(),
          )
          .max(100),
      })
      .strict(),
    artifactMetadata
      .unwrap()
      .extend({
        kind: z.literal('opened'),
        lease: z.uuid(),
        expiresAt: z.number(),
        policy: artifactPolicy,
        page: artifactPage,
        locations: z.array(artifactLocation).min(1).max(ZOTERO_ARTIFACT_LOCATION_LIMIT).optional(),
      })
      .strict(),
    z
      .object({
        kind: z.literal('page'),
        lease: z.uuid(),
        artifactId: z.string().regex(ZOTERO_ARTIFACT_ID_PATTERN),
        page: artifactPage,
      })
      .strict(),
    z
      .object({
        kind: z.literal('image'),
        lease: z.uuid(),
        artifactId: z.string().regex(ZOTERO_ARTIFACT_ID_PATTERN),
        name: artifactImageNameSchema,
        mediaType: artifactImageMediaType,
        base64: z
          .string()

          .max(Math.ceil(ZOTERO_ARTIFACT_IMAGE_BYTES / 3) * 4)
          .refine(
            (value) =>
              value.length % 4 === 0 &&
              !/[^A-Za-z0-9+/=]/u.test(value) &&
              !/=./u.test(value.replace(/={1,2}$/u, '')),
          ),
      })
      .strict(),
  ]),
) satisfies z.ZodType<ZoteroDocumentArtifactResultView>

export const zoteroDocumentParseReceiptRequestSchema = lazySchema(() =>
  z
    .object({
      sessionId: z.string().min(1).max(256),
      operationId: z.uuid(),
    })
    .strict(),
) satisfies z.ZodType<ZoteroDocumentParseReceiptRequestView>

const pendingParseReceipt = () =>
  z
    .object({
      kind: z.literal('pending'),
      jobId: z.string().min(1).max(256),
      generation: z.uuid(),
    })
    .strict()
const terminalParseReceipt = lazySchema(() =>
  z.union([
    z.object({ kind: z.literal('completed'), receipt: zoteroParseReceiptSchema }).strict(),
    z
      .object({
        kind: z.enum(['failed', 'cancelled']),
        code: z.string().min(1),
        message: z.string().max(2048),
      })
      .strict(),
  ]),
)

export const zoteroParseReceiptStateSchema = lazySchema(() =>
  z.union([pendingParseReceipt(), terminalParseReceipt]),
) satisfies z.ZodType<Contract.ZoteroParseReceiptState>

export const zoteroDocumentParseReceiptResultSchema = lazySchema(() =>
  z.union([
    pendingParseReceipt().extend({ phase: z.enum(ZOTERO_PARSE_PHASES).optional() }),
    terminalParseReceipt,
  ]),
) satisfies z.ZodType<ZoteroDocumentParseReceiptResultView>

const parsedDocumentRow = lazySchema(() =>
  z
    .object({
      artifactId: z.string().regex(ZOTERO_ARTIFACT_ID_PATTERN),
      state: z.enum(['indexed', 'orphan', 'broken']),
      sourceKind: z.enum(['attachment', 'url']),
      title: z.string().min(1).max(2048).optional(),
      targetLabel: z.string().max(1024),
      mode: z.enum(['free', 'pro']),
      generation: z.uuid().or(z.literal('')),
      fingerprint: z.string().regex(ZOTERO_ARTIFACT_ID_PATTERN).or(z.literal('')),
      characterCount: z.number().int().nonnegative(),
      pageCount: z.number().int().positive().optional(),
      images: z.array(artifactImageMeta).max(ARCHIVE_MAX_IMAGES),
      markdownBytes: z.number().int().nonnegative(),
      committedAt: z.number().nonnegative(),
      aliases: z.array(z.string().regex(ZOTERO_ARTIFACT_ID_PATTERN)).max(50_000),
      broken: z
        .object({
          code: z.enum(['missing-meta', 'unreadable-meta']),
          detail: z.string().max(512).optional(),
        })
        .strict()
        .optional(),
      actionable: z.boolean(),
    })
    .strict(),
)

export const zoteroListParsedDocumentsRequestSchema = lazySchema(() =>
  z
    .object({
      sessionId: z.string().min(1).max(256),
      offset: z.number().int().nonnegative().max(50_000),
      limit: z.number().int().positive().max(200),
      state: z.enum(['indexed', 'orphan', 'broken']).optional(),
      query: z.string().trim().min(1).max(200).optional(),
    })
    .strict(),
) satisfies z.ZodType<ZoteroListParsedDocumentsRequestView>

export const zoteroListParsedDocumentsResultSchema = lazySchema(() =>
  z
    .object({
      rows: z.array(parsedDocumentRow).max(200),
      total: z.number().int().nonnegative(),
    })
    .strict(),
) satisfies z.ZodType<ZoteroListParsedDocumentsResultView>

export const zoteroDiscardParsedDocumentRequestSchema = lazySchema(() =>
  z
    .object({
      sessionId: z.string().min(1).max(256),
      artifactId: z.string().regex(ZOTERO_ARTIFACT_ID_PATTERN),
    })
    .strict(),
) satisfies z.ZodType<ZoteroDiscardParsedDocumentRequestView>

export const zoteroDiscardParsedDocumentResultSchema = lazySchema(() =>
  z.discriminatedUnion('kind', [
    z.object({ kind: z.literal('missing') }).strict(),
    z
      .object({
        kind: z.literal('discarded'),
        removedAliases: z.number().int().nonnegative(),
        removedReceipts: z.number().int().nonnegative(),
      })
      .strict(),
  ]),
) satisfies z.ZodType<ZoteroDiscardParsedDocumentResultView>

const zoteroDiscardParsedDocumentsRequestSchema = lazySchema(() =>
  z
    .object({
      sessionId: z.string().min(1).max(256),
      artifactIds: z
        .array(z.string().regex(ZOTERO_ARTIFACT_ID_PATTERN))
        .min(1)
        .max(200)
        .refine((ids) => new Set(ids).size === ids.length, 'Artifact IDs must be unique'),
    })
    .strict(),
) satisfies z.ZodType<ZoteroDiscardParsedDocumentsRequestView>

const zoteroDiscardParsedDocumentOutcomeSchema = lazySchema(() =>
  z
    .object({
      artifactId: z.string().regex(ZOTERO_ARTIFACT_ID_PATTERN),
      result: z.union([
        zoteroDiscardParsedDocumentResultSchema,
        z.object({ kind: z.literal('failed'), message: z.string().max(512) }).strict(),
      ]),
    })
    .strict(),
) satisfies z.ZodType<ZoteroDiscardParsedDocumentOutcomeView>

const count = lazySchema(() => z.number().int().nonnegative())
const batchPdf = lazySchema(() =>
  z
    .object({
      ref: z.string().min(1),
      title: z.string().max(512),
      authors: z.string().max(512).optional(),
      venue: z.string().max(512).optional(),
      year: count.optional(),
      fileLabel: z.string().max(512).optional(),
    })
    .strict(),
)
const sessionRequest = () => z.object({ sessionId: z.string().min(1) }).strict()
const batchCatalogRequest = lazySchema(() =>
  z.discriminatedUnion('kind', [
    sessionRequest().extend({ kind: z.literal('libraries') }),
    sessionRequest().extend({
      kind: z.literal('pdfs'),
      source: z.union([
        z.object({ library: zoteroLibrarySchema }).strict(),
        z.object({ catalogId: z.uuid() }).strict(),
      ]),
      query: z.string().max(512),
      offset: count,
    }),
  ]),
) satisfies z.ZodType<Contract.ZoteroBatchCatalogRequestView>
const batchCatalogResult = lazySchema(() =>
  z.discriminatedUnion('kind', [
    z
      .object({
        kind: z.literal('libraries'),
        libraries: z.array(z.object({ library: zoteroLibrarySchema, name: z.string() }).strict()),
      })
      .strict(),
    z
      .object({
        kind: z.literal('pdfs'),
        catalogId: z.uuid(),
        rows: z.array(batchPdf).max(50),
        total: count,
        matching: count,
      })
      .strict(),
  ]),
) satisfies z.ZodType<Contract.ZoteroBatchCatalogView>
const indexStatus = lazySchema(() =>
  z
    .object({
      indexed: count,
      total: count,
      unreadable: count,
      obsolete: count,
      progress: z.object({ done: count, total: count }).strict().optional(),
      rebuild: z
        .object({
          jobId: z.string().min(1),
          state: z.enum(['running', 'stopping', 'completed', 'cancelled', 'failed']),
          error: z.string().optional(),
        })
        .strict()
        .optional(),
    })
    .strict(),
) satisfies z.ZodType<Contract.ZoteroParsedIndexStatusView>
const startBatchRequest = lazySchema(() =>
  sessionRequest().extend({
    catalogId: z.uuid(),
    operationId: z.uuid(),
    selection: z.object({ all: z.boolean(), refs: z.array(z.string().min(1)) }).strict(),
  }),
) satisfies z.ZodType<Contract.ZoteroStartBatchParseRequestView>
const batchStatus = lazySchema(() =>
  z
    .object({
      operationId: z.uuid(),
      state: z.enum(['running', 'stopping', 'completed', 'cancelled', 'failed']),
      total: count,
      parsed: count,
      reused: count,
      failed: count,
      skipped: count,
      current: batchPdf.unwrap().optional(),
      error: z.string().optional(),
      failures: z
        .array(z.object({ target: batchPdf, code: z.string(), message: z.string() }).strict())
        .max(25),
    })
    .strict(),
) satisfies z.ZodType<Contract.ZoteroBatchParseView>

const batchFrame = lazySchema(() =>
  z
    .object({
      batch: batchStatus
        .unwrap()
        .omit({ failures: true, current: true })
        .extend({
          current: z.object({ title: z.string() }).strict().optional(),
          revision: count,
          startedAt: count,
          finishedAt: count.optional(),
        })
        .nullable(),
    })
    .strict(),
) satisfies z.ZodType<Contract.ZoteroBatchParseFrame>

function maintenanceInvocation(
  method: Parameters<typeof zoteroDocumentParseInvocation>[0],
  request: z.ZodType,
  result: z.ZodType,
) {
  return zoteroDocumentParseInvocation(
    method,
    strictCodec(`dsh-zotero#${method}Request`, request),
    strictCodec(`dsh-zotero#${method}Result`, result),
  )
}

/** Exhaustive typed method registry; Host metadata and browser contributions consume it. */
export const ZOTERO_INVOCATION_BY_METHOD = Object.freeze({
  libraryChanges: zoteroLibraryChangesInvocation(
    strictCodec(
      'dsh-zotero#ZoteroLibraryChangesRequest',
      lazySchema(() => z.object({}).strict()),
    ),
    strictCodec(
      'dsh-zotero#ZoteroLibraryChangeView',
      lazySchema(() => {
        const sequence = z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER)
        return z.union([
          z.object({ kind: z.enum(['baseline', 'resync']), sequence }).strict(),
          z
            .object({
              kind: z.enum(['committed', 'uncertain']),
              sequence,
              source: z.enum(['owner', 'agent']),
              library: zoteroLibrarySchema,
              serverId: z
                .string()
                .regex(new RegExp(`^${SERVER_ID_SOURCE}$`))
                .optional(),
              refs: z.array(z.string().regex(REF_PATTERN)).max(256).optional(),
            })
            .strict(),
        ]) satisfies z.ZodType<Contract.ZoteroLibraryChangeView>
      }),
    ),
  ),
  parsedIndexStatus: maintenanceInvocation(
    'parsedIndexStatus',
    lazySchema(sessionRequest),
    indexStatus,
  ),
  rebuildParsedIndex: maintenanceInvocation(
    'rebuildParsedIndex',
    lazySchema(sessionRequest),
    lazySchema(() => z.object({ jobId: z.string().min(1) }).strict()),
  ),
  batchPdfCatalog: maintenanceInvocation(
    'batchPdfCatalog',
    batchCatalogRequest,
    batchCatalogResult,
  ),
  startBatchParse: maintenanceInvocation('startBatchParse', startBatchRequest, batchStatus),
  watchBatchParse: maintenanceInvocation('watchBatchParse', lazySchema(sessionRequest), batchFrame),
  batchParseStatus: maintenanceInvocation(
    'batchParseStatus',
    lazySchema(() => sessionRequest().extend({ offset: count, operationId: z.uuid().optional() })),
    lazySchema(() => batchStatus.nullable()),
  ),
  cancelBatchParse: maintenanceInvocation(
    'cancelBatchParse',
    lazySchema(() => sessionRequest().extend({ operationId: z.uuid() })),
    batchStatus,
  ),
  startDocumentParse: zoteroDocumentParseInvocation(
    ZOTERO_START_DOCUMENT_PARSE_METHOD,
    strictCodec(
      ZOTERO_START_DOCUMENT_PARSE_REQUEST_TYPE_SYMBOL,
      zoteroStartDocumentParseRequestSchema,
    ),
    strictCodec(
      ZOTERO_START_DOCUMENT_PARSE_RESULT_TYPE_SYMBOL,
      zoteroStartDocumentParseResultSchema,
    ),
  ),
  documentArtifact: zoteroDocumentParseInvocation(
    ZOTERO_DOCUMENT_ARTIFACT_METHOD,
    strictCodec(ZOTERO_DOCUMENT_ARTIFACT_REQUEST_TYPE_SYMBOL, zoteroDocumentArtifactRequestSchema),
    strictCodec(ZOTERO_DOCUMENT_ARTIFACT_RESULT_TYPE_SYMBOL, zoteroDocumentArtifactResultSchema),
  ),
  documentParseReceipt: zoteroDocumentParseInvocation(
    ZOTERO_DOCUMENT_PARSE_RECEIPT_METHOD,
    strictCodec(
      ZOTERO_DOCUMENT_PARSE_RECEIPT_REQUEST_TYPE_SYMBOL,
      zoteroDocumentParseReceiptRequestSchema,
    ),
    strictCodec(
      ZOTERO_DOCUMENT_PARSE_RECEIPT_RESULT_TYPE_SYMBOL,
      zoteroDocumentParseReceiptResultSchema,
    ),
  ),
  listParsedDocuments: zoteroDocumentParseInvocation(
    ZOTERO_LIST_PARSED_DOCUMENTS_METHOD,
    strictCodec(
      ZOTERO_LIST_PARSED_DOCUMENTS_REQUEST_TYPE_SYMBOL,
      zoteroListParsedDocumentsRequestSchema,
    ),
    strictCodec(
      ZOTERO_LIST_PARSED_DOCUMENTS_RESULT_TYPE_SYMBOL,
      zoteroListParsedDocumentsResultSchema,
    ),
  ),
  discardParsedDocument: zoteroDocumentParseInvocation(
    ZOTERO_DISCARD_PARSED_DOCUMENT_METHOD,
    strictCodec(
      ZOTERO_DISCARD_PARSED_DOCUMENT_REQUEST_TYPE_SYMBOL,
      zoteroDiscardParsedDocumentRequestSchema,
    ),
    strictCodec(
      ZOTERO_DISCARD_PARSED_DOCUMENT_RESULT_TYPE_SYMBOL,
      zoteroDiscardParsedDocumentResultSchema,
    ),
  ),
  discardParsedDocuments: zoteroDocumentParseInvocation(
    'discardParsedDocuments',
    strictCodec(
      'dsh-zotero#ZoteroDiscardParsedDocumentsRequestView',
      zoteroDiscardParsedDocumentsRequestSchema,
    ),
    strictCodec(
      'dsh-zotero#ZoteroDiscardParsedDocumentOutcomeView',
      zoteroDiscardParsedDocumentOutcomeSchema,
    ),
  ),
  semanticModelStatus: zoteroSemanticModelStatusInvocation(
    strictCodec(
      ZOTERO_SEMANTIC_MODEL_STATUS_REQUEST_TYPE_SYMBOL,
      zoteroSemanticModelStatusRequestSchema,
    ),
    strictCodec(
      ZOTERO_SEMANTIC_MODEL_STATUS_RESULT_TYPE_SYMBOL,
      zoteroSemanticModelStatusResultSchema,
    ),
  ),
  downloadSemanticModel: zoteroSemanticModelDownloadInvocation(
    strictCodec(
      ZOTERO_SEMANTIC_MODEL_DOWNLOAD_REQUEST_TYPE_SYMBOL,
      zoteroSemanticModelDownloadRequestSchema,
    ),
    strictCodec(
      ZOTERO_SEMANTIC_MODEL_DOWNLOAD_RESULT_TYPE_SYMBOL,
      zoteroSemanticModelDownloadResultSchema,
    ),
  ),
  cancelSemanticModelDownload: zoteroSemanticModelCancelInvocation(
    strictCodec(
      ZOTERO_SEMANTIC_MODEL_CANCEL_REQUEST_TYPE_SYMBOL,
      zoteroSemanticModelCancelRequestSchema,
    ),
    strictCodec(
      ZOTERO_SEMANTIC_MODEL_CANCEL_RESULT_TYPE_SYMBOL,
      zoteroSemanticModelCancelResultSchema,
    ),
  ),
  deleteSemanticModel: zoteroSemanticModelDeleteInvocation(
    strictCodec(
      ZOTERO_SEMANTIC_MODEL_DELETE_REQUEST_TYPE_SYMBOL,
      zoteroSemanticModelDeleteRequestSchema,
    ),
    strictCodec(
      ZOTERO_SEMANTIC_MODEL_DELETE_RESULT_TYPE_SYMBOL,
      zoteroSemanticModelDeleteResultSchema,
    ),
  ),
  verifySemanticModel: zoteroSemanticModelVerifyInvocation(
    strictCodec(
      ZOTERO_SEMANTIC_MODEL_VERIFY_REQUEST_TYPE_SYMBOL,
      zoteroSemanticModelVerifyRequestSchema,
    ),
    strictCodec(
      ZOTERO_SEMANTIC_MODEL_VERIFY_RESULT_TYPE_SYMBOL,
      zoteroSemanticModelStatusResultSchema,
    ),
  ),
  sourcePage: zoteroSourcePageInvocation(
    strictCodec(ZOTERO_SOURCE_PAGE_REQUEST_TYPE_SYMBOL, zoteroSourcePageRequestSchema),
    strictCodec(ZOTERO_SOURCE_PAGE_RESULT_TYPE_SYMBOL, zoteroSourcePageResultSchema),
  ),
  researchOrigin: zoteroResearchOriginInvocation(
    strictCodec('dsh-zotero#ZoteroResearchOriginRequest', researchOriginRequestSchema),
    strictCodec('dsh-zotero#ZoteroResearchOriginResult', researchOriginResultSchema),
  ),
  locatePassage: zoteroLocatePassageInvocation(
    strictCodec(ZOTERO_LOCATE_PASSAGE_REQUEST_TYPE_SYMBOL, zoteroLocatePassageRequestSchema),
    strictCodec(ZOTERO_LOCATE_PASSAGE_RESULT_TYPE_SYMBOL, zoteroLocatePassageResultSchema),
  ),
  releaseUrlPdf: zoteroReleaseUrlPdfInvocation(
    strictCodec(ZOTERO_RELEASE_URL_PDF_REQUEST_TYPE_SYMBOL, zoteroReleaseUrlPdfSchema),
    strictCodec(
      ZOTERO_PDF_RELEASE_RESULT_TYPE_SYMBOL,
      lazySchema(() => z.object({ released: z.literal(true) }).strict()),
    ),
  ),
  readUrlPdf: zoteroReadUrlPdfInvocation(
    strictCodec(ZOTERO_READ_URL_PDF_REQUEST_TYPE_SYMBOL, zoteroReadUrlPdfRequestSchema),
    ZOTERO_URL_PDF_CODEC,
  ),
  journalMetrics: zoteroJournalMetricsInvocation(
    strictCodec('dsh-zotero#ZoteroJournalMetricsRequestView', zoteroJournalMetricsRequestSchema),
    strictCodec('dsh-zotero#ZoteroJournalMetricsView', zoteroJournalMetricsResultSchema),
  ),
  refreshJournalMetrics: zoteroRefreshJournalMetricsInvocation(
    strictCodec(
      'dsh-zotero#ZoteroRefreshJournalMetricsRequestView',
      lazySchema(() => z.object({}).strict()),
    ),
    strictCodec(
      'dsh-zotero#ZoteroJournalMetricsRefreshView',
      lazySchema(() =>
        z.union([
          z.object({ status: z.enum(['disabled', 'credential', 'running']) }).strict(),
          z
            .object({
              status: z.literal('finished'),
              total: z.number().int().nonnegative(),
              refreshed: z.number().int().nonnegative(),
              failure: z.enum(JOURNAL_METRIC_FAILURES).optional(),
            })
            .strict(),
        ]),
      ),
    ),
  ),
  status: zoteroStatusInvocation(ZOTERO_STATUS_RESULT_CODEC),
  resolveAttachment: zoteroResolveAttachmentInvocation(
    strictCodec(ZOTERO_REF_PARAM_TYPE_SYMBOL, zoteroRefSchema),
    strictCodec(ZOTERO_RESOLVE_ATTACHMENT_TYPE_SYMBOL, zoteroAttachmentLocationSchema),
  ),
  diagnostics: zoteroDiagnosticsInvocation(
    strictCodec(ZOTERO_DIAGNOSTICS_TYPE_SYMBOL, zoteroDiagnosticsSchema),
  ),
  reportClientError: zoteroReportClientErrorInvocation(
    strictCodec(ZOTERO_CLIENT_ERROR_REPORT_TYPE_SYMBOL, zoteroClientErrorReportSchema),
    strictCodec(ZOTERO_REPORT_RESULT_TYPE_SYMBOL, zoteroReportResultSchema),
  ),
  openProtocol: zoteroOpenProtocolInvocation(
    strictCodec(ZOTERO_OPEN_PROTOCOL_PARAM_TYPE_SYMBOL, zoteroProtocolUrlSchema),
    strictCodec(ZOTERO_OPEN_PROTOCOL_RESULT_TYPE_SYMBOL, zoteroOpenProtocolResultSchema),
  ),
  revokeWriteGrant: zoteroRevokeWriteGrantInvocation(
    strictCodec(ZOTERO_WRITE_GRANT_REVOKE_TYPE_SYMBOL, zoteroWriteGrantRevokeSchema),
  ),
  collectionPath: zoteroCollectionPathInvocation(
    strictCodec(ZOTERO_COLLECTION_PATH_REQUEST_TYPE_SYMBOL, zoteroCollectionPathRequestSchema),
    strictCodec(ZOTERO_COLLECTION_PATH_RESULT_TYPE_SYMBOL, zoteroCollectionPathResultSchema),
  ),
  browse: zoteroLibraryBrowseInvocation(
    strictCodec(ZOTERO_LIBRARY_BROWSE_REQUEST_TYPE_SYMBOL, zoteroLibraryBrowseRequestSchema),
    strictCodec(ZOTERO_LIBRARY_BROWSE_RESULT_TYPE_SYMBOL, zoteroLibraryBrowseResultSchema),
  ),
  search: zoteroLibrarySearchInvocation(
    strictCodec(ZOTERO_LIBRARY_SEARCH_REQUEST_TYPE_SYMBOL, zoteroLibrarySearchRequestSchema),
    strictCodec(ZOTERO_LIBRARY_SEARCH_RESULT_TYPE_SYMBOL, zoteroSearchResultSchema),
  ),
  item: zoteroLibraryItemInvocation(
    strictCodec(ZOTERO_LIBRARY_ITEM_REQUEST_TYPE_SYMBOL, zoteroLibraryItemRequestSchema),
    strictCodec(ZOTERO_LIBRARY_ITEM_RESULT_TYPE_SYMBOL, zoteroItemDetailSchema),
  ),
  childPage: zoteroLibraryChildPageInvocation(
    strictCodec(ZOTERO_LIBRARY_CHILD_PAGE_REQUEST_TYPE_SYMBOL, zoteroLibraryChildPageRequestSchema),
    strictCodec(ZOTERO_LIBRARY_CHILD_PAGE_RESULT_TYPE_SYMBOL, zoteroChildPageSchema),
  ),
  writeItem: zoteroLibraryWriteItemInvocation(
    strictCodec(ZOTERO_LIBRARY_WRITE_ITEM_REQUEST_TYPE_SYMBOL, zoteroLibraryWriteItemRequestSchema),
    strictCodec(ZOTERO_LIBRARY_WRITE_RESULT_TYPE_SYMBOL, zoteroLibraryWriteResultSchema),
  ),
  writeItemTags: zoteroLibraryWriteItemTagsInvocation(
    strictCodec(
      ZOTERO_LIBRARY_WRITE_ITEM_TAGS_REQUEST_TYPE_SYMBOL,
      zoteroLibraryWriteItemTagsRequestSchema,
    ),
    strictCodec(ZOTERO_LIBRARY_WRITE_RESULT_TYPE_SYMBOL, zoteroLibraryWriteResultSchema),
  ),
  writeItemCollections: zoteroLibraryWriteItemCollectionsInvocation(
    strictCodec(
      ZOTERO_LIBRARY_WRITE_ITEM_COLLECTIONS_REQUEST_TYPE_SYMBOL,
      zoteroLibraryWriteItemCollectionsRequestSchema,
    ),
    strictCodec(ZOTERO_LIBRARY_WRITE_RESULT_TYPE_SYMBOL, zoteroLibraryWriteResultSchema),
  ),
  readerAnnotations: zoteroReaderInvocation(
    'readerAnnotations',
    strictCodec('dsh-zotero#ZoteroReaderAnnotationsRequest', zoteroReaderAnnotationsRequestSchema),
    strictCodec('dsh-zotero#ZoteroReaderAnnotationsResult', zoteroReaderAnnotationsResultSchema),
  ),
  readerDetails: zoteroReaderInvocation(
    'readerDetails',
    strictCodec('dsh-zotero#ZoteroReaderDetailsRequest', zoteroReaderDetailsRequestSchema),
    strictCodec(ZOTERO_LIBRARY_ITEM_RESULT_TYPE_SYMBOL, zoteroItemDetailSchema),
  ),
  readerTitle: zoteroReaderInvocation(
    'readerTitle',
    strictCodec(
      'dsh-zotero#ZoteroReaderTitleRequest',
      lazySchema(() =>
        z.strictObject({
          sessionId: z.string().min(1),
          ref: z.string().refine((ref) => refFieldsOf(ref)?.kind === 'attachment'),
        }),
      ),
    ),
    strictCodec(
      'dsh-zotero#ZoteroReaderTitle',
      lazySchema(() => z.string().max(500)),
    ),
  ),
  writeNote: zoteroLibraryWriteNoteInvocation(
    strictCodec(ZOTERO_LIBRARY_WRITE_NOTE_REQUEST_TYPE_SYMBOL, zoteroLibraryWriteNoteRequestSchema),
    strictCodec(ZOTERO_LIBRARY_WRITE_RESULT_TYPE_SYMBOL, zoteroLibraryWriteResultSchema),
  ),
  restoreItem: zoteroLibraryRestoreInvocation(
    strictCodec(ZOTERO_LIBRARY_RESTORE_REQUEST_TYPE_SYMBOL, zoteroLibraryRestoreRequestSchema),
    strictCodec(ZOTERO_LIBRARY_WRITE_RESULT_TYPE_SYMBOL, zoteroLibraryWriteResultSchema),
  ),
  createCollection: zoteroLibraryCreateCollectionInvocation(
    strictCodec(
      ZOTERO_LIBRARY_CREATE_COLLECTION_REQUEST_TYPE_SYMBOL,
      zoteroLibraryCreateCollectionRequestSchema,
    ),
    strictCodec(ZOTERO_LIBRARY_WRITE_RESULT_TYPE_SYMBOL, zoteroLibraryWriteResultSchema),
  ),
  renameCollection: zoteroLibraryRenameCollectionInvocation(
    strictCodec(
      ZOTERO_LIBRARY_RENAME_COLLECTION_REQUEST_TYPE_SYMBOL,
      zoteroLibraryRenameCollectionRequestSchema,
    ),
    strictCodec(ZOTERO_LIBRARY_WRITE_RESULT_TYPE_SYMBOL, zoteroLibraryWriteResultSchema),
  ),
  previewCollectionDelete: zoteroLibraryCollectionDeletePreviewInvocation(
    strictCodec(
      ZOTERO_LIBRARY_COLLECTION_DELETE_PREVIEW_REQUEST_TYPE_SYMBOL,
      zoteroLibraryCollectionDeletePreviewRequestSchema,
    ),
    strictCodec(
      ZOTERO_LIBRARY_COLLECTION_DELETE_PREVIEW_TYPE_SYMBOL,
      zoteroLibraryCollectionDeletePreviewSchema,
    ),
  ),
  deleteCollection: zoteroLibraryDeleteCollectionInvocation(
    strictCodec(
      ZOTERO_LIBRARY_DELETE_COLLECTION_REQUEST_TYPE_SYMBOL,
      zoteroLibraryDeleteCollectionRequestSchema,
    ),
    strictCodec(ZOTERO_LIBRARY_WRITE_RESULT_TYPE_SYMBOL, zoteroLibraryWriteResultSchema),
  ),
  previewItemTrash: zoteroLibraryItemTrashPreviewInvocation(
    strictCodec(
      ZOTERO_LIBRARY_ITEM_TRASH_PREVIEW_REQUEST_TYPE_SYMBOL,
      zoteroLibraryItemTrashPreviewRequestSchema,
    ),
    strictCodec(ZOTERO_LIBRARY_ITEM_TRASH_PREVIEW_TYPE_SYMBOL, zoteroLibraryItemTrashPreviewSchema),
  ),
  trashItem: zoteroLibraryTrashItemInvocation(
    strictCodec(ZOTERO_LIBRARY_TRASH_ITEM_REQUEST_TYPE_SYMBOL, zoteroLibraryTrashItemRequestSchema),
    strictCodec(ZOTERO_LIBRARY_WRITE_RESULT_TYPE_SYMBOL, zoteroLibraryWriteResultSchema),
  ),
  createItem: zoteroLibraryCreateItemInvocation(
    strictCodec(
      ZOTERO_LIBRARY_CREATE_ITEM_REQUEST_TYPE_SYMBOL,
      zoteroLibraryCreateItemRequestSchema,
    ),
    strictCodec(ZOTERO_LIBRARY_WRITE_RESULT_TYPE_SYMBOL, zoteroLibraryWriteResultSchema),
  ),
  manageSavedSearch: zoteroLibraryManageSavedSearchInvocation(
    strictCodec(
      ZOTERO_LIBRARY_MANAGE_SAVED_SEARCH_REQUEST_TYPE_SYMBOL,
      zoteroLibraryManageSavedSearchRequestSchema,
    ),
    strictCodec(ZOTERO_LIBRARY_WRITE_RESULT_TYPE_SYMBOL, zoteroLibraryWriteResultSchema),
  ),
  readerPdfDigest: zoteroReaderInvocation(
    'readerPdfDigest',
    strictCodec(
      'dsh-zotero#ZoteroReaderPdfDigestRequest',
      lazySchema(() =>
        z.strictObject({
          sessionId: z.string().min(1),
          path: z.string().min(1),
          absolutePath: z.string().min(1),
          version: z.string().min(1),
          length: z.number().int().positive().max(0x7fffffff),
        }),
      ),
    ),
    strictCodec(
      'dsh-zotero#ZoteroReaderPdfDigest',
      lazySchema(() => z.string().regex(/^sha256:[0-9a-f]{64}$/)),
    ),
  ),
  readerNote: zoteroReaderInvocation(
    'readerNote',
    strictCodec('dsh-zotero#ZoteroReaderNoteRequest', zoteroReaderNoteRequestSchema),
    strictCodec('dsh-zotero#ZoteroReaderNoteView', zoteroReaderNoteViewSchema),
  ),
  readerTranslate: zoteroReaderInvocation(
    'readerTranslate',
    strictCodec(
      'dsh-zotero#ZoteroReaderTranslateRequest',
      lazySchema(() =>
        z.strictObject({
          sessionId: z.string().min(1),
          text: z.string().max(ZOTERO_READER_TRANSLATION_SOURCE_CHARS).trim().min(1),
          target: z.enum(ZOTERO_READER_TRANSLATION_LANGUAGES),
          format: z.enum(['text', 'markdown']).optional(),
          context: z.string().max(ZOTERO_READER_TRANSLATION_CONTEXT_CHARS).trim().min(1).optional(),
        }),
      ),
    ),
    strictCodec(
      'dsh-zotero#ZoteroReaderTranslation',
      lazySchema(() => z.string().min(1).max(ZOTERO_READER_TRANSLATION_RESULT_CHARS)),
    ),
  ),
  readerWriteNote: zoteroReaderInvocation(
    'readerWriteNote',
    strictCodec('dsh-zotero#ZoteroReaderWriteNoteRequest', zoteroReaderWriteNoteRequestSchema),
    strictCodec(ZOTERO_LIBRARY_WRITE_RESULT_TYPE_SYMBOL, zoteroLibraryWriteResultSchema),
  ),
  readerUpdateAnnotation: zoteroReaderInvocation(
    'readerUpdateAnnotation',
    strictCodec(
      'dsh-zotero#ZoteroReaderUpdateAnnotationRequest',
      zoteroReaderUpdateAnnotationRequestSchema,
    ),
    strictCodec(ZOTERO_LIBRARY_WRITE_RESULT_TYPE_SYMBOL, zoteroLibraryWriteResultSchema),
  ),
  readerCreateAnnotations: zoteroReaderInvocation(
    'readerCreateAnnotations',
    strictCodec(
      'dsh-zotero#ZoteroReaderCreateAnnotationsRequest',
      zoteroReaderCreateAnnotationsRequestSchema,
    ),
    strictCodec(
      'dsh-zotero#ZoteroReaderCreateAnnotationsView',
      zoteroReaderCreateAnnotationsResultSchema,
    ),
  ),
  readerDeleteAnnotation: zoteroReaderInvocation(
    'readerDeleteAnnotation',
    strictCodec(
      'dsh-zotero#ZoteroReaderDeleteAnnotationRequest',
      zoteroReaderDeleteAnnotationRequestSchema,
    ),
    strictCodec(ZOTERO_LIBRARY_WRITE_RESULT_TYPE_SYMBOL, zoteroLibraryWriteResultSchema),
  ),
  export: zoteroLibraryExportInvocation(
    strictCodec(ZOTERO_LIBRARY_EXPORT_REQUEST_TYPE_SYMBOL, zoteroLibraryExportRequestSchema),
    strictCodec(ZOTERO_LIBRARY_EXPORT_RESULT_TYPE_SYMBOL, zoteroLibraryExportResultSchema),
  ),
} satisfies Record<keyof ZoteroRemoteContract, InvocationDescriptor>)
export const ZOTERO_COMMON_INVOCATIONS: readonly InvocationDescriptor[] = Object.freeze(
  Object.values(ZOTERO_INVOCATION_BY_METHOD),
)
