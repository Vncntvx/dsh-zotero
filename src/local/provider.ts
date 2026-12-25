/**
 * The `local` provider facade: the Zotero Local API seam implementing
 * {@link ZoteroProvider}. Capabilities are declared only for what this
 * provider implements, so a capability gate can never route work into a
 * method that does not exist. Every domain pipeline lives beside it in
 * `local/*-domain.ts`; this class owns the wiring: the HTTP client, the
 * projected limits, and the scope directory whose caches rebuild with the
 * provider on every settings commit.
 *
 * Request-driven by design: loading never touches Zotero, and the only
 * health check is `status()`. Search semantics follow the Local API's
 * documented behavior (server-side paging over `/items/top`, client-side
 * scope-name resolution, literal tag escaping); first-page note-body
 * matches ride in `supplemental`, never inside the paged totals. The
 * provider keeps its limit projection live, so a limit-only settings edit
 * does not rebuild its transport or discard its scope caches.
 */

import { LRUCache } from 'lru-cache'
import { ConcurrencyGate } from '../concurrency.js'
import { readCollectionPath } from './collection-path.js'
import type {
  ZoteroBatchPdfView,
  ZoteroCollectionPathRequestView,
  ZoteroCollectionPathResultView,
} from '../contract.js'

import {
  LOCAL_PROVIDER_ID,
  ZOTERO_API_VERSION_HEADER,
  ZOTERO_LIBRARY_VERSION_HEADER,
  ZOTERO_SCHEMA_VERSION_HEADER,
  ZOTERO_VERSION_HEADER,
} from '../constants.js'
import { assertServedObjectKey, serverIdFromHeaders } from './identity.js'
import { refStringFor, libraryPrefix, parseSupportedRef, PERSONAL_LIBRARY } from '../refs.js'
import { listingRevision, readAllPages } from './pagination.js'
import { numericHeader } from './wire.js'
import { asRecord, asString } from '../json.js'
import { parentKeyOf, truncateText } from '../normalize-context.js'
import { normalizeSearchItem, parsedYearOf } from '../normalize-search.js'
import { formatCreatorsList } from '../creators.js'
import { fetchItemKeyBatches, ItemBatchVersionDriftError } from './item-batch.js'
import { fulltextIdentityOf, parsedFulltextIdentities } from './fulltext-identity.js'
import { ZOTERO_DIAGNOSIS_OK } from '../contract.js'
import { errorChain } from '@deepseek-ai/dsh-llm'
import {
  ZoteroError,
  ZOTERO_CAPABILITY_UNAVAILABLE,
  ZOTERO_PROVIDER_UNAVAILABLE,
} from '../errors.js'
import { resolveCollectionsMixed, ScopeDirectory } from './scope-directory.js'
import type { DiagnosticSink } from '../diagnostics.js'
import type { FulltextEnhancer } from './fulltext-enhancer.js'
import { createBm25EvidenceRanker, type EvidenceRanker } from './evidence-ranker.js'
import type { ZoteroHttpClient } from '../http-client.js'
import type { LocalApiLimits } from './limits.js'
import { runSearch } from './search-domain.js'
import { createSearchIndexCaches, type SearchIndexCaches } from './search-index.js'
import { getItem as getItemDomain, getChildPage as getChildPageDomain } from './detail.js'
import { getBatch as getBatchDomain } from './get-batch-domain.js'
import { matchReferences as matchReferencesDomain } from './match-references-domain.js'
import { pdfCandidates } from './pdf-candidates.js'
import type { NamedAmbiguityTarget } from '../ambiguity.js'
import { retrieve as retrieveDomain } from './retrieve.js'
import { getAttachmentLocation as attachmentLocationDomain } from './attachment-location.js'
import { createWslMountsMemo } from './path-resolution.js'
import {
  exportItems as exportItemsDomain,
  exportText as exportTextDomain,
} from './export-domain.js'
import { changes as changesDomain } from './changes-domain.js'
import { discoverLibraries, runBrowse } from './browse-domain.js'
import { ItemSchemaDirectory } from './item-schema-directory.js'
import type { WriteDomainDeps } from './write-deps.js'
import {
  createAnnotations as createAnnotationsDomain,
  deleteAnnotation as deleteAnnotationDomain,
} from './write-annotations.js'
import type {
  ZoteroCreateAnnotationsRequest,
  ZoteroCreateAnnotationsResult,
  ZoteroDeleteAnnotationRequest,
  ZoteroDeleteAnnotationResult,
} from '../types.js'
import {
  createItem as createItemDomain,
  updateItem as updateItemDomain,
  writeCapabilityUnavailableMessage,
} from './write-domain.js'
import {
  deleteLibraryTags as deleteLibraryTagsDomain,
  restoreItems as restoreItemsDomain,
} from './write-library-maintenance.js'
import {
  createNote as createNoteDomain,
  updateNote as updateNoteDomain,
  modifyNote as modifyNoteDomain,
} from './write-notes.js'
import {
  updateItemCollections as updateItemCollectionsDomain,
  updateItemTags as updateItemTagsDomain,
} from './write-item-lists.js'
import { batchItems as batchItemsDomain } from './write-batch.js'
import { preflightWrite as preflightWriteDomain } from './write-preflight.js'
import type { ZoteroWritePreflight, ZoteroWritePreflightResult } from '../types.js'
import type { SupportedLocalLibrary } from '../types.js'
import {
  createCollection as createCollectionDomain,
  deleteCollection as deleteCollectionDomain,
  updateCollection as updateCollectionDomain,
} from './write-collections.js'
import {
  createSavedSearch as createSavedSearchDomain,
  updateSavedSearch as updateSavedSearchDomain,
  deleteSavedSearch as deleteSavedSearchDomain,
} from './write-saved-searches.js'
import type { WriteAuthorizer } from '../write-auth.js'
import type { ZoteroWriteHttpClient } from '../write-http.js'
import type {
  ZoteroAttachmentLocation,
  ZoteroBrowseRequest,
  ZoteroBrowseResult,
  ZoteroCapability,
  ZoteroChangesRequest,
  ZoteroChangesResult,
  ZoteroChildPage,
  ZoteroChildPageRequest,
  ZoteroCreateCollectionCommittedOutcome,
  ZoteroCreateCollectionRequest,
  ZoteroCreateItemCommittedOutcome,
  ZoteroCreateItemRequest,
  ZoteroCreateNoteRequest,
  ZoteroCreateNoteCommittedOutcome,
  ZoteroDeleteCollectionRequest,
  ZoteroDeleteCollectionOutcome,
  ZoteroDeleteLibraryTagsRequest,
  ZoteroDeleteLibraryTagsOutcome,
  ZoteroBatchItemsRequest,
  ZoteroBatchItemsResult,
  ZoteroExportRequest,
  ZoteroExportResult,
  ZoteroExportTextResult,
  ZoteroGetRequest,
  ZoteroGetBatchRequest,
  ZoteroGetBatchResult,
  ZoteroMatchReferencesRequest,
  ZoteroMatchReferencesResult,
  ZoteroItemDetail,
  ZoteroObjectRef,
  ZoteroProgressEvent,
  ZoteroProvider,
  ZoteroEvidenceRetrieveRequest,
  ZoteroEvidenceRetrieveResult,
  ZoteroFulltextRetrieveRequest,
  ZoteroFulltextRetrieveResult,
  ZoteroRetrieveRequest,
  ZoteroRetrieveResult,
  ZoteroSearchOptions,
  ZoteroSearchItem,
  ZoteroSearchRequest,
  ZoteroSearchResult,
  ZoteroStatus,
  ZoteroUpdateItemCollectionsRequest,
  ZoteroUpdateItemCollectionsOutcome,
  ZoteroUpdateItemRequest,
  ZoteroUpdateItemOutcome,
  ZoteroUpdateItemTagsRequest,
  ZoteroUpdateItemTagsOutcome,
  ZoteroUpdateNoteRequest,
  ZoteroModifyNoteRequest,
  ZoteroUpdateNoteOutcome,
  ZoteroUpdateCollectionRequest,
  ZoteroUpdateCollectionOutcome,
  ZoteroRestoreItemsRequest,
  ZoteroRestoreItemsResult,
  ZoteroCreateSavedSearchRequest,
  ZoteroUpdateSavedSearchOutcome,
  ZoteroSavedSearchResult,
  ZoteroWriteCommittedUnverified,
  ZoteroUpdateSavedSearchRequest,
  ZoteroDeleteSavedSearchRequest,
  ZoteroDeleteSavedSearchOutcome,
} from '../types.js'

/** Everything one provider instance needs, named so a swap cannot mis-wire two facts. */
interface LocalApiProviderOptions {
  readonly searchCacheRoot?: string
  readonly client: ZoteroHttpClient
  readonly limits: () => LocalApiLimits
  readonly writer?: ZoteroWriteHttpClient
  readonly authorizer?: WriteAuthorizer
  readonly sink?: DiagnosticSink
  readonly fulltextEnhancer?: () => FulltextEnhancer | undefined
  readonly evidenceRanker?: () => EvidenceRanker
  /**
   * The stored-grant fact when no authorizer exists (writes disabled). The
   * authorizer wins while it exists: it also knows this process's in-memory
   * key, which a credential read cannot see.
   */
  readonly readGrant?: (serverId: string) => Promise<boolean>
}

export class LocalApiProvider implements ZoteroProvider {
  readonly id = LOCAL_PROVIDER_ID
  readonly capabilities: ReadonlySet<ZoteroCapability>

  private readonly client: ZoteroHttpClient
  private readonly writer?: ZoteroWriteHttpClient
  private readonly authorizer?: WriteAuthorizer
  private readonly readGrant?: (serverId: string) => Promise<boolean>
  private readonly directory: ScopeDirectory
  private readonly itemSchema: ItemSchemaDirectory
  private readonly getLimits: () => LocalApiLimits
  private readonly searchCaches: SearchIndexCaches
  private readonly parsedMembership = new LRUCache<
    string,
    Awaited<ReturnType<typeof parsedFulltextIdentities>>
  >({
    max: 4,
    maxSize: 16 * 1024 * 1024,
    sizeCalculation: ({ entries }, key) =>
      2 * (key.length + JSON.stringify([...entries]).length) + 512 * entries.size,
  })
  /** One memoized WSL mount-table read per provider instance. */
  private readonly wslMounts = createWslMountsMemo()
  private readonly sink: DiagnosticSink | undefined
  private readonly getFulltextEnhancer: () => FulltextEnhancer | undefined
  private readonly getEvidenceRanker: () => EvidenceRanker
  private readonly bm25: ReturnType<typeof createBm25EvidenceRanker>
  private readonly pdfReadGate = new ConcurrencyGate(2)

  constructor(options: LocalApiProviderOptions) {
    this.client = options.client
    this.writer = options.writer
    this.authorizer = options.authorizer
    this.readGrant = options.readGrant
    this.getLimits = options.limits
    this.searchCaches = createSearchIndexCaches(options.searchCacheRoot)
    this.sink = options.sink
    this.getFulltextEnhancer = options.fulltextEnhancer ?? (() => undefined)
    this.bm25 = createBm25EvidenceRanker()
    this.getEvidenceRanker = options.evidenceRanker ?? (() => this.bm25)
    // The directory owns the scope-listing and breadcrumb caches. It reads the
    // TTL and the fan-out bound through the live limits, so a settings edit
    // changes how long an existing cache entry is trusted (and how wide a
    // collection-resolution fan-out may run) instead of rebuilding this
    // provider (and with it the HTTP client, the write client and the
    // authorizer's grants).
    this.directory = new ScopeDirectory(
      this.client,
      () => this.getLimits().scopeListingTtlMs,
      () => this.getLimits().graphConcurrency,
      this.sink,
    )
    this.itemSchema = new ItemSchemaDirectory(this.client)
    // `write` is declared only when the write collaborators are wired: a
    // capability without its method would be a gate that routes into
    // nothing.
    this.capabilities = new Set<ZoteroCapability>([
      'metadata',
      'search',
      'attachments',
      'citation',
      'browse',
      'retrieve',
      'changes',
      ...(this.writer !== undefined && this.authorizer !== undefined ? (['write'] as const) : []),
    ])
  }

  /** One deps bundle per call keeps every domain signature explicit. */
  private deps(): {
    client: ZoteroHttpClient
    limits: LocalApiLimits
    searchCaches: SearchIndexCaches
    sink: DiagnosticSink | undefined
    enhancer: FulltextEnhancer | undefined
    ranker: EvidenceRanker
  } {
    return {
      client: this.client,
      limits: this.getLimits(),
      searchCaches: this.searchCaches,
      sink: this.sink,
      // Read live per call: mounting or unmounting the enrichment row changes the
      // enhancer without rebuilding this provider.
      enhancer: this.getFulltextEnhancer(),
      // Same live read for the ranking strategy: the enrichment row swaps the
      // hybrid ranker in and out without a rebuild, and the core's own ranker is
      // the value while the row is absent.
      ranker: this.getEvidenceRanker(),
    }
  }

  /**
   * The write collaborators, asserted: the service only reaches the write
   * methods through the `write` capability gate, which this provider declares
   * exactly when both collaborators exist, so this assertion guards direct
   * provider callers, not the service path. Collection and saved-search
   * writes invalidate their scope-directory listings through injected callbacks.
   */
  private writeDeps(): WriteDomainDeps {
    if (this.writer === undefined || this.authorizer === undefined) {
      throw new ZoteroError(
        writeCapabilityUnavailableMessage(this.id),
        ZOTERO_CAPABILITY_UNAVAILABLE,
      )
    }
    return {
      client: this.client,
      writer: this.writer,
      authorizer: this.authorizer,
      resolveCollection: (refOrName, signal) =>
        this.resolveCollections([refOrName], signal).then((refs) => refs[0]!),
      resolveCollections: (inputs, signal) => this.resolveCollections(inputs, signal),
      itemTypeFields: (itemType, signal) => this.itemSchema.getWritableItemFields(itemType, signal),
      onCollectionsChanged: () => this.directory.invalidate(PERSONAL_LIBRARY, 'collections'),
      onSavedSearchesChanged: () => this.directory.invalidate(PERSONAL_LIBRARY, 'searches'),
    }
  }

  /**
   * Resolve a mixed batch of collection refs and exact names, preserving
   * input order. The partition/ref-listing/name-resolution orchestration
   * lives once in `scope-directory.resolveCollectionsMixed`.
   */
  private resolveCollections(
    inputs: readonly string[],
    signal?: AbortSignal,
  ): Promise<ZoteroObjectRef[]> {
    return resolveCollectionsMixed(
      this.directory,
      inputs,
      PERSONAL_LIBRARY,
      signal,
      this.client.serverId,
    )
  }

  /**
   * Probe `GET /api/` and report connectivity plus the instance identity
   * headers. Health checks live here, not on every tool call. An explicit
   * caller abort propagates instead of folding into `connected: false`, so a
   * cancel is never mistaken for a connectivity problem.
   */
  async status(signal?: AbortSignal): Promise<ZoteroStatus> {
    try {
      const { headers } = await this.client.get('', undefined, { signal })
      const serverId = serverIdFromHeaders(headers)
      // The write block rides whenever the capability is on or a grant is
      // stored. The second half is wider than the write capability: with writes
      // disabled there is no authorizer (and so no write transport), but a
      // grant the user granted earlier stays stored, and the settings row must
      // be able to see it in order to revoke it. When neither holds, the block
      // is absent: no capability and nothing to revoke.
      const authorizer = this.authorizer
      const grantReader =
        authorizer !== undefined
          ? (id: string): Promise<boolean> => authorizer.hasGrant(id)
          : this.readGrant
      const enabled = this.capabilities.has('write')
      const authorized = grantReader === undefined ? false : await grantReader(serverId ?? '')
      const write = enabled || authorized ? { enabled, authorized } : undefined
      return {
        providerId: this.id,
        // The authority this provider dialled, reported whether or not the
        // probe answered: when it did not, the address is what the user needs.
        endpoint: this.client.endpoint,
        connected: true,
        apiVersion: headers.get(ZOTERO_API_VERSION_HEADER) ?? undefined,
        serverId,
        schemaVersion: headers.get(ZOTERO_SCHEMA_VERSION_HEADER) ?? undefined,
        zoteroVersion: headers.get(ZOTERO_VERSION_HEADER) ?? undefined,
        ...(write !== undefined ? { write } : {}),
        diagnosis: ZOTERO_DIAGNOSIS_OK,
      }
    } catch (error) {
      if (signal?.aborted) throw error
      // The code rides along in the diagnosis string so the model (and the
      // settings card) can route on it; routing still matches on the code,
      // never by parsing the message. Non-domain failures render their full
      // cause chain so a wrapped transport error is not reduced to its top
      // message.
      const diagnosis =
        error instanceof ZoteroError ? `${error.code}: ${error.message}` : errorChain(error)
      return {
        providerId: this.id,
        // The address that did not answer is exactly the fact a user needs to
        // check next, so the endpoint rides the failure arm too.
        endpoint: this.client.endpoint,
        connected: false,
        diagnosis,
      }
    }
  }

  /**
   * Discover candidates; the provider resolves scopes and serves the compact
   * records. The domain logic lives in `local/search-domain`; this method is
   * the provider seam that carries the client/limits/directory wiring.
   */
  async search(
    request: ZoteroSearchRequest,
    signal: AbortSignal | undefined,
    options: ZoteroSearchOptions,
  ): Promise<ZoteroSearchResult> {
    return runSearch(this.deps(), this.directory, request, signal, options)
  }

  /**
   * Diff the library against a local transaction version. The domain logic
   * lives in `local/changes-domain`; this is the seam.
   */
  async changes(
    request: ZoteroChangesRequest,
    signal?: AbortSignal,
    onProgress?: (progress: ZoteroProgressEvent) => void,
  ): Promise<ZoteroChangesResult> {
    return changesDomain(this.deps(), request, signal, onProgress)
  }

  /**
   * Read one item's metadata plus optionally requested child content. The
   * domain logic lives in `local/detail`; this is the provider seam.
   */
  async getItem(request: ZoteroGetRequest, signal?: AbortSignal): Promise<ZoteroItemDetail> {
    return getItemDomain(this.deps(), this.directory, request, signal)
  }

  async parsedSearchAuthority(
    library: SupportedLocalLibrary,
    collectionKey: string | undefined,
    expected: string | undefined,
    signal: AbortSignal,
  ): Promise<string> {
    const path =
      libraryPrefix(library) +
      (collectionKey === undefined ? '/collections' : `/collections/${collectionKey}`)
    const { headers } = await this.client.get(
      path,
      collectionKey === undefined ? new URLSearchParams({ limit: '1' }) : undefined,
      { signal, serverId: expected, sendServerId: false },
    )
    const serverId = serverIdFromHeaders(headers)
    if (serverId === undefined || (expected !== undefined && serverId !== expected))
      throw new ZoteroError(
        'Parsed library search requires the same identified Zotero database throughout the read.',
        ZOTERO_PROVIDER_UNAVAILABLE,
      )
    return serverId
  }

  async parsedSearchAttachment(ref: string, signal: AbortSignal) {
    return await fulltextIdentityOf(this.client, ref, signal, true)
  }

  async parsedSearchAttachments(
    library: SupportedLocalLibrary,
    refs: readonly string[],
    serverId: string,
    signal: AbortSignal,
    reuseMembership = false,
  ) {
    const key =
      reuseMembership && refs.length > 0
        ? JSON.stringify([library.type, library.id, serverId, refs])
        : undefined
    const matchesRevision = async (version: number): Promise<boolean> => {
      const revision = await listingRevision(
        this.client,
        `${libraryPrefix(library)}/items`,
        new URLSearchParams(),
        serverId,
        signal,
      )
      signal.throwIfAborted()
      return revision.serverId === serverId && revision.libraryVersion === version
    }
    let snapshot = key === undefined ? undefined : this.parsedMembership.get(key)
    if (
      snapshot?.libraryVersion === undefined ||
      !(await matchesRevision(snapshot.libraryVersion))
    ) {
      snapshot = await parsedFulltextIdentities(this.deps(), library, refs, serverId, signal)
      signal.throwIfAborted()
      if (key !== undefined && snapshot.libraryVersion !== undefined)
        this.parsedMembership.set(key, snapshot)
    }
    const { libraryVersion } = snapshot
    return {
      ...snapshot,
      verify: async () => {
        if (libraryVersion !== undefined && !(await matchesRevision(libraryVersion)))
          throw new ItemBatchVersionDriftError('parsed search membership')
      },
    }
  }

  /** Enumerate PDFs and their parent metadata in one versioned library snapshot. */
  async parsePdfCatalog(
    library: SupportedLocalLibrary,
    signal: AbortSignal,
  ): Promise<ZoteroBatchPdfView[]> {
    const serverId = await this.parsedSearchAuthority(library, undefined, undefined, signal)
    const rows = new Map<string, { title: string; filename: string; parentKey?: string }>()
    const parentCounts = new Map<string, number>()
    let listingVersion: number | undefined
    const what = { body: 'PDF attachment listing', page: 'PDF attachment listing' }
    await readAllPages(
      this.client,
      `${libraryPrefix(library)}/items`,
      { itemType: 'attachment', sort: 'dateAdded', direction: 'asc' },
      serverId,
      signal,
      what,
      undefined,
      (page, headers) => {
        listingVersion = numericHeader(headers, ZOTERO_LIBRARY_VERSION_HEADER)
        if (serverIdFromHeaders(headers) !== serverId || listingVersion === undefined)
          throw new ZoteroError(
            'The Zotero PDF listing has no stable database identity or library version.',
            ZOTERO_PROVIDER_UNAVAILABLE,
          )
        for (const row of page) {
          const item = asRecord(row)
          const data = asRecord(item?.data)
          if (data?.deleted || data?.itemType !== 'attachment') continue
          if (asString(data.contentType)?.split(';')[0]?.trim().toLowerCase() !== 'application/pdf')
            continue
          const key = asString(item?.key)
          if (key === undefined || !/^[A-Z0-9]{8}$/.test(key))
            throw new ZoteroError(
              'Zotero returned a PDF without a valid key.',
              ZOTERO_PROVIDER_UNAVAILABLE,
            )
          const ref = refStringFor(library, 'attachment', key, serverId)
          if (rows.has(ref))
            throw new ZoteroError(
              'The Zotero PDF listing changed during paging.',
              ZOTERO_PROVIDER_UNAVAILABLE,
            )
          const filename = asString(data.filename)?.trim()
          const title = asString(data.title)?.trim() || filename || key
          const parentKey = parentKeyOf(data)
          rows.set(ref, { title, filename: filename || title, parentKey })
          if (parentKey !== undefined)
            parentCounts.set(parentKey, (parentCounts.get(parentKey) ?? 0) + 1)
        }
      },
    )
    const parents = await fetchItemKeyBatches(
      { client: this.client, limits: this.getLimits() },
      library,
      [...parentCounts.keys()],
      {
        serverId,
        signal,
        requiredLibraryVersion: listingVersion,
        what: 'PDF parent metadata',
        onMissingKey: 'throw',
        mapRow: (row, key) => {
          const data = asRecord(asRecord(row)?.data)
          if (!parentCounts.has(key) || data?.deleted) return undefined
          const item = normalizeSearchItem(row, { library, serverId })
          const authors = item.authors?.length
            ? formatCreatorsList(item.authors.map((name) => ({ name })))
            : item.creatorSummary
          return {
            title: item.title.trim(),
            authors: authors.trim(),
            venue: item.venue?.trim(),
            year: item.year ?? parsedYearOf(asString(data?.date)?.trim()),
          }
        },
      },
    )
    await this.parsedSearchAuthority(library, undefined, serverId, signal)
    const clip = (value: string) => truncateText(value, 512).text
    return [...rows].map(([ref, { title, filename, parentKey }]) => {
      const parent = parentKey === undefined ? undefined : parents.byKey.get(parentKey)
      return {
        ref,
        title: clip(parent?.title || title),
        ...(parent?.authors && { authors: clip(parent.authors) }),
        ...(parent?.venue && { venue: clip(parent.venue) }),
        ...(parent?.year !== undefined && { year: parent.year }),
        ...(parent?.title &&
          parentKey !== undefined &&
          (parentCounts.get(parentKey) ?? 0) > 1 && { fileLabel: clip(filename) }),
      }
    })
  }

  async parsePdfLibraries(signal: AbortSignal) {
    return (await discoverLibraries(this.client, signal)).items
  }

  async getBatch(
    request: ZoteroGetBatchRequest,
    signal?: AbortSignal,
  ): Promise<ZoteroGetBatchResult> {
    const limits = this.getLimits()
    return getBatchDomain(
      (item, itemSignal) => this.getItem(item, itemSignal),
      request,
      signal,
      Math.max(1, Math.min(limits.graphConcurrency, limits.maxInFlightRequests - 1)),
    )
  }

  async matchReferences(
    request: ZoteroMatchReferencesRequest,
    signal?: AbortSignal,
    complete = false,
  ): Promise<ZoteroMatchReferencesResult> {
    return matchReferencesDomain(
      {
        ...this.deps(),
        search: (searchRequest, searchSignal) =>
          this.search(searchRequest, searchSignal, { includeSupplemental: false }),
      },
      request,
      signal,
      complete,
    )
  }

  namedCandidates(target: NamedAmbiguityTarget, signal: AbortSignal) {
    return this.directory.namedCandidates(target, signal)
  }

  pdfCandidates(parent: string, signal: AbortSignal, selected?: string) {
    return pdfCandidates(
      {
        client: this.client,
        pathResolution: { wslMounts: this.wslMounts },
        concurrency: Math.min(2, this.getLimits().graphConcurrency),
        enhancer: this.getFulltextEnhancer(),
        pdfReadGate: this.pdfReadGate,
      },
      parent,
      signal,
      selected,
    )
  }

  /** Fresh identity evidence for a selection, independent of the search snapshots. */
  async referenceSelection(
    ref: string,
    signal: AbortSignal,
  ): Promise<ZoteroSearchItem | undefined> {
    const { key, serverId } = parseSupportedRef(ref, ['item'])
    const { json, headers } = await this.client.getJson<unknown>(
      `${libraryPrefix(PERSONAL_LIBRARY)}/items/${key}`,
      undefined,
      { serverId, signal },
    )
    assertServedObjectKey(json, key, 'reference candidate')
    const data = asRecord(asRecord(json)?.data)
    if (
      data === undefined ||
      data.deleted === true ||
      data.deleted === 1 ||
      ['attachment', 'note', 'annotation'].includes(String(data.itemType))
    )
      return undefined
    return normalizeSearchItem(json, {
      library: PERSONAL_LIBRARY,
      serverId: serverIdFromHeaders(headers),
    })
  }

  /** One paged child listing; the domain owns the ref/window/cap rules. */
  async getChildPage(
    request: ZoteroChildPageRequest,
    signal?: AbortSignal,
  ): Promise<ZoteroChildPage> {
    return getChildPageDomain(this.deps(), request, signal)
  }

  /**
   * Resolve an item or attachment ref to a usable location. The domain
   * logic lives in `local/attachment-location`; this is the seam.
   */
  async getAttachmentLocation(
    ref: ZoteroObjectRef,
    signal?: AbortSignal,
  ): Promise<ZoteroAttachmentLocation> {
    return attachmentLocationDomain(
      { ...this.deps(), pathResolution: { wslMounts: this.wslMounts } },
      ref,
      signal,
    )
  }

  /**
   * Gather ranked evidence passages for one item across the requested
   * sources, or read one document (bounded by maxFulltextChars) in windows under `mode:"fulltext"`.
   * The spill sink, when present, is offered to the fulltext-mode read so a
   * long document can be persisted under one handle.
   */
  retrieve(
    request: ZoteroEvidenceRetrieveRequest,
    signal?: AbortSignal,
  ): Promise<ZoteroEvidenceRetrieveResult>
  retrieve(
    request: ZoteroFulltextRetrieveRequest,
    signal?: AbortSignal,
    spill?: import('../fulltext-spill.js').FulltextSpillSink,
    snapshot?: import('./fulltext-snapshots.js').FulltextSnapshotAccess,
  ): Promise<ZoteroFulltextRetrieveResult>
  async retrieve(
    request: ZoteroRetrieveRequest,
    signal?: AbortSignal,
    spill?: import('../fulltext-spill.js').FulltextSpillSink,
    snapshot?: import('./fulltext-snapshots.js').FulltextSnapshotAccess,
  ): Promise<ZoteroRetrieveResult> {
    const deps = this.deps()
    return retrieveDomain(
      {
        ...deps,
        ...(spill === undefined ? {} : { spill }),
        ...(snapshot === undefined ? {} : { snapshot }),
      },
      request,
      signal,
    )
  }

  /** Retrieve evidence from Zotero alone, leaving parsed artifacts to the passage index. */
  retrieveLocalEvidence(
    request: ZoteroEvidenceRetrieveRequest,
    signal: AbortSignal,
  ): Promise<ZoteroEvidenceRetrieveResult> {
    return retrieveDomain(
      { ...this.deps(), enhancer: undefined, ranker: this.bm25 },
      request,
      signal,
    )
  }

  /**
   * Export citations or formatted output for the requested items. The
   * domain logic lives in `local/export-domain`; this is the seam.
   */
  async export(
    request: ZoteroExportRequest,
    signal?: AbortSignal,
    onProgress?: (progress: ZoteroProgressEvent) => void,
  ): Promise<ZoteroExportResult> {
    return exportItemsDomain(this.deps(), request, signal, onProgress)
  }

  /**
   * Export rendered text/citations for the requested items, without the
   * tool-side per-document itemization. The domain logic lives in
   * `local/export-domain`; this is the seam the library panel's endpoint uses.
   */
  async exportText(
    request: ZoteroExportRequest,
    signal?: AbortSignal,
    onProgress?: (progress: ZoteroProgressEvent) => void,
  ): Promise<ZoteroExportTextResult> {
    return exportTextDomain(this.deps(), request, signal, onProgress)
  }

  /**
   * Read one collection's exact parent chain, fresh, under the caller's
   * library version. The path domain lives in `local/collection-path`; this
   * is the seam, and it rides the `browse` capability.
   */
  async collectionPath(
    request: ZoteroCollectionPathRequestView,
    signal?: AbortSignal,
  ): Promise<ZoteroCollectionPathResultView> {
    return readCollectionPath(this.deps().client, request, signal)
  }

  /**
   * Discover libraries, collections, saved searches, tags, item types, and
   * metadata fields. The domain logic lives in `local/browse-domain`; this
   * is the seam.
   */
  async browse(request: ZoteroBrowseRequest, signal?: AbortSignal): Promise<ZoteroBrowseResult> {
    return runBrowse(this.deps(), this.directory, this.itemSchema, request, signal)
  }

  /**
   * Create a research note (standalone, or a child note under a parent item)
   * with tags, collections, and source relations. The domain logic lives in
   * `local/write-notes`; this is the seam, and it is only reachable through
   * the `write` capability gate.
   */
  async createNote(
    request: ZoteroCreateNoteRequest,
    signal?: AbortSignal,
  ): Promise<ZoteroCreateNoteCommittedOutcome> {
    return createNoteDomain(this.writeDeps(), request, signal)
  }

  /**
   * Update one item's tags (add/remove in one write). The domain logic lives
   * in `local/write-item-lists`; this is the seam.
   */
  async updateItemTags(
    request: ZoteroUpdateItemTagsRequest,
    signal?: AbortSignal,
  ): Promise<ZoteroUpdateItemTagsOutcome> {
    return updateItemTagsDomain(this.writeDeps(), request, signal)
  }

  async updateNote(
    request: ZoteroUpdateNoteRequest,
    signal?: AbortSignal,
  ): Promise<ZoteroUpdateNoteOutcome> {
    return updateNoteDomain(this.writeDeps(), request, signal)
  }

  async modifyNote(request: ZoteroModifyNoteRequest, signal?: AbortSignal) {
    return modifyNoteDomain(this.writeDeps(), request, signal)
  }

  /**
   * Update one item's collection membership (add/remove in one write). The
   * domain logic lives in `local/write-item-lists`; this is the seam.
   */
  async updateItemCollections(
    request: ZoteroUpdateItemCollectionsRequest,
    signal?: AbortSignal,
  ): Promise<ZoteroUpdateItemCollectionsOutcome> {
    return updateItemCollectionsDomain(this.writeDeps(), request, signal)
  }

  async updateCollection(
    request: ZoteroUpdateCollectionRequest,
    signal?: AbortSignal,
  ): Promise<ZoteroUpdateCollectionOutcome> {
    return updateCollectionDomain(this.writeDeps(), request, signal)
  }

  /**
   * Create a collection, optionally under a parent. The domain logic lives in
   * `local/write-collections`; this is the seam.
   */
  async createCollection(
    request: ZoteroCreateCollectionRequest,
    signal?: AbortSignal,
  ): Promise<ZoteroCreateCollectionCommittedOutcome> {
    return createCollectionDomain(this.writeDeps(), request, signal)
  }

  async preflightWrite(
    request: ZoteroWritePreflight,
    signal?: AbortSignal,
  ): Promise<ZoteroWritePreflightResult> {
    return await preflightWriteDomain(this.writeDeps(), request, signal)
  }

  /**
   * Delete a collection by ref or name. The domain logic lives in
   * `local/write-collections`; this is the seam.
   */
  async deleteCollection(
    request: ZoteroDeleteCollectionRequest,
    signal?: AbortSignal,
  ): Promise<ZoteroDeleteCollectionOutcome> {
    return deleteCollectionDomain(this.writeDeps(), request, signal)
  }

  /**
   * Create a bibliographic item from the closed field set. The domain logic
   * lives in `local/write-domain`; this is the seam.
   */
  async createItem(
    request: ZoteroCreateItemRequest,
    signal?: AbortSignal,
  ): Promise<ZoteroCreateItemCommittedOutcome> {
    return createItemDomain(this.writeDeps(), request, signal)
  }

  async createAnnotations(
    request: ZoteroCreateAnnotationsRequest,
    signal?: AbortSignal,
  ): Promise<ZoteroCreateAnnotationsResult> {
    return createAnnotationsDomain(this.writeDeps(), request, signal)
  }

  async deleteAnnotation(
    request: ZoteroDeleteAnnotationRequest,
    signal?: AbortSignal,
  ): Promise<ZoteroDeleteAnnotationResult> {
    return deleteAnnotationDomain(this.writeDeps(), request, signal)
  }

  /**
   * Update one item's scalar metadata fields. The domain logic lives in
   * `local/write-domain`; this is the seam.
   */
  async updateItem(
    request: ZoteroUpdateItemRequest,
    signal?: AbortSignal,
  ): Promise<ZoteroUpdateItemOutcome> {
    return updateItemDomain(this.writeDeps(), request, signal)
  }

  /**
   * Delete tags library-wide. The domain logic lives in
   * `local/write-library-maintenance`; this is the seam.
   */
  async deleteLibraryTags(
    request: ZoteroDeleteLibraryTagsRequest,
    signal?: AbortSignal,
  ): Promise<ZoteroDeleteLibraryTagsOutcome> {
    return deleteLibraryTagsDomain(this.writeDeps(), request, signal)
  }

  /**
   * Batch items operation: create/import, update tags/collections, delete.
   */
  async batchItems(
    request: ZoteroBatchItemsRequest,
    signal?: AbortSignal,
  ): Promise<ZoteroBatchItemsResult> {
    return batchItemsDomain(this.writeDeps(), request, signal)
  }

  async restoreItems(
    request: ZoteroRestoreItemsRequest,
    signal?: AbortSignal,
  ): Promise<ZoteroRestoreItemsResult> {
    return restoreItemsDomain(this.writeDeps(), request, signal)
  }

  async createSavedSearch(
    request: ZoteroCreateSavedSearchRequest,
    signal?: AbortSignal,
  ): Promise<ZoteroSavedSearchResult | ZoteroWriteCommittedUnverified> {
    return createSavedSearchDomain(this.writeDeps(), request, signal)
  }

  async updateSavedSearch(
    request: ZoteroUpdateSavedSearchRequest,
    signal?: AbortSignal,
  ): Promise<ZoteroUpdateSavedSearchOutcome> {
    return updateSavedSearchDomain(this.writeDeps(), request, signal)
  }

  async deleteSavedSearch(
    request: ZoteroDeleteSavedSearchRequest,
    signal?: AbortSignal,
  ): Promise<ZoteroDeleteSavedSearchOutcome> {
    return deleteSavedSearchDomain(this.writeDeps(), request, signal)
  }
}
