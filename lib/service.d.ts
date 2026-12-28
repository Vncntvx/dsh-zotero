/**
 * `ctx.zotero`: the stable research-domain boundary of the plugin.
 *
 * The service owns provider selection (a configured id must be registered,
 * with no cross-provider fallback and no request replay), capability gating,
 * and the domain methods the model-facing tools consume. The HTTP
 * transport and the Zotero object model stay below this boundary.
 *
 * The plugin is request-driven by design: loading it never touches Zotero
 * (no probes, no timers, no background work). The only request sources are
 * the tools invoked because the user asked about their library, and client
 * panels and probes.
 *
 * The effective config is live: every schema field is `volatile`, so a
 * settings commit lands in the running fiber's references without remounting
 * and tools read it per request. Structural flips (transport fields, the
 * write capability) rebuild on `loader/volatile-update` on this same
 * instance, never as a service replacement. A violating commit is vetoed in
 * `internal/config` before it lands, so the live read only ever observes
 * values `resolveConfig` accepts.
 */
import type { ZoteroCollectionPathRequestView, ZoteroCollectionPathResultView } from './contract.js';
import { type ZoteroStatusView } from './contract.js';
import type { FulltextEnhancer } from './local/fulltext-enhancer.js';
import { Service, type Context } from '@deepseek-ai/cordis';
import type { Session } from '@deepseek-ai/dsh-session';
import { ResearchIndex } from './sources/research-index.js';
import { ResearchStore } from './research-store.js';
import { type ResearchScope } from './research-store.js';
import type { SourceLedgerProjectionState } from './sources/event-ledger.js';
import type { ZoteroSourcePageRequestView, ZoteroSourcePageResultView } from './contract.js';
import { DiagnosticsRecorder } from './diagnostics.js';
import type { ZoteroAttachmentLocationView, ZoteroLocatePassageRequestView, ZoteroLocatePassageResultView } from './contract.js';
import type { PassageLocator } from './local/passage-locator.js';
import { LibraryChanges } from './library-changes.js';
import { type SourceLedgerProjection } from './session-projection/source-ledger.js';
import { type Config, type Options, type ResolvedConfig } from './config.js';
import { LocalApiProvider } from './local/provider.js';
import type { ZoteroCreateAnnotationsRequest, ZoteroCreateAnnotationsResult, ZoteroDeleteAnnotationRequest, ZoteroDeleteAnnotationResult } from './types.js';
import { type EvidenceRanker } from './local/evidence-ranker.js';
import { ResultDelivery, type ToolWrapper } from './result-delivery.js';
import { ZoteroJobRunner } from './job-runner.js';
import type { ZoteroAttachmentLocation, ZoteroBrowseRequest, ZoteroBrowseResult, ZoteroChangesRequest, ZoteroChangesResult, ZoteroChildPage, ZoteroChildPageRequest, ZoteroCreateCollectionCommittedOutcome, ZoteroCreateCollectionRequest, ZoteroCreateItemCommittedOutcome, ZoteroCreateItemRequest, ZoteroCreateNoteRequest, ZoteroCreateNoteCommittedOutcome, ZoteroDeleteCollectionRequest, ZoteroDeleteCollectionOutcome, ZoteroDeleteCollectionTarget, ZoteroDeleteItemTarget, ZoteroDeleteLibraryTagsRequest, ZoteroDeleteLibraryTagsOutcome, ZoteroGetRequest, ZoteroGetBatchRequest, ZoteroGetBatchResult, ZoteroMatchReferencesRequest, ZoteroMatchReferencesResult, ZoteroItemDetail, ZoteroObjectRef, ZoteroExportRequest, ZoteroExportResult, ZoteroExportTextResult, ZoteroProgressEvent, ZoteroProvider, ZoteroEvidenceRetrieveRequest, ZoteroEvidenceRetrieveResult, ZoteroFulltextRetrieveRequest, ZoteroFulltextRetrieveResult, ZoteroSearchOptions, ZoteroSearchRequest, ZoteroSearchResult, ZoteroStatus, ZoteroUpdateItemCollectionsRequest, ZoteroUpdateItemCollectionsOutcome, ZoteroUpdateItemRequest, ZoteroUpdateItemOutcome, ZoteroUpdateItemTagsRequest, ZoteroUpdateItemTagsOutcome, ZoteroUpdateNoteRequest, ZoteroModifyNoteRequest, ZoteroUpdateNoteOutcome, ZoteroUpdateCollectionRequest, ZoteroUpdateCollectionOutcome, ZoteroRestoreItemsRequest, ZoteroRestoreItemsOutcome, ZoteroCreateSavedSearchRequest, ZoteroCreateSavedSearchOutcome, ZoteroUpdateSavedSearchRequest, ZoteroUpdateSavedSearchOutcome, ZoteroDeleteSavedSearchRequest, ZoteroDeleteSavedSearchOutcome, ZoteroBatchItemsOutcome, ZoteroBatchItemsRequest, ZoteroWriteDeclined } from './types.js';
import type { ZoteroWriteCall } from './write-call.js';
declare module '@deepseek-ai/cordis' {
    interface Context {
        zotero: ZoteroService;
    }
    interface Events {
        /**
         * The live write-tool registration state changed; listeners add or retire write-only tools.
         * Listeners must tolerate repeated delivery and isolate their own failures.
         * @mode emit
         */
        'zotero/write-enabled'(enabled: boolean): void;
    }
}
/** The fiber-ownership check lives in `service-lifecycle.ts`; it is re-exported for the unit lane. */
export { isOwnConfigFiber } from './service-lifecycle.js';
/**
 * The composed Zotero service every strict endpoint reads. Abort is checked
 * first, so a cancelled caller observes its own cancellation; a missing
 * service fails with the one stable provider-unavailable code both Remote
 * services (and the panel's write pipeline) answer with.
 * @param ctx - the endpoint's own context.
 * @param signal - caller cancellation, when the caller carries one.
 */
export declare function requireZoteroService(ctx: Context, signal?: AbortSignal): ZoteroService;
export declare class ZoteroService extends Service {
    readonly libraryChanges: LibraryChanges;
    private sourceProjectionState;
    private sourceProjectionReady;
    private sourceProjectionHandle;
    private sourceProjectionGeneration;
    /** A committed transport configuration failed to build; all calls fail closed. */
    private transportFailure;
    /** The write tool surface failed to reconcile; writes fail closed. */
    private writeSurfaceFailure;
    /**
     * The trail's incremental fold, owned by this service: one instance per
     * service (a reload registers the same definition again) and every cached
     * fold dropped on unload. Created before any registration so a read never
     * observes it unset.
     */
    private readonly sourceLedgerProjection;
    static inject: string[];
    static Config: import("@deepseek-ai/schemastery").default<Schemastery.ObjectS<NoInfer<{
        maxInlineResultTokens: import("@deepseek-ai/schemastery").default<number, number, "volatile-defined">;
        maxInlineResultBytes: import("@deepseek-ai/schemastery").default<number, number, "volatile-defined">;
        baseUrl: import("@deepseek-ai/schemastery").default<string, string, "volatile-defined">;
        provider: import("@deepseek-ai/schemastery").default<string, string, "volatile-defined">;
        timeoutMs: import("@deepseek-ai/schemastery").default<number, number, "volatile-defined">;
        maxInFlightRequests: import("@deepseek-ai/schemastery").default<number, number, "volatile-defined">;
        maxSearchResults: import("@deepseek-ai/schemastery").default<number, number, "volatile-defined">;
        maxNoteScanRecords: import("@deepseek-ai/schemastery").default<number, number, "volatile-defined">;
        searchConcurrency: import("@deepseek-ai/schemastery").default<number, number, "volatile-defined">;
        maxEvidenceChars: import("@deepseek-ai/schemastery").default<number, number, "volatile-defined">;
        maxEvidencePassages: import("@deepseek-ai/schemastery").default<number, number, "volatile-defined">;
        maxNoteChars: import("@deepseek-ai/schemastery").default<number, number, "volatile-defined">;
        maxNoteRecords: import("@deepseek-ai/schemastery").default<number, number, "volatile-defined">;
        maxAnnotationRecords: import("@deepseek-ai/schemastery").default<number, number, "volatile-defined">;
        maxAttachmentRecords: import("@deepseek-ai/schemastery").default<number, number, "volatile-defined">;
        fulltextChunkWords: import("@deepseek-ai/schemastery").default<number, number, "volatile-defined">;
        maxFulltextChars: import("@deepseek-ai/schemastery").default<number, number, "volatile-defined">;
        fulltextWindowChars: import("@deepseek-ai/schemastery").default<number, number, "volatile-defined">;
        retrieveAttachmentCap: import("@deepseek-ai/schemastery").default<number, number, "volatile-defined">;
        graphConcurrency: import("@deepseek-ai/schemastery").default<number, number, "volatile-defined">;
        maxResponseBytes: import("@deepseek-ai/schemastery").default<number, number, "volatile-defined">;
        maxExportChars: import("@deepseek-ai/schemastery").default<number, number, "volatile-defined">;
        maxExportRefs: import("@deepseek-ai/schemastery").default<number, number, "volatile-defined">;
        maxBrowseResults: import("@deepseek-ai/schemastery").default<number, number, "volatile-defined">;
        maxChangesResults: import("@deepseek-ai/schemastery").default<number, number, "volatile-defined">;
        scopeListingTtlMs: import("@deepseek-ai/schemastery").default<number, number, "volatile-defined">;
        defaultStyle: import("@deepseek-ai/schemastery").default<string, string, "volatile-defined">;
        defaultLocale: import("@deepseek-ai/schemastery").default<string, string, "volatile-defined">;
        writeEnabled: import("@deepseek-ai/schemastery").default<boolean, boolean, "volatile-defined">;
        userWriteEnabled: import("@deepseek-ai/schemastery").default<boolean, boolean, "volatile-defined">;
        writePersistKey: import("@deepseek-ai/schemastery").default<boolean, boolean, "volatile-defined">;
        writeNoteMaxChars: import("@deepseek-ai/schemastery").default<number, number, "volatile-defined">;
        writeFieldMaxChars: import("@deepseek-ai/schemastery").default<number, number, "volatile-defined">;
        writeListMaxItems: import("@deepseek-ai/schemastery").default<number, number, "volatile-defined">;
        writeAuthorizeDeadlineMs: import("@deepseek-ai/schemastery").default<number, number, "volatile-defined">;
        webEnabled: import("@deepseek-ai/schemastery").default<boolean, boolean, "volatile-defined">;
        researchEnabled: import("@deepseek-ai/schemastery").default<boolean, boolean, "volatile-defined">;
        researchSkills: import("@deepseek-ai/schemastery").default<NoInfer<string[]>, NoInfer<string[]>, "volatile-defined">;
        enableRunInBackground: import("@deepseek-ai/schemastery").default<boolean, boolean, "volatile-defined">;
        promoteOnTimeout: import("@deepseek-ai/schemastery").default<boolean, boolean, "volatile-defined">;
        foregroundWaitMs: import("@deepseek-ai/schemastery").default<number, number, "volatile-defined">;
        debug: import("@deepseek-ai/schemastery").default<boolean, boolean, "volatile-defined">;
    }>>, Schemastery.ObjectT<NoInfer<{
        maxInlineResultTokens: import("@deepseek-ai/schemastery").default<number, number, "volatile-defined">;
        maxInlineResultBytes: import("@deepseek-ai/schemastery").default<number, number, "volatile-defined">;
        baseUrl: import("@deepseek-ai/schemastery").default<string, string, "volatile-defined">;
        provider: import("@deepseek-ai/schemastery").default<string, string, "volatile-defined">;
        timeoutMs: import("@deepseek-ai/schemastery").default<number, number, "volatile-defined">;
        maxInFlightRequests: import("@deepseek-ai/schemastery").default<number, number, "volatile-defined">;
        maxSearchResults: import("@deepseek-ai/schemastery").default<number, number, "volatile-defined">;
        maxNoteScanRecords: import("@deepseek-ai/schemastery").default<number, number, "volatile-defined">;
        searchConcurrency: import("@deepseek-ai/schemastery").default<number, number, "volatile-defined">;
        maxEvidenceChars: import("@deepseek-ai/schemastery").default<number, number, "volatile-defined">;
        maxEvidencePassages: import("@deepseek-ai/schemastery").default<number, number, "volatile-defined">;
        maxNoteChars: import("@deepseek-ai/schemastery").default<number, number, "volatile-defined">;
        maxNoteRecords: import("@deepseek-ai/schemastery").default<number, number, "volatile-defined">;
        maxAnnotationRecords: import("@deepseek-ai/schemastery").default<number, number, "volatile-defined">;
        maxAttachmentRecords: import("@deepseek-ai/schemastery").default<number, number, "volatile-defined">;
        fulltextChunkWords: import("@deepseek-ai/schemastery").default<number, number, "volatile-defined">;
        maxFulltextChars: import("@deepseek-ai/schemastery").default<number, number, "volatile-defined">;
        fulltextWindowChars: import("@deepseek-ai/schemastery").default<number, number, "volatile-defined">;
        retrieveAttachmentCap: import("@deepseek-ai/schemastery").default<number, number, "volatile-defined">;
        graphConcurrency: import("@deepseek-ai/schemastery").default<number, number, "volatile-defined">;
        maxResponseBytes: import("@deepseek-ai/schemastery").default<number, number, "volatile-defined">;
        maxExportChars: import("@deepseek-ai/schemastery").default<number, number, "volatile-defined">;
        maxExportRefs: import("@deepseek-ai/schemastery").default<number, number, "volatile-defined">;
        maxBrowseResults: import("@deepseek-ai/schemastery").default<number, number, "volatile-defined">;
        maxChangesResults: import("@deepseek-ai/schemastery").default<number, number, "volatile-defined">;
        scopeListingTtlMs: import("@deepseek-ai/schemastery").default<number, number, "volatile-defined">;
        defaultStyle: import("@deepseek-ai/schemastery").default<string, string, "volatile-defined">;
        defaultLocale: import("@deepseek-ai/schemastery").default<string, string, "volatile-defined">;
        writeEnabled: import("@deepseek-ai/schemastery").default<boolean, boolean, "volatile-defined">;
        userWriteEnabled: import("@deepseek-ai/schemastery").default<boolean, boolean, "volatile-defined">;
        writePersistKey: import("@deepseek-ai/schemastery").default<boolean, boolean, "volatile-defined">;
        writeNoteMaxChars: import("@deepseek-ai/schemastery").default<number, number, "volatile-defined">;
        writeFieldMaxChars: import("@deepseek-ai/schemastery").default<number, number, "volatile-defined">;
        writeListMaxItems: import("@deepseek-ai/schemastery").default<number, number, "volatile-defined">;
        writeAuthorizeDeadlineMs: import("@deepseek-ai/schemastery").default<number, number, "volatile-defined">;
        webEnabled: import("@deepseek-ai/schemastery").default<boolean, boolean, "volatile-defined">;
        researchEnabled: import("@deepseek-ai/schemastery").default<boolean, boolean, "volatile-defined">;
        researchSkills: import("@deepseek-ai/schemastery").default<NoInfer<string[]>, NoInfer<string[]>, "volatile-defined">;
        enableRunInBackground: import("@deepseek-ai/schemastery").default<boolean, boolean, "volatile-defined">;
        promoteOnTimeout: import("@deepseek-ai/schemastery").default<boolean, boolean, "volatile-defined">;
        foregroundWaitMs: import("@deepseek-ai/schemastery").default<number, number, "volatile-defined">;
        debug: import("@deepseek-ai/schemastery").default<boolean, boolean, "volatile-defined">;
    }>>, "plain">;
    private readonly providers;
    /**
     * The live entry config: Loader-delivered volatile references (commits
     * write those same refs) or a complete plain snapshot. Tools read through
     * {@link config} per request so settings edits apply without a restart.
     */
    private readonly entry;
    /**
     * The write path's in-flight gate, created once for this service instance.
     * Serialization is a process-wide invariant of the read-modify-write cycles
     * the write domain performs, so the gate outlives every transport rebuild:
     * a rebuilt write client and a write already in flight cannot run side by
     * side.
     */
    private readonly writeGate;
    private readonly readGate;
    private readonly writeOperationGate;
    private readonly authorizationLeaseGate;
    private readonly authorizationPromptBudget;
    /** Core-owned durable result delivery shared by every heavy read tool. */
    private readonly resultDelivery;
    readonly researchStore: ResearchStore;
    /** Hands Core's delivery services to the Scholarly component's job runner. */
    researchResultDelivery(): ResultDelivery;
    /** Core-owned runner; its registry source follows late jobs composition. */
    readonly jobRunner: ZoteroJobRunner;
    /** Disposer of the currently registered `local` provider, released after a rebuild's new registration lands. */
    private providerDispose;
    /**
     * Optional full-text enhancer installed by the enrichment component. The core
     * holds the slot and the pure type, imports no enrichment code, holds no
     * external transport, and runs its loopback path unchanged while the slot is
     * empty. The provider reads it live per request, so mounting or unmounting the
     * row needs no rebuild.
     */
    private readonly fulltextSnapshots;
    private installedFulltextEnhancer;
    /**
     * Optional evidence-ranking strategy installed by the enrichment component.
     * The core owns the slot and pure type and supplies its own lexical ranker
     * while the slot is empty; installing a strategy replaces it.
     */
    private installedEvidenceRanker;
    private readonly bm25Ranker;
    /**
     * Optional cross-document passage locator installed by the enrichment
     * component over its parsed Markdown index. The core owns the slot and falls
     * back to Zotero fulltext search when the slot is empty.
     */
    private installedPassageLocator;
    /** Disposers of the conditionally registered write tools, tracked for the writeEnabled flip. */
    private writeToolDisposes;
    /** Last write-tool registration state; `undefined` suppresses the constructor's initial emit. */
    private lastWriteSurfaceActive;
    /** The lifecycle-owned registrations for export and changes. */
    private readTools;
    /** The live write authorizer; absent while writes are disabled. */
    private authorizer;
    /** Cached resolved config; invalidated on any loader/volatile-update. */
    private cachedConfig?;
    /**
     * The plugin's own diagnostics record: ring, threshold, and the sink every
     * instrumented seam holds. Public so the remote endpoints (and the tools,
     * for degradation facts) can read it without a second service.
     */
    readonly diagnostics: DiagnosticsRecorder;
    /** Last observed probe connectivity; `undefined` until the first probe, so the initial state always records. */
    private lastProbeConnected;
    constructor(ctx: Context, config?: Config | Options);
    /**
     * The currently effective configuration, read live from the entry's
     * volatile references on every access, so tools that call this per request
     * see settings edits without a restart. Commits only land after passing
     * {@link resolveConfig} (load gate + `internal/config` veto), so the read
     * observes accepted values. Schemastery is not re-applied here; see
     * {@link readResolvedConfig}.
     * @returns the live resolved config.
     */
    get config(): ResolvedConfig;
    /**
     * Revoke this plugin's persisted Zotero write grant and forget the process's
     * copy. Local credential surgery only: no Zotero request and no approval.
     *
     * Revocation is not a write capability: the transport and the authorizer
     * exist only while writes are enabled, but a grant granted earlier stays
     * stored, so with writes disabled the credential record is deleted directly
     * instead of answering that the capability is off.
     * @returns whether a stored grant was removed.
     */
    revokeWriteGrant(): Promise<{
        removed: boolean;
    }>;
    /**
     * The live write capability, read through {@link config} on every call.
     * Cross-component admission checks (the scholarly save tool) use it so a
     * disabled write surface never appears in a model step's tool set.
     * @returns whether writes are enabled in the current configuration.
     */
    writeEnabled(): boolean;
    /**
     * Whether the write tools are registered right now. Components that follow
     * the registry read this: config intent can be true before the transport and
     * registration exist.
     * @returns whether the write-tool registrations are live.
     */
    writeSurfaceEnabled(): boolean;
    /**
     * Wait until the required registration attempt settles, then report its
     * state. Registration failures latch `failed`; the awaited promise always
     * settles normally.
     */
    sourceProjectionStatus(signal: AbortSignal): Promise<ZoteroStatusView['sourceProjection']>;
    researchState(session: Session, signal: AbortSignal): Promise<{
        index: ResearchIndex;
        budget: SourceLedgerProjectionState['ledger']['researchBudget'];
    }>;
    researchState(session: Session, signal: AbortSignal, requireIndex: false): Promise<{
        index?: ResearchIndex;
        budget: SourceLedgerProjectionState['ledger']['researchBudget'];
    }>;
    /** Read a page from the required `zoteroSources` projection handle. */
    sourceWorkspacePage(session: Session, signal: AbortSignal, request: ZoteroSourcePageRequestView, offset: number, limit: number): Promise<{
        readonly revision: number;
        readonly page: ReturnType<SourceLedgerProjection['pageOf']>;
    }>;
    /**
     * One bounded page of the literature trail, read from the complete ledger.
     *
     * The trail belongs to the core, not to the optional library component, so
     * the endpoint lives here: a session that never mounts the library panel
     * still pages its own trail.
     * @param request - the requested page.
     * @param signal - caller cancellation.
     * @returns the bounded page with its exact totals.
     */
    sourcePage(request: ZoteroSourcePageRequestView, signal: AbortSignal): Promise<ZoteroSourcePageResultView>;
    researchRevision(session: Session, scope: ResearchScope, id: string, revision: string, signal: AbortSignal): Promise<{
        index: ResearchIndex;
        snapshot: {
            readonly commit: import("./sources/research-model.js").ResearchCommit;
            readonly rows: ReadonlyMap<string, import("./sources/research-model.js").ResearchRow>;
            readonly seq: number;
            readonly origin?: import("./sources/research-model.js").ResearchRevisionOrigin | undefined;
        } | undefined;
    }>;
    confirmLegacyResearchOrigin(session: Session, scope: Exclude<ResearchScope, 'session'>, commit: import('./sources/research-model.js').ResearchCommit, event: import('./sources/research-model.js').ResearchEvent, authorized: () => boolean): Promise<void>;
    /**
     * Locate the library passages behind one selected text.
     *
     * The installed locator (enrichment's parsed Markdown index) answers first;
     * without it, the core searches Zotero's fulltext index, ranks each candidate
     * item's evidence, and merges the results. Read-only and bounded: no writes,
     * no uploads, no external requests, and no more than five candidates.
     * @param request - the session, the selected text, and the display limit.
     * @param signal - caller cancellation, forwarded to every read.
     * @returns bounded candidates for the conversation's answer-to-source action.
     */
    locatePassage(request: ZoteroLocatePassageRequestView, signal: AbortSignal, session?: Session): Promise<ZoteroLocatePassageResultView>;
    private locateLibraryFallback;
    /** Wait for the registration fiber, converting an aborted signal into a rejection. */
    private awaitRegistrationOrAbort;
    /**
     * Build the transport stack from the given config: HTTP client, write
     * client, write authorizer, and the `local` provider registration. The new
     * stack is fully constructed before the previous registration is released,
     * so a construction failure leaves the old stack serving; between the new
     * registration and the old release the seam answers with the new provider,
     * never with none. A request already in flight finishes on the client it
     * started with; later calls resolve the fresh provider.
     *
     * The write transport and authorizer exist only while `writeEnabled` is
     * set: without them the provider declares no `write` capability, so the
     * gate answers before any network happens. The write gate itself is not
     * rebuilt — serialization is a process-wide invariant, so every rebuild
     * shares this service's one slot.
     */
    private buildTransport;
    /**
     * Register or retire the write tools as `writeEnabled` flips. When the
     * flag is off the tools are absent from the model's surface entirely. A
     * tool that can only ever answer "write capability is disabled" would
     * invite the model to retry it. Runs once at construction and again on
     * every structural volatile-update.
     */
    private reconcileWriteTools;
    /**
     * The host credentials seam, resolved lazily: a composition without a
     * credentials service keeps write grants in memory only, and the plugin
     * never hard-depends on the seam being mounted.
     */
    private credentials;
    /**
     * Register a provider into the seam. Effect-scoped: unloading the
     * registering fiber removes the provider. With `{replace: true}` a provider
     * under an already-registered id is a swap, not a duplicate: the transport
     * rebuild replaces its own provider across config reloads.
     * @throws {ZoteroError} `ZOTERO_PROVIDER_UNAVAILABLE` on a duplicate id
     *   without the replace option.
     * @returns the registration disposer.
     */
    registerProvider(provider: ZoteroProvider, options?: {
        replace?: boolean;
    }): () => void;
    /**
     * Connectivity probe: the only health check. Ordinary calls fail with typed errors instead.
     * @param signal - caller cancellation; forwarded to the provider.
     * @returns live connectivity facts for the configured provider.
     */
    status(signal?: AbortSignal): Promise<ZoteroStatus>;
    /**
     * Discover candidates; the provider resolves scopes and serves the compact records.
     * @param request - the search request with scope, mode, filters, and pagination.
     * @param signal - caller cancellation; forwarded to the provider.
     * @param options - the caller's search policy (supplement, cache generation).
     * @returns the resolved scope plus the compact hit records and pagination facts.
     */
    search(request: ZoteroSearchRequest, signal: AbortSignal | undefined, options: ZoteroSearchOptions): Promise<ZoteroSearchResult>;
    /**
     * Read one item's metadata plus optionally requested child content.
     * @param request - the item ref and the child kinds to include.
     * @param signal - caller cancellation; forwarded to the provider.
     * @returns the normalized item detail.
     */
    get(request: ZoteroGetRequest, signal?: AbortSignal): Promise<ZoteroItemDetail>;
    /** Internal read authority for the enrichment-owned parsed Markdown index. */
    parsedSearchProvider(): Pick<LocalApiProvider, 'parsedSearchAuthority' | 'parsedSearchAttachment' | 'parsedSearchAttachments'>;
    parsePdfProvider(): Pick<LocalApiProvider, 'parsePdfCatalog' | 'parsePdfLibraries'>;
    ambiguityProvider(): LocalApiProvider;
    private parsedLibraryProvider;
    /** Apply the same complete-file projection to an enrichment-owned read tool. */
    readonly wrapReadTool: ToolWrapper;
    /** Read multiple item refs with bounded concurrency and per-ref outcomes. */
    getBatch(request: ZoteroGetBatchRequest, signal?: AbortSignal): Promise<ZoteroGetBatchResult>;
    /** Match external reference fingerprints against local Zotero metadata. */
    matchReferences(request: ZoteroMatchReferencesRequest, signal?: AbortSignal): Promise<ZoteroMatchReferencesResult>;
    /**
     * Read one page of a single child kind without re-reading the parent.
     * @param request - the item/attachment ref, kind, and page window.
     * @param signal - caller cancellation; forwarded to the provider.
     * @returns the normalized child page.
     */
    childPage(request: ZoteroChildPageRequest, signal?: AbortSignal): Promise<ZoteroChildPage>;
    /**
     * Install or withdraw the optional document-enrichment enhancer.
     * Called by `dsh-zotero/enrichment` from a fiber-scoped effect, so unmounting
     * the row clears the slot. Passing `undefined` is the withdrawal.
     * @param enhancer - the enhancer to use, or none.
     */
    setFulltextEnhancer(enhancer: FulltextEnhancer | undefined): void;
    /**
     * The full-text enhancer in force: the installed row's, or none.
     *
     * The slot is the core's one hand-off for optional full-text acquisition.
     * `scholarly_read` reads it here rather than reaching for the enrichment
     * component's public field, so every consumer sees the same installed
     * instance and a future constraint on the slot covers both tools.
     * @returns the installed enhancer, or undefined while the row is absent.
     */
    fulltextEnhancer(): FulltextEnhancer | undefined;
    /**
     * Install or withdraw the optional evidence-ranking strategy. Called by
     * `dsh-zotero/enrichment` from a fiber-scoped effect, so unmounting the row
     * restores the core's lexical ranker. Passing `undefined` is the withdrawal.
     * @param ranker - the strategy to use, or none.
     */
    setEvidenceRanker(ranker: EvidenceRanker | undefined): void;
    /**
     * The ranking strategy in force: the installed one, or the core's own
     * lexical ranker while none is installed. Read per request, so a settings
     * flip or a component mount applies to the next call without a rebuild.
     * @returns the strategy `zotero_retrieve` must rank through.
     */
    evidenceRanker(): EvidenceRanker;
    /**
     * Install or withdraw the optional parsed-index passage locator. Called by
     * `dsh-zotero/enrichment` from a fiber-scoped effect; passing `undefined`
     * restores the core's Zotero-fulltext fallback.
     * @param locator - the locator to use, or none.
     */
    setPassageLocator(locator: PassageLocator | undefined): void;
    /**
     * The passage locator in force, read per request so mounting or unmounting
     * the enrichment row applies to the next call without a rebuild.
     * @returns the installed locator, or undefined for the core fallback.
     */
    passageLocator(): PassageLocator | undefined;
    /**
     * The live full-text chunk boundaries passage ranking cuts on, read by both
     * `zotero_retrieve` and `scholarly_read`. One settings edit moves every
     * passage boundary; a caller without this core uses the config schema
     * defaults.
     * @returns the word and character ceilings per passage.
     */
    evidenceChunkLimits(): {
        readonly chunkWords: number;
        readonly chunkChars: number;
    };
    /**
     * The live inline-delivery budget in tokens, read by both the result
     * delivery and the tools that decide whether a complete document is worth
     * persisting to spill storage. One settings edit moves every spill
     * threshold; a caller without this core uses the config schema default.
     * @returns the per-result inline token budget.
     */
    inlineResultTokenBudget(): number;
    /**
     * Resolve an attachment ref to its on-disk file or linked URL.
     * @param ref - the item or attachment ref to resolve.
     * @param signal - caller cancellation; forwarded to the provider.
     * @returns the verified file path or linked URL.
     */
    attachment(ref: ZoteroObjectRef, signal?: AbortSignal): Promise<ZoteroAttachmentLocation>;
    /**
     * Resolve an attachment ref string for the Typert Remote caller.
     * @param ref - the item or attachment ref string to resolve.
     * @param signal - caller cancellation; forwarded to the provider.
     * @returns the resolved location view with local file path or web URL.
     */
    resolveAttachment(ref: string, signal?: AbortSignal): Promise<ZoteroAttachmentLocationView>;
    /**
     * Gather ranked evidence passages for one item across the requested sources,
     * or read one document (bounded by maxFulltextChars) in windows under `mode:"fulltext"`.
     * @param request - the mode, the item ref or fulltext source, and its bounds.
     * @param signal - caller cancellation; forwarded to the provider.
     * @param spill - optional whole-document spill for fulltext-mode reads.
     * @returns the bounded ranked evidence or one fulltext window.
     */
    retrieve(request: ZoteroEvidenceRetrieveRequest, signal?: AbortSignal): Promise<ZoteroEvidenceRetrieveResult>;
    retrieve(request: ZoteroFulltextRetrieveRequest, signal?: AbortSignal, spill?: import('./fulltext-spill.js').FulltextSpillSink, sessionId?: string): Promise<ZoteroFulltextRetrieveResult>;
    /**
     * Export citations, a bibliography, or translator formats for the requested items.
     * @param request - the item refs and the export format plus optional style/locale.
     * @param signal - caller cancellation; forwarded to the provider.
     * @param onProgress - optional progress reporter.
     * @returns per-ref citations or the joined export text.
     */
    export(request: ZoteroExportRequest, signal?: AbortSignal, onProgress?: (progress: ZoteroProgressEvent) => void): Promise<ZoteroExportResult>;
    /**
     * Export rendered text/citations for the requested items, without the
     * tool-side per-document itemization. This is the text arm the library
     * panel's export endpoint serves; the tool keeps {@link export}.
     * @param request - the item refs and the export format plus optional style/locale.
     * @param signal - caller cancellation; forwarded to the provider.
     * @param onProgress - optional progress reporter.
     * @returns per-ref citations or the rendered export text.
     */
    exportText(request: ZoteroExportRequest, signal?: AbortSignal, onProgress?: (progress: ZoteroProgressEvent) => void): Promise<ZoteroExportTextResult>;
    collectionPath(request: ZoteroCollectionPathRequestView, signal?: AbortSignal): Promise<ZoteroCollectionPathResultView>;
    browse(request: ZoteroBrowseRequest, signal?: AbortSignal): Promise<ZoteroBrowseResult>;
    /**
     * Diff the library against a local transaction version.
     * @param request - the baseline version and the resource kinds to diff.
     * @param signal - caller cancellation; forwarded to the provider.
     * @param onProgress - optional progress reporter.
     * @returns changed/deleted keys plus the library's current version.
     */
    changes(request: ZoteroChangesRequest, signal?: AbortSignal, onProgress?: (progress: ZoteroProgressEvent) => void): Promise<ZoteroChangesResult>;
    /**
     * Shared dispatch for personal library writes: capability and provider
     * checks, agent approval when applicable, and execution.
     */
    /** Reject a write source whose switch is off before provider or approval work. */
    private assertWriteSourceEnabled;
    private dispatchWrite;
    /**
     * Create a note item, either standalone or attached to an existing item.
     *
     * Write boundary: personal library only (`zotero://user/0/...`); capability
     * checks run before network access, and agent-initiated writes receive plan
     * review at this seam.
     * @param request - the markdown body, optional parent, collections, tags, and sources.
     * @param call - the asking write call: its plan and its tool run.
     * @returns the created note's ref, version, and the saved collections/tags/relations,
     *   or `declined` when the agent-initiated plan was declined.
     */
    createNote(request: ZoteroCreateNoteRequest, call: ZoteroWriteCall): Promise<ZoteroCreateNoteCommittedOutcome | ZoteroWriteDeclined>;
    /**
     * Update one item's tags (add/remove in one write).
     * @param request - the item ref and the tags to add/remove.
     * @param call - the asking write call: its plan and its tool run.
     * @returns the merged tag list, the actual additions/removals, and versions,
     *   or `declined` when the user did not approve the plan.
     */
    updateItemTags(request: ZoteroUpdateItemTagsRequest, call: ZoteroWriteCall): Promise<ZoteroUpdateItemTagsOutcome | ZoteroWriteDeclined>;
    updateNote(request: ZoteroUpdateNoteRequest, call: ZoteroWriteCall): Promise<ZoteroUpdateNoteOutcome>;
    modifyNote(request: ZoteroModifyNoteRequest, call: ZoteroWriteCall): Promise<import("./types.js").ZoteroUpdateNoteResult | import("./types.js").ZoteroWriteCommittedUnverified | ZoteroWriteDeclined>;
    /**
     * Update one item's collection membership (add/remove in one write).
     * @param request - the item ref and the collections to add/remove.
     * @param call - the asking write call: its plan and its tool run.
     * @returns the resulting collections, the actual additions/removals, and versions,
     *   or `declined` when the user did not approve the plan.
     */
    updateItemCollections(request: ZoteroUpdateItemCollectionsRequest, call: ZoteroWriteCall): Promise<ZoteroUpdateItemCollectionsOutcome | ZoteroWriteDeclined>;
    updateCollection(request: ZoteroUpdateCollectionRequest, call: ZoteroWriteCall): Promise<ZoteroUpdateCollectionOutcome>;
    /**
     * Create a collection, optionally under a parent.
     * @param request - the name and the optional parent ref or name.
     * @param call - the asking write call: its plan and its tool run.
     * @returns the created collection, or `declined` when not approved.
     */
    createCollection(request: ZoteroCreateCollectionRequest, call: ZoteroWriteCall): Promise<ZoteroCreateCollectionCommittedOutcome | ZoteroWriteDeclined>;
    /**
     * Delete a collection by ref or name.
     * @param request - the collection ref or name.
     * @param call - the asking write call: its plan and its tool run.
     * @returns the deletion receipt, or `declined` when not approved.
     */
    deleteCollection(request: ZoteroDeleteCollectionRequest, call: ZoteroWriteCall): Promise<ZoteroDeleteCollectionOutcome | ZoteroWriteDeclined>;
    /** Resolve the collection subtree the owner must confirm before deletion. */
    previewCollectionDelete(collection: ZoteroObjectRef, signal?: AbortSignal): Promise<ZoteroDeleteCollectionTarget>;
    /**
     * Create a bibliographic item from the closed field set.
     * @param request - the itemType plus title/url/date/doi/abstract/publicationTitle/creators.
     * @param call - the asking write call: its plan and its tool run.
     * @returns the created item, or `declined` when not approved.
     */
    createItem(request: ZoteroCreateItemRequest, call: ZoteroWriteCall): Promise<ZoteroCreateItemCommittedOutcome | ZoteroWriteDeclined>;
    createAnnotations(request: ZoteroCreateAnnotationsRequest, call: ZoteroWriteCall, beforeCommit?: (signal: AbortSignal) => Promise<void>): Promise<ZoteroCreateAnnotationsResult | ZoteroWriteDeclined>;
    deleteAnnotation(request: ZoteroDeleteAnnotationRequest, call: ZoteroWriteCall): Promise<ZoteroDeleteAnnotationResult | ZoteroWriteDeclined>;
    /**
     * Update one item's scalar metadata fields.
     * @param request - the item ref and the closed-set field updates.
     * @param call - the asking write call: its plan and its tool run.
     * @returns the changed fields and versions, or `declined` when not approved.
     */
    updateItem(request: ZoteroUpdateItemRequest, call: ZoteroWriteCall): Promise<ZoteroUpdateItemOutcome | ZoteroWriteDeclined>;
    /**
     * Delete tags library-wide. Irreversible.
     * @param request - the tag names to delete.
     * @param call - the asking write call: its plan and its tool run.
     * @returns the deletion receipt, or `declined` when not approved.
     */
    deleteLibraryTags(request: ZoteroDeleteLibraryTagsRequest, call: ZoteroWriteCall): Promise<ZoteroDeleteLibraryTagsOutcome | ZoteroWriteDeclined>;
    /**
     * Batch items operation: create/import, update metadata/tags/collections, delete.
     * @param request - the batch operations.
     * @param call - the asking write call: its plan and its tool run.
     * @returns the outcome describing created, updated, and deleted items, or declined.
     */
    batchItems(request: ZoteroBatchItemsRequest, call: ZoteroWriteCall): Promise<ZoteroBatchItemsOutcome>;
    previewItemTrash(item: ZoteroObjectRef, signal?: AbortSignal): Promise<ZoteroDeleteItemTarget>;
    trashItem(target: ZoteroDeleteItemTarget, call: ZoteroWriteCall): Promise<ZoteroBatchItemsOutcome>;
    restoreItems(request: ZoteroRestoreItemsRequest, call: ZoteroWriteCall): Promise<ZoteroRestoreItemsOutcome>;
    createSavedSearch(request: ZoteroCreateSavedSearchRequest, call: ZoteroWriteCall): Promise<ZoteroCreateSavedSearchOutcome>;
    updateSavedSearch(request: ZoteroUpdateSavedSearchRequest, call: ZoteroWriteCall): Promise<ZoteroUpdateSavedSearchOutcome>;
    deleteSavedSearch(request: ZoteroDeleteSavedSearchRequest, call: ZoteroWriteCall): Promise<ZoteroDeleteSavedSearchOutcome>;
    /**
     * The confirmation gates every write passes through, in order: the session
     * approval policy (`ctx.approval`, where `never` auto-rejects and the
     * request is audited), then the plan-review card. There is no opt-out and no
     * config field behind either: a write that cannot clear the policy or show
     * the user its plan does not happen. Both asks fail closed, and a missing
     * channel refuses the write rather than letting it through unapproved.
     * @param call - the asking write call.
     * @returns true when the write may proceed.
     */
    private approveWrite;
    private resolveProvider;
    private requireWriteSurface;
    private requireCapability;
    /**
     * Second gate behind `requireCapability`: the method itself must exist.
     * A provider that declares a capability but leaves the method undefined is
     * miswired, so this fails with `ZOTERO_PROVIDER_UNAVAILABLE` (provider bug)
     * rather than the capability code (unsupported domain). The returned
     * function is bound to the provider so class-method `this` survives the
     * detachment.
     */
    private requireMethod;
}
export default ZoteroService;
//# sourceMappingURL=service.d.ts.map