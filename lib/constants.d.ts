/**
 * Runtime constants of the Zotero domain. Kept out of `types.ts` so that
 * module stays types-only. `ZOTERO_SORT_FIELDS` and the export-format arrays
 * are typed against their unions in `types.ts`, so the two cannot drift: the
 * typecheck rejects a member absent from the union and a union member absent
 * from the array; `tests/unit/refs.spec.ts` pins the exact sort array because
 * the search tool's `sort` enum derives from it, and
 * `tests/unit/wire-schemas.spec.ts` pins the export-format arrays because the
 * wire enum and both tools' enums derive from them.
 * @module dsh-zotero/constants
 */
import type { ZoteroExportFormat, ZoteroSortField, ZoteroItemizedExportFormat } from './types.js';
/** The id the built-in local provider registers under; also the provider config default. */
export declare const LOCAL_PROVIDER_ID = "local";
/**
 * The Local API version this plugin speaks, sent as `Zotero-API-Version` on
 * every request. Zotero 10 implements version 3 and answers another value
 * with 501; the plugin names this version in its errors rather than
 * repeating the literal.
 */
export declare const ZOTERO_LOCAL_API_VERSION = "3";
/** The response header naming the Local API version the answering build speaks. */
export declare const ZOTERO_API_VERSION_HEADER = "zotero-api-version";
/** The Local API response/request header carrying the serving instance identity. */
export declare const ZOTERO_SERVER_ID_HEADER = "zotero-server-id";
/**
 * The header naming the answering Zotero build (`10.0.2-beta.9+c77df79af`).
 * Sent on every response, errors included, and the only one of the three
 * version headers that distinguishes releases: `Zotero-API-Version` is 3 on
 * every build that speaks API v3, and `Zotero-Schema-Version` moves with
 * Zotero's data schema rather than with the release.
 */
export declare const ZOTERO_VERSION_HEADER = "x-zotero-version";
/** The response header naming Zotero's data schema version. */
export declare const ZOTERO_SCHEMA_VERSION_HEADER = "zotero-schema-version";
/** The response header carrying the total result count for paginated listings. */
export declare const ZOTERO_TOTAL_RESULTS_HEADER = "total-results";
/** The response header specifying seconds to wait after a rate limit or server busy. */
export declare const ZOTERO_RETRY_AFTER_HEADER = "retry-after";
/** The sort fields `zotero_search` accepts, in Zotero's own vocabulary. */
export declare const ZOTERO_SORT_FIELDS: readonly ZoteroSortField[];
/** The export formats the tool and the panel accept, in Zotero's own order. */
export declare const ZOTERO_EXPORT_FORMATS: readonly ZoteroExportFormat[];
/** The translator export formats: the rendered-body arms, in Zotero's own order. */
export declare const ZOTERO_ITEMIZED_EXPORT_FORMATS: readonly ZoteroItemizedExportFormat[];
/** `zotero_search` argument defaults; the tool and the corpus's pagination-fold identity share them. */
export declare const SEARCH_DEFAULT_MODE = "metadata";
export declare const SEARCH_DEFAULT_SCOPE: {
    readonly kind: 'library';
};
export declare const SEARCH_DEFAULT_SORT = "dateModified";
export declare const SEARCH_DEFAULT_DIRECTION = "desc";
export declare const SEARCH_DEFAULT_OFFSET = 0;
export declare const SEARCH_DEFAULT_LIMIT = 10;
/**
 * The Local API's hard per-request cap for the `itemKey=` query parameter.
 * `zotero_export` batches citation requests to this size; the batch-breaking
 * formats (bibliography and the translators) refuse to exceed it, because
 * their global ordering belongs to Zotero, not to the caller.
 */
export declare const ZOTERO_ITEMKEY_BATCH = 50;
/**
 * One page of the plugin's own bounded listings: the note-body scan's batch
 * (`fetchNoteRows`) and the write domain's sibling listing both request this
 * many rows. The Local API has no default or maximum limit for local
 * requests, so fewer rows than this means EOF — the invariant both readers
 * lean on, kept in one place so it cannot drift apart.
 */
export declare const ZOTERO_LIST_PAGE_ROWS = 100;
/**
 * The literature-trail workspace's wire-view windows. The projection state
 * folds the whole session log (the trail is complete by contract); the VIEW
 * the client receives is windowed so a long session cannot grow the wire
 * emission and the React render without bound. The lists keep their head in
 * transcript order and every capped list carries its exact total, so the
 * aggregates the UI displays stay honest about what is not listed. The
 * source cap bounds the sidebar union; the row cap bounds each item's
 * search-occurrence, evidence-passage, and export-artifact lists (and the
 * session-wide exports list).
 */
export declare const ZOTERO_SOURCE_WORKSPACE_MAX_SOURCES = 200;
export declare const ZOTERO_SOURCE_WORKSPACE_MAX_ITEM_ROWS = 50;
/**
 * The child-listing page the panel's detail requests by default and the
 * largest one the detail endpoint accepts. The wire `childPageSchema` spells
 * the same two numbers; the detail domain clamps every requested page to the
 * per-kind record caps (`maxNoteRecords`/`maxAnnotationRecords`/
 * `maxAttachmentRecords`) before issuing it.
 */
export declare const ZOTERO_CHILD_PAGE_ROWS = 50;
export declare const ZOTERO_CHILD_PAGE_MAX_ROWS = 100;
/**
 * The closed year interval the panel's filters may ask for. The wire schema,
 * the stored panel state, and the search domain all bound years to this
 * interval; one constant keeps the three from drifting.
 */
export declare const ZOTERO_YEAR_MIN = 0;
export declare const ZOTERO_YEAR_MAX = 9999;
/**
 * The write transport keeps exactly one request in flight. Zotero stamps the
 * library version per committed object, and the plugin's tag/collection
 * updates are read-modify-write cycles, where an overlapping write could
 * interleave with another call's read and make both sides lose their version
 * preconditions. Serialization is the point, not a tuning knob.
 */
export declare const ZOTERO_MAX_WRITE_INFLIGHT_REQUESTS = 1;
/**
 * The Local API's hard cap on objects per write batch (`MAX_WRITE_OBJECTS`,
 * `server_localAPI.js:95` at Zotero 10.0.2). The write tools enforce the same
 * number at runtime (`assertWriteList` / `assertAddRemoveSelection`, because
 * the bound is configurable and therefore cannot ride the static schemas),
 * and the write domain refuses a longer batch before the network, so a 413
 * from Zotero can only mean protocol drift.
 */
export declare const ZOTERO_WRITE_OBJECT_BATCH = 50;
/**
 * How many paraphrases a ranking call may carry alongside its own query.
 *
 * The bound belongs to the tools' contract, not a component's settings: both
 * `zotero_retrieve` and `scholarly_read` accept paraphrases, and the lexical
 * ranker scores them too. Each additional paraphrase adds one full scoring pass
 * over the same passage corpus. The limit is four, one per synonym set.
 */
export declare const ZOTERO_MAX_QUERY_VARIANTS = 4;
export declare const ZOTERO_MAX_QUERY_CHARS = 2000;
/**
 * The reciprocal-rank constant both fusion sites share: scholarly result
 * fusion and evidence-passage ranking. Equal weights across routes; changing
 * one site without the other would make two result lists of different
 * provenance combine by different rules.
 */
export declare const ZOTERO_RRF_K = 60;
/**
 * The default full-text chunk boundaries `zotero_retrieve` ranks over, shared
 * with `scholarly_read query=` so both tools describe one paper with the same
 * passage boundaries. The core's config schema defaults to these and the
 * scholarly component falls back to them when the local Zotero component is
 * not composed; a settings edit moves both tools together.
 */
export declare const ZOTERO_FULLTEXT_CHUNK_WORDS = 200;
export declare const ZOTERO_MAX_EVIDENCE_CHARS = 6000;
/**
 * Default characters per `zotero_retrieve` fulltext window. One window plus its
 * JSON envelope stays under the default inline delivery budget (65536 bytes /
 * 4000 tokens). Changing the window or delivery budget can select file delivery.
 * Request successive windows with `nextStart` and the previous window's
 * `continuation` token.
 */
export declare const ZOTERO_FULLTEXT_WINDOW_CHARS = 12000;
/**
 * The write-response header carrying the library version a write advanced
 * to (`Last-Modified-Version`). Zotero stamps written objects with that same
 * library version, so it doubles as the written object's version.
 */
export declare const ZOTERO_LIBRARY_VERSION_HEADER = "last-modified-version";
/**
 * The personal-library write tools. One authoritative list for the capability
 * surface, the model-facing policy, the shell-write detector's audit copy,
 * and the subagent write policy. Adding or renaming a write tool must update
 * this list and every consumer.
 */
export declare const ZOTERO_WRITE_TOOL_NAMES: readonly ['zotero_create_note', 'zotero_update_note', 'zotero_update_item_tags', 'zotero_update_item_collections', 'zotero_batch_items', 'zotero_create_collection', 'zotero_update_collection', 'zotero_delete_collection', 'zotero_create_item', 'zotero_update_item', 'zotero_restore_items', 'zotero_create_saved_search', 'zotero_update_saved_search', 'zotero_delete_saved_search', 'zotero_delete_library_tags'];
/**
 * The enrichment component's parsed-Markdown search tool. EnrichmentService
 * registers it, and the model policy admits it alongside the core read tools,
 * so it is deliberately kept out of `ZOTERO_READ_TOOL_NAMES`.
 */
export declare const PARSED_SEARCH_TOOL = "zotero_search_parsed";
/**
 * The nine read tools, in ZoteroService registration order (export and
 * zotero_changes register unconditionally; only their run_in_background
 * parameter waits on the jobs service).
 */
export declare const ZOTERO_READ_TOOL_NAMES: readonly ['zotero_search', 'zotero_get', 'zotero_get_batch', 'zotero_match_references', 'zotero_retrieve', 'zotero_browse', 'zotero_export', 'zotero_changes', 'zotero_research'];
/** Every tool the plugin can register, reads and writes together. */
export declare const ZOTERO_TOOL_NAMES: readonly ["zotero_search", "zotero_get", "zotero_get_batch", "zotero_match_references", "zotero_retrieve", "zotero_browse", "zotero_export", "zotero_changes", "zotero_research", "zotero_create_note", "zotero_update_note", "zotero_update_item_tags", "zotero_update_item_collections", "zotero_batch_items", "zotero_create_collection", "zotero_update_collection", "zotero_delete_collection", "zotero_create_item", "zotero_update_item", "zotero_restore_items", "zotero_create_saved_search", "zotero_update_saved_search", "zotero_delete_saved_search", "zotero_delete_library_tags"];
/**
 * The scholarly component's local-write entry, shared by the tool registration
 * and the core policy. It reaches the personal library through the same
 * `ctx.zotero` gate as the core write tools, so the core policy counts it as a
 * write surface even when a step admits no `ZOTERO_WRITE_TOOL_NAMES` member.
 */
export declare const SCHOLARLY_SAVE_TOOL_NAME = "scholarly_save_to_zotero";
/** Every model-tool entry that can mutate the personal library, across components. */
export declare const LIBRARY_WRITE_TOOL_NAMES: readonly ["zotero_create_note", "zotero_update_note", "zotero_update_item_tags", "zotero_update_item_collections", "zotero_batch_items", "zotero_create_collection", "zotero_update_collection", "zotero_delete_collection", "zotero_create_item", "zotero_update_item", "zotero_restore_items", "zotero_create_saved_search", "zotero_update_saved_search", "zotero_delete_saved_search", "zotero_delete_library_tags", "scholarly_save_to_zotero"];
/**
 * The Local API path that exists only to issue write keys. The write
 * transport joins it onto `/api/`; the shell-write detector matches the same
 * spelling in command text so both sides recognize one endpoint.
 */
export declare const ZOTERO_AUTHORIZE_PATH = "local/authorize";
/**
 * Item types `zotero_create_item` may create (closed whitelist).
 * Runtime constant kept here to preserve `types.ts` as types-only.
 */
export declare const ZOTERO_CREATABLE_ITEM_TYPES: readonly ['webpage', 'journalArticle', 'book', 'conferencePaper', 'report', 'thesis', 'document', 'preprint'];
/**
 * Scalar fields `zotero_update_item` may set (closed set).
 * Runtime constant kept here to preserve `types.ts` as types-only.
 */
export declare const ZOTERO_UPDATABLE_ITEM_FIELDS: readonly ['title', 'date', 'url', 'doi', 'abstractNote', 'publicationTitle', 'extra'];
export declare const ZOTERO_UPDATABLE_ANNOTATION_FIELDS: readonly ['annotationComment', 'annotationColor', 'annotationPageLabel', 'annotationType'];
/**
 * Default byte ceiling for one response body, shared by both transports.
 *
 * The local Zotero API and the scholarly hosts bound bodies for the same
 * reason (a hostile or misconfigured endpoint must not decide how much memory
 * one request takes), so they read one number: two bounds would drift and the
 * larger one would silently become the real policy.
 */
export declare const DEFAULT_MAX_RESPONSE_BYTES: number;
/** Identifies a bounded durable receipt in standard tool-result text. */
export declare const RESULT_RECEIPT_PREFIX = "Zotero persisted result: ";
/** Bound the source HTML carried to the Reader from a single note. */
export declare const ZOTERO_READER_NOTE_HTML_CHARS = 256000;
export declare const ZOTERO_READER_NOTE_TEXT_CHARS = 16000;
export declare const ZOTERO_READER_NOTE_EDIT_RUNS = 64;
export declare const ZOTERO_READER_NOTE_FORMATS: readonly ['strong', 'em', 'u', 's', 'mark', 'sub', 'sup', 'code'];
export declare const ZOTERO_READER_TRANSLATION_LANGUAGES: readonly ['en', 'zh', 'zh-Hant', 'de', 'es', 'fr', 'it', 'ja', 'ko', 'pt', 'ru'];
export declare const ZOTERO_READER_TRANSLATION_SOURCE_CHARS = 8000;
export declare const ZOTERO_READER_TRANSLATION_RESULT_CHARS = 32000;
/** Reference context sent beside a Markdown chunk; it is never translated. */
export declare const ZOTERO_READER_TRANSLATION_CONTEXT_CHARS = 2000;
export declare const ZOTERO_READER_HISTORY_DEFAULT_LIMIT = 50;
export declare const ZOTERO_READER_HISTORY_PERSIST_DEFAULT = true;
/** New annotations start in Zotero's yellow, the palette's first preset. */
export declare const ZOTERO_READER_ANNOTATION_COLOR_DEFAULT = "#ffd400";
/** Initial fit mode for a PDF the Reader has no saved position for. */
export declare const ZOTERO_READER_FIT_MODE_DEFAULT = "width";
/** Initial panel arrangement for a PDF the Reader has no saved position for. */
export declare const ZOTERO_READER_PANEL_DEFAULT = "none";
/** Pixel-scale cap for a captured PDF region. */
export declare const ZOTERO_READER_CAPTURE_SCALE_DEFAULT = 2;
//# sourceMappingURL=constants.d.ts.map