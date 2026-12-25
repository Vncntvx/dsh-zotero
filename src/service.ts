import type {} from './job-kinds.js'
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

import type { ZoteroCollectionPathRequestView, ZoteroCollectionPathResultView } from './contract.js'
import { ZOTERO_SOURCE_PROJECTION_FAILED, type ZoteroStatusView } from './contract.js'
import { FulltextSnapshots, snapshotExpired } from './local/fulltext-snapshots.js'
import type { FulltextEnhancer } from './local/fulltext-enhancer.js'
import { Service, type Context, type LoggerLevel } from '@deepseek-ai/cordis'
import { dshCachePath } from '@deepseek-ai/dsh-home-paths'
import { FIBER_STATE } from './fiber-state.js'
// Type-only: brings the loader `loader/volatile-update` Events merge into
// this program (the structural-flip reaction below).
import type {} from '@deepseek-ai/cordis-plugin-loader'
// Type-only: brings the `ctx.typert` Context merge into this program.
import type {} from '@deepseek-ai/dsh-typert-registry'
// Type-only: brings the `ctx.credentials` Context merge into this program.
import type { CredentialProvider } from '@deepseek-ai/dsh-credentials'
// Type-only: brings the `ctx.settings` Context merge into this program.
import type {} from '@deepseek-ai/dsh-settings'
import type {} from '@deepseek-ai/dsh-session-projection'
import type { ProjectionHandle } from '@deepseek-ai/dsh-session-projection'
import type { Session } from '@deepseek-ai/dsh-session'
import { ResearchIndex } from './sources/research-index.js'
import { ResearchStore } from './research-store.js'
import { asRecord } from './json.js'
import { researchCommit } from './sources/research-model.js'
import { resolveResearchLocation, type ResearchScope } from './research-store.js'
import {
  pageResearchArtifacts,
  pageResearchHistory,
  pageResearchSummaries,
} from './sources/ledger.js'
import type { SourceLedgerProjectionState } from './sources/event-ledger.js'
import { readSourcePage } from './source-page.js'
import type { ZoteroSourcePageRequestView, ZoteroSourcePageResultView } from './contract.js'
import {
  DiagnosticsRecorder,
  diagnosticLevelOf,
  logMessageToPush,
  loggerNameMatches,
  measurePerformance,
} from './diagnostics.js'
import { ZoteroHttpClient } from './http-client.js'
import { ZoteroRuntime } from './remote.js'
import { formatRef, parseRef, parseSupportedRef } from './refs.js'
import type {
  ZoteroAttachmentLocationView,
  ZoteroLocatePassageRequestView,
  ZoteroLocatePassageResultView,
} from './contract.js'
import type { PassageLocator, PassageLocateCandidate } from './local/passage-locator.js'
import { mapWithConcurrency } from './concurrency.js'
import {
  locateProjectionEvidence,
  evidenceLocation,
  passageKey,
  passageExcerpt,
} from './sources/evidence-locate.js'
import { clipUtf16Prefix } from './utf16.js'
import { TYPERT_MANIFEST } from './typert.js'
import { WriteAuthorizer, persistedGrantBoundTo, revokePersistedGrant } from './write-auth.js'
import { WriteAuthorizationBudget } from './write-authorization-budget.js'
import { runWriteOperation } from './write-operation.js'
import { LibraryChanges, uncertainWrite, writeEffects } from './library-changes.js'
import { assertWritePayload } from './write-bounds.js'
import {
  createSourceLedgerProjection,
  type SourceLedgerProjection,
} from './session-projection/source-ledger.js'
import { ZoteroWriteHttpClient } from './write-http.js'
import {
  Config as ConfigSchema,
  readResolvedConfig,
  resolveConfig,
  toLiveEntry,
  type Config,
  type Options,
  type ResolvedConfig,
} from './config.js'
import {
  WRITE_APPROVAL_UNAVAILABLE_MESSAGE,
  ZoteroWriteCommitUnknownError,
  ZOTERO_CAPABILITY_UNAVAILABLE,
  ZOTERO_TRANSPORT_UNAVAILABLE,
  ZOTERO_WRITE_SURFACE_FAILED,
  ZOTERO_UNEXPECTED,
  ZOTERO_WRITE_CONFLICT,
  ZOTERO_INVALID_ARGUMENT,
  ZOTERO_NOT_COMPOSED_MESSAGE,
  ZOTERO_PROVIDER_UNAVAILABLE,
  ZOTERO_WRITE_APPROVAL_UNAVAILABLE,
  ZoteroError,
  errorMessageOf,
  isNotFoundError,
} from './errors.js'
import {
  PARSED_SEARCH_TOOL,
  ZOTERO_MAX_WRITE_INFLIGHT_REQUESTS,
  ZOTERO_TOOL_NAMES,
} from './constants.js'
import { ConcurrencyGate } from './concurrency.js'
import { raceWithSignal } from './race-signal.js'
import { LocalApiProvider } from './local/provider.js'
import { annotationCreateEntries } from './local/write-annotations.js'
import type {
  ZoteroCreateAnnotationsRequest,
  ZoteroCreateAnnotationsResult,
  ZoteroDeleteAnnotationRequest,
  ZoteroDeleteAnnotationResult,
} from './types.js'
import { createBm25EvidenceRanker, type EvidenceRanker } from './local/evidence-ranker.js'
import { installParameterCorrection } from './parameter-correction.js'
import { localProviderLimits } from './service-config.js'
import { installServiceConfigLifecycle } from './service-lifecycle.js'
import { registerPromptSection } from './prompt.js'
import { installShellWriteDenial } from './shell-write-denial.js'
import {
  registerReadTools,
  registerWriteTools,
  type ReadToolRegistration,
} from './tool-registration.js'
import { ResultDelivery, type ToolWrapper } from './result-delivery.js'
import { registerResultRoute } from './result-route.js'
import { ZoteroJobRunner } from './job-runner.js'
import { installToolDiagnostics } from './tool-diagnostics.js'
import { createSubagentGuard } from './subagent-guard.js'
import { CORE_SOPS } from './skills/core.js'
import { registerResearchSkills } from './skills/register.js'
import { RESEARCH_COORDINATOR_SKILL, RESEARCH_WORKFLOWS } from './skills/research-workflows.js'
import { registerResearchTool } from './tools/research.js'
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
  ZoteroDeleteCollectionTarget,
  ZoteroDeleteItemTarget,
  ZoteroDeleteLibraryTagsRequest,
  ZoteroDeleteLibraryTagsOutcome,
  ZoteroGetRequest,
  ZoteroGetBatchRequest,
  ZoteroGetBatchResult,
  ZoteroMatchReferencesRequest,
  ZoteroMatchReferencesResult,
  ZoteroItemDetail,
  ZoteroObjectRef,
  ZoteroExportRequest,
  ZoteroExportResult,
  ZoteroExportTextResult,
  ZoteroProgressEvent,
  ZoteroProvider,
  ZoteroProviderMethod,
  ZoteroEvidenceRetrieveRequest,
  ZoteroEvidenceRetrieveResult,
  ZoteroFulltextRetrieveRequest,
  ZoteroFulltextRetrieveResult,
  ZoteroRetrieveRequest,
  ZoteroRetrieveResult,
  ZoteroSearchOptions,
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
  ZoteroRestoreItemsOutcome,
  ZoteroCreateSavedSearchRequest,
  ZoteroCreateSavedSearchOutcome,
  ZoteroUpdateSavedSearchRequest,
  ZoteroUpdateSavedSearchOutcome,
  ZoteroDeleteSavedSearchRequest,
  ZoteroDeleteSavedSearchOutcome,
  ZoteroBatchItemsOutcome,
  ZoteroBatchItemsRequest,
  ZoteroWriteDeclined,
} from './types.js'
import type { ZoteroWriteCall } from './write-call.js'
import { isMetadataBatch } from './write-item-rules.js'
import { askPlanApproval, requestWriteApproval, type WritePlanDecision } from './write-approval.js'
import type { ZoteroWritePreflight } from './types.js'

type ZoteroWriteMethod =
  | 'createNote'
  | 'updateNote'
  | 'modifyNote'
  | 'updateItemTags'
  | 'updateItemCollections'
  | 'batchItems'
  | 'createCollection'
  | 'updateCollection'
  | 'deleteCollection'
  | 'createItem'
  | 'createAnnotations'
  | 'deleteAnnotation'
  | 'updateItem'
  | 'deleteLibraryTags'
  | 'restoreItems'
  | 'createSavedSearch'
  | 'updateSavedSearch'
  | 'deleteSavedSearch'

declare module '@deepseek-ai/cordis' {
  interface Context {
    zotero: ZoteroService
  }

  interface Events {
    /**
     * The live write-tool registration state changed; listeners add or retire write-only tools.
     * Listeners must tolerate repeated delivery and isolate their own failures.
     * @mode emit
     */
    'zotero/write-enabled'(enabled: boolean): void
  }
}

/** Runtime mirror of Cordis's `LoggerLevel`, anchored the same way as `fiber-state.ts`. */
const LOGGER_LEVEL = { DEBUG: 3 as LoggerLevel.DEBUG } as const

/** The fiber-ownership check lives in `service-lifecycle.ts`; it is re-exported for the unit lane. */
export { isOwnConfigFiber } from './service-lifecycle.js'

/**
 * The composed Zotero service every strict endpoint reads. Abort is checked
 * first, so a cancelled caller observes its own cancellation; a missing
 * service fails with the one stable provider-unavailable code both Remote
 * services (and the panel's write pipeline) answer with.
 * @param ctx - the endpoint's own context.
 * @param signal - caller cancellation, when the caller carries one.
 */
export function requireZoteroService(ctx: Context, signal?: AbortSignal): ZoteroService {
  signal?.throwIfAborted()
  const service = ctx.get('zotero')
  if (service === undefined) {
    throw new ZoteroError(ZOTERO_NOT_COMPOSED_MESSAGE, ZOTERO_PROVIDER_UNAVAILABLE)
  }
  return service
}

/** Lexical matches before hybrid before semantic; absent sorts with semantic. */
function rankOf(candidate: PassageLocateCandidate): number {
  if (candidate.matchKind === 'lexical') return 0
  if (candidate.matchKind === 'hybrid') return 1
  return 2
}

export class ZoteroService extends Service {
  readonly libraryChanges = new LibraryChanges()
  private sourceProjectionState: Exclude<
    ZoteroStatusView['sourceProjection'],
    { state: 'not-composed' }
  > = { state: 'pending' }
  private sourceProjectionReady: Promise<void> | undefined
  private sourceProjectionHandle: ProjectionHandle<SourceLedgerProjectionState> | undefined
  private sourceProjectionGeneration = 0
  /** A committed transport configuration failed to build; all calls fail closed. */
  private transportFailure: string | undefined
  /** The write tool surface failed to reconcile; writes fail closed. */
  private writeSurfaceFailure: string | undefined
  /**
   * The trail's incremental fold, owned by this service: one instance per
   * service (a reload registers the same definition again) and every cached
   * fold dropped on unload. Created before any registration so a read never
   * observes it unset.
   */
  private readonly sourceLedgerProjection: SourceLedgerProjection = createSourceLedgerProjection()
  static inject = ['tools', 'systemPrompt', 'sessionProjections']

  static Config = ConfigSchema

  private readonly providers = new Map<string, ZoteroProvider>()
  /**
   * The live entry config: Loader-delivered volatile references (commits
   * write those same refs) or a complete plain snapshot. Tools read through
   * {@link config} per request so settings edits apply without a restart.
   */
  private readonly entry: Config | Options
  /**
   * The write path's in-flight gate, created once for this service instance.
   * Serialization is a process-wide invariant of the read-modify-write cycles
   * the write domain performs, so the gate outlives every transport rebuild:
   * a rebuilt write client and a write already in flight cannot run side by
   * side.
   */
  private readonly writeGate = new ConcurrencyGate(ZOTERO_MAX_WRITE_INFLIGHT_REQUESTS)
  private readonly readGate = new ConcurrencyGate(1)
  private readonly writeOperationGate = new ConcurrencyGate(1)
  private readonly authorizationLeaseGate = new ConcurrencyGate(1)
  private readonly authorizationPromptBudget = new WriteAuthorizationBudget()
  /** Core-owned durable result delivery shared by every heavy read tool. */
  private readonly resultDelivery: ResultDelivery
  readonly researchStore: ResearchStore

  /** Hands Core's delivery services to the Scholarly component's job runner. */
  researchResultDelivery(): ResultDelivery {
    return this.resultDelivery
  }
  /** Core-owned runner; its registry source follows late jobs composition. */
  readonly jobRunner: ZoteroJobRunner
  /** Disposer of the currently registered `local` provider, released after a rebuild's new registration lands. */
  private providerDispose: (() => void) | undefined
  /**
   * Optional full-text enhancer installed by the enrichment component. The core
   * holds the slot and the pure type, imports no enrichment code, holds no
   * external transport, and runs its loopback path unchanged while the slot is
   * empty. The provider reads it live per request, so mounting or unmounting the
   * row needs no rebuild.
   */
  private readonly fulltextSnapshots = new FulltextSnapshots()
  private installedFulltextEnhancer: FulltextEnhancer | undefined
  /**
   * Optional evidence-ranking strategy installed by the enrichment component.
   * The core owns the slot and pure type and supplies its own lexical ranker
   * while the slot is empty; installing a strategy replaces it.
   */
  private installedEvidenceRanker: EvidenceRanker | undefined
  private readonly bm25Ranker = createBm25EvidenceRanker()
  /**
   * Optional cross-document passage locator installed by the enrichment
   * component over its parsed Markdown index. The core owns the slot and falls
   * back to Zotero fulltext search when the slot is empty.
   */
  private installedPassageLocator: PassageLocator | undefined
  /** Disposers of the conditionally registered write tools, tracked for the writeEnabled flip. */
  private writeToolDisposes: Array<() => void> = []
  /** Last write-tool registration state; `undefined` suppresses the constructor's initial emit. */
  private lastWriteSurfaceActive: boolean | undefined
  /** The lifecycle-owned registrations for export and changes. */
  private readTools: ReadToolRegistration | undefined
  /** The live write authorizer; absent while writes are disabled. */
  private authorizer: WriteAuthorizer | undefined
  /** Cached resolved config; invalidated on any loader/volatile-update. */
  private cachedConfig?: ResolvedConfig
  /**
   * The plugin's own diagnostics record: ring, threshold, and the sink every
   * instrumented seam holds. Public so the remote endpoints (and the tools,
   * for degradation facts) can read it without a second service.
   */
  readonly diagnostics = new DiagnosticsRecorder()
  /** Last observed probe connectivity; `undefined` until the first probe, so the initial state always records. */
  private lastProbeConnected: boolean | undefined = undefined

  constructor(ctx: Context, config: Config | Options = {}) {
    super(ctx, 'zotero')
    createSubagentGuard(ctx, this.diagnostics)
    // Diagnostics come first: the exporter is a process-wide tap disposed
    // with this fiber, filtering this subtree's logger names into the ring.
    // Both spellings match: the explicit `zotero.*` names the seams choose,
    // and the fiber-derived `zotero-service` spelling under which Cordis
    // reports this fiber's own lifecycle failures. `levels.default` at DEBUG
    // defeats the INFO-only fallback that silently drops warn/debug
    // harness-wide, so even a plain `ctx.logger.error` from anywhere in the
    // subtree is recorded.
    ctx.logger.exporter({
      colors: false,
      levels: { default: LOGGER_LEVEL.DEBUG },
      export: (message) => {
        if (!loggerNameMatches(message.name)) return
        // Admit by the cheap type mapping first: a below-threshold emission
        // never pays the serialize/limit conversion.
        if (!this.diagnostics.admits(diagnosticLevelOf(message.type))) return
        this.diagnostics.push(logMessageToPush(message))
      },
    })
    // Fail the load loud on a violating entry; the same gate vetoes
    // violating settings commits in `internal/config` below. A load-time
    // rejection is deliberately not logged into the ring: the ring dies with
    // this fiber, so the record nobody can read would be pretend work, and
    // the veto path below is the rejection a reader can actually observe.
    const resolved = resolveConfig(config)
    this.diagnostics.setThreshold(resolved.debug ? 'debug' : 'info')
    this.entry = toLiveEntry(config)
    this.resultDelivery = new ResultDelivery(
      ctx,
      () => this.config,
      this.diagnostics.sink,
      (session, jobId) =>
        this.sourceProjectionHandle?.stateOf(session).ledger.researchJobs?.[`:` + jobId],
    )
    this.researchStore = new ResearchStore(ctx)
    ctx.effect(() => () => this.researchStore.close(), 'zotero: research store teardown')
    ctx.effect(() => () => this.bm25Ranker.dispose(), 'zotero: lexical ranker teardown')
    ctx.on(
      'session/event',
      (session, event) => {
        if (event.type !== 'tool/result' && event.type !== 'tool/ptc-dispatch') return
        const data = asRecord(event.data)
        const message = asRecord(data?.message)
        const meta = asRecord(data?.meta)
        if (
          message?.isError === true ||
          data?.isError === true ||
          meta?.researchOriginSessionId !== session.id
        )
          return
        const scope = meta.researchScope
        const scopeId = meta.researchRecordedScopeId
        const callId = event.type === 'tool/result' ? message?.toolCallId : data?.subCallId
        if (
          (scope !== 'workspace' && scope !== 'profile') ||
          typeof scopeId !== 'string' ||
          typeof callId !== 'string'
        )
          return
        const commit = researchCommit.safeParse(meta.researchCommit)
        if (!commit.success) return
        void this.researchStore
          .confirmOrigin(scope, scopeId, commit.data, {
            sessionId: session.id,
            callId,
            seq: event.seq,
            formatVersion: session.header.version,
            settledAt: event.time,
          })
          .catch(() => ctx.logger.warn('Could not record the settled research revision origin.'))
      },
      { global: true },
    )
    this.jobRunner = new ZoteroJobRunner(
      () => ctx.get('jobs'),
      this.diagnostics.sink,
      () => this.resultDelivery,
    )
    const initialConfig = this.config
    this.buildTransport(initialConfig)
    installServiceConfigLifecycle(ctx, {
      diagnostics: this.diagnostics,
      initialConfig,
      configOf: () => this.config,
      invalidateConfig: () => {
        const prior = this.config
        this.cachedConfig = undefined
        const current = this.config
        if (
          prior.provider !== current.provider ||
          prior.maxFulltextChars !== current.maxFulltextChars
        )
          this.fulltextSnapshots.clear()
      },
      applyTransportConfig: (config) => {
        try {
          this.buildTransport(config)
          this.transportFailure = undefined
        } finally {
          this.libraryChanges.resync()
        }
      },
      reconcileWriteSurface: (config) => this.reconcileWriteTools(config.writeEnabled),
      onApplyFailure: (error) => {
        this.transportFailure = errorMessageOf(error)
      },
    })
    registerPromptSection(ctx, () => {
      if (!this.config.writeEnabled) return 'disabled'
      return this.writeSurfaceEnabled() ? 'ready' : 'failed'
    })
    ctx.effect(
      () => () => {
        for (const dispose of this.writeToolDisposes) dispose()
        this.writeToolDisposes = []
        this.readTools?.dispose()
        this.fulltextSnapshots.clear()
      },
      'zotero: dynamic tools teardown',
    )
    installShellWriteDenial(ctx, () => this.config, this.diagnostics)
    installToolDiagnostics(ctx, this.diagnostics)
    installParameterCorrection(ctx, [...ZOTERO_TOOL_NAMES, PARSED_SEARCH_TOOL])
    this.readTools = registerReadTools(ctx, this, this.resultDelivery)
    registerResultRoute(ctx, this.resultDelivery)
    ctx.effect(() => () => this.libraryChanges.close(), 'zotero: library change stream')
    ctx.effect(
      () => async () => {
        await this.jobRunner.killAll('zotero service disposed')
      },
      'zotero: job teardown',
    )
    // The literature trail is a required session projection: the registry is
    // declared in `static inject`, so a composition without it fails before
    // this constructor runs. The handle is the only source of the fold; no
    // headless or chat-window fallback exists.
    const generation = ++this.sourceProjectionGeneration
    this.sourceProjectionState = { state: 'pending' }
    this.sourceProjectionReady = (async () => {
      try {
        const handle = await this.ctx.sessionProjections.register(
          this.sourceLedgerProjection.definition,
        )
        if (this.sourceProjectionGeneration !== generation) {
          await handle.dispose()
          return
        }
        this.sourceProjectionHandle = handle
        this.sourceProjectionState = { state: 'ready' }
      } catch (error: unknown) {
        if (this.sourceProjectionGeneration === generation) {
          this.sourceProjectionState = {
            state: 'failed',
            code: ZOTERO_SOURCE_PROJECTION_FAILED,
          }
        }
        this.diagnostics.sink.error('projection.register', errorMessageOf(error))
      }
    })()
    void this.sourceProjectionReady
    ctx.effect(
      () => () => {
        this.sourceProjectionGeneration++
        const handle = this.sourceProjectionHandle
        this.sourceProjectionReady = undefined
        this.sourceProjectionHandle = undefined
        // The trail's fold cache goes with the registration: nothing can read
        // it after the handle is disposed, and holding a session's frozen
        // views past the plugin's lifetime is exactly what the ownership rule
        // forbids.
        this.sourceLedgerProjection.dispose()
        return handle?.dispose()
      },
      'zotero: source projection teardown',
    )
    registerResearchSkills(
      ctx,
      CORE_SOPS,
      [...RESEARCH_WORKFLOWS, RESEARCH_COORDINATOR_SKILL],
      () => this.config,
    )
    registerResearchTool(ctx, this)
    // The status channel: the Remote service binds the wire namespace, and
    // the strict manifest claims its endpoints. See typert.ts for why the
    // manifest self-registers through ctx.inject(['typert']).
    new ZoteroRuntime(ctx)
    ctx.inject(['typert'], (host) => {
      // register() is itself a fiber-scoped effect: the manifest unwinds with
      // this inject fiber on unload, and no wrapper effect is needed.
      host.typert.register(TYPERT_MANIFEST)
    })
    // A plugin that ships its own settings page owns that page's presentation;
    // the automatic schema-generated one would be a second, conflicting
    // surface for the same namespace (`packages/settings/settings/README.md`).
    ctx.inject(['settings'], (settingsCtx) => {
      settingsCtx.effect(() => settingsCtx.settings.configure({ auto: false }, ctx.fiber))
    })
    this.reconcileWriteTools(this.config.writeEnabled)
  }

  /**
   * The currently effective configuration, read live from the entry's
   * volatile references on every access, so tools that call this per request
   * see settings edits without a restart. Commits only land after passing
   * {@link resolveConfig} (load gate + `internal/config` veto), so the read
   * observes accepted values. Schemastery is not re-applied here; see
   * {@link readResolvedConfig}.
   * @returns the live resolved config.
   */
  get config(): ResolvedConfig {
    if (this.cachedConfig === undefined) {
      this.cachedConfig = readResolvedConfig(this.entry)
    }
    return this.cachedConfig
  }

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
  async revokeWriteGrant(): Promise<{ removed: boolean }> {
    if (this.authorizer === undefined) return await revokePersistedGrant(this.credentials())
    return await this.authorizer.revoke()
  }

  /**
   * The live write capability, read through {@link config} on every call.
   * Cross-component admission checks (the scholarly save tool) use it so a
   * disabled write surface never appears in a model step's tool set.
   * @returns whether writes are enabled in the current configuration.
   */
  writeEnabled(): boolean {
    return this.config.writeEnabled
  }

  /**
   * Whether the write tools are registered right now. Components that follow
   * the registry read this: config intent can be true before the transport and
   * registration exist.
   * @returns whether the write-tool registrations are live.
   */
  writeSurfaceEnabled(): boolean {
    return (
      this.transportFailure === undefined &&
      this.writeSurfaceFailure === undefined &&
      this.writeToolDisposes.length > 0
    )
  }

  /**
   * Wait until the required registration attempt settles, then report its
   * state. Registration failures latch `failed`; the awaited promise always
   * settles normally.
   */
  async sourceProjectionStatus(signal: AbortSignal): Promise<ZoteroStatusView['sourceProjection']> {
    signal.throwIfAborted()
    const ready = this.sourceProjectionReady
    if (ready === undefined) return { state: 'pending' }
    await this.awaitRegistrationOrAbort(ready, signal)
    signal.throwIfAborted()
    return this.sourceProjectionState
  }

  async researchState(
    session: Session,
    signal: AbortSignal,
  ): Promise<{
    index: ResearchIndex
    budget: SourceLedgerProjectionState['ledger']['researchBudget']
  }>
  async researchState(
    session: Session,
    signal: AbortSignal,
    requireIndex: false,
  ): Promise<{
    index?: ResearchIndex
    budget: SourceLedgerProjectionState['ledger']['researchBudget']
  }>
  async researchState(session: Session, signal: AbortSignal, requireIndex = true) {
    const status = await this.sourceProjectionStatus(signal)
    const handle = this.sourceProjectionHandle
    if (status.state !== 'ready' || handle === undefined) {
      throw new ZoteroError(
        'The literature-trail projection is unavailable.',
        ZOTERO_CAPABILITY_UNAVAILABLE,
      )
    }
    const state = handle.stateOf(session)
    const index = requireIndex ? this.sourceLedgerProjection.researchOf(state) : undefined
    index?.bindSession(String(session.header.id), state.session === undefined)
    return {
      ...(index && { index }),
      budget: state.ledger.researchBudget,
    }
  }

  /** Read a page from the required `zoteroSources` projection handle. */
  async sourceWorkspacePage(
    session: Session,
    signal: AbortSignal,
    request: ZoteroSourcePageRequestView,
    offset: number,
    limit: number,
  ): Promise<{
    readonly revision: number
    readonly page: ReturnType<SourceLedgerProjection['pageOf']>
  }> {
    const status = await this.sourceProjectionStatus(signal)
    const handle = this.sourceProjectionHandle
    if (status.state !== 'ready' || handle === undefined) {
      throw new ZoteroError(
        'The literature-trail projection is unavailable.',
        ZOTERO_CAPABILITY_UNAVAILABLE,
      )
    }
    signal.throwIfAborted()
    const state = handle.stateOf(session)
    const durableScope =
      request.target.kind.startsWith('research') &&
      request.researchScope !== undefined &&
      request.researchScope !== 'session'
        ? request.researchScope
        : undefined
    let revision = session.seq - 1
    let page: ReturnType<SourceLedgerProjection['pageOf']>
    if (durableScope && request.target.kind.startsWith('research')) {
      const location = await resolveResearchLocation(this.ctx, session, durableScope)
      const target = request.target as Extract<
        ZoteroSourcePageRequestView['target'],
        { kind: 'research' | 'research-list' | 'research-history' }
      >
      if (target.kind === 'research-list') {
        const result = await this.researchStore.summaryPage(
          durableScope,
          location.id,
          offset,
          limit,
        )
        revision = result.revision
        page =
          request.revision !== undefined && request.revision !== revision
            ? undefined
            : pageResearchSummaries(result.items, result.total)
      } else if (target.kind === 'research-history') {
        const result = await this.researchStore.historyPage(
          durableScope,
          location.id,
          target.id,
          offset,
          limit,
        )
        revision = result.revision
        page =
          request.revision !== undefined && request.revision !== revision
            ? undefined
            : result.total === 0
              ? undefined
              : pageResearchHistory(result.items, result.total)
      } else {
        const result = await this.researchStore.loadArtifactPage(
          durableScope,
          location.id,
          target.id,
          target.revision,
        )
        revision = result.revision
        page =
          request.revision !== undefined && request.revision !== revision
            ? undefined
            : pageResearchArtifacts(result.index, target, offset, limit)
      }
    } else {
      page =
        request.revision !== undefined && request.revision !== revision
          ? undefined
          : this.sourceLedgerProjection.pageOf(
              state,
              request.target,
              offset,
              limit,
              request.currentServerId,
            )
    }
    return { revision, page }
  }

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
  async sourcePage(
    request: ZoteroSourcePageRequestView,
    signal: AbortSignal,
  ): Promise<ZoteroSourcePageResultView> {
    return await readSourcePage(this.ctx, request, signal)
  }

  async researchRevision(
    session: Session,
    scope: ResearchScope,
    id: string,
    revision: string,
    signal: AbortSignal,
  ) {
    const index =
      scope === 'session'
        ? (await this.researchState(session, signal)).index
        : await resolveResearchLocation(this.ctx, session, scope).then(
            async (location) =>
              (await this.researchStore.loadArtifactPage(scope, location.id, id, revision)).index,
          )
    signal.throwIfAborted()
    return { index, snapshot: index?.get(id, revision) }
  }

  async confirmLegacyResearchOrigin(
    session: Session,
    scope: Exclude<ResearchScope, 'session'>,
    commit: import('./sources/research-model.js').ResearchCommit,
    event: import('./sources/research-model.js').ResearchEvent,
    authorized: () => boolean,
  ): Promise<void> {
    const location = await resolveResearchLocation(this.ctx, session, scope)
    await this.researchStore.confirmOrigin(scope, location.id, commit, event, true, authorized)
  }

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
  async locatePassage(
    request: ZoteroLocatePassageRequestView,
    signal: AbortSignal,
    session?: Session,
  ): Promise<ZoteroLocatePassageResultView> {
    const text = request.text.trim()
    if (text.length < 12 || text.length > 2_000)
      throw new ZoteroError('Locate text must be 12 to 2,000 characters.', ZOTERO_INVALID_ARGUMENT)
    const limit = request.limit ?? 5
    signal.throwIfAborted()
    if (request.scope === 'session') {
      const status = await this.sourceProjectionStatus(signal)
      const handle = this.sourceProjectionHandle
      if (session === undefined || status.state !== 'ready' || handle === undefined)
        throw new ZoteroError(
          'The literature-trail projection is unavailable.',
          ZOTERO_CAPABILITY_UNAVAILABLE,
        )
      const workspace = this.sourceLedgerProjection.fullWorkspaceOf(handle.stateOf(session))
      return { candidates: locateProjectionEvidence(workspace, text, limit) }
    }
    const provider = this.resolveProvider()
    if (!(provider instanceof LocalApiProvider))
      throw new ZoteroError(
        'Passage location requires the Zotero Local API provider.',
        ZOTERO_PROVIDER_UNAVAILABLE,
      )
    this.requireCapability(provider, 'retrieve')
    const installed = this.installedPassageLocator
    const located =
      installed === undefined ? [] : await installed.locate({ query: text, limit, signal })
    if (located.length > 0) return { candidates: located.slice(0, limit) }

    return measurePerformance(this.diagnostics.sink, 'locate.passage', () =>
      this.locateLibraryFallback(provider, text, limit, signal),
    )
  }

  private async locateLibraryFallback(
    provider: LocalApiProvider,
    text: string,
    limit: number,
    signal: AbortSignal,
  ): Promise<ZoteroLocatePassageResultView> {
    signal.throwIfAborted()
    const search = await this.search(
      {
        query: text,
        mode: 'everything',
        scope: { kind: 'library' },
        sort: 'dateModified',
        direction: 'desc',
        offset: 0,
        limit: 8,
      },
      signal,
      { includeSupplemental: false },
    )
    const batches = await mapWithConcurrency(
      search.items.slice(0, 8),
      2,
      async (item, workerSignal): Promise<PassageLocateCandidate[]> => {
        workerSignal.throwIfAborted()
        try {
          const ref = parseSupportedRef(item.ref, ['item'])
          const result = await provider.retrieveLocalEvidence(
            {
              mode: 'evidence',
              ref,
              query: text,
              sources: ['annotation', 'note', 'fulltext', 'abstract'],
              passages: 3,
            },
            workerSignal,
          )
          return result.evidence.flatMap((evidence): PassageLocateCandidate[] => {
            const useComment =
              evidence.matchedFields?.includes('comment') &&
              !evidence.matchedFields.includes('text')
            const matchedText = useComment ? evidence.comment : evidence.text
            if (!matchedText?.trim()) return []
            const excerpt = passageExcerpt(matchedText, text)
            const location = evidenceLocation(evidence, useComment ? 'comment' : 'text', excerpt)
            if (location === undefined) return []
            return [
              {
                ref: item.ref,
                sourceRef: evidence.sourceRef,
                ...location,
                title: clipUtf16Prefix(item.title, 500),
                ...excerpt.preview,
                matchKind: evidence.matchKind,
              },
            ]
          })
        } catch (error) {
          workerSignal.throwIfAborted()
          if (isNotFoundError(error)) return []
          throw error
        }
      },
      { signal },
    )
    const seen = new Set<string>()
    const candidates = batches
      .flat()
      .filter((candidate) => {
        const key = passageKey(candidate)
        if (seen.has(key)) return false
        seen.add(key)
        return true
      })
      .sort((left, right) => rankOf(left) - rankOf(right))
    return { candidates: candidates.slice(0, limit) }
  }

  /** Wait for the registration fiber, converting an aborted signal into a rejection. */
  private async awaitRegistrationOrAbort(
    registration: PromiseLike<unknown>,
    signal: AbortSignal,
  ): Promise<void> {
    await raceWithSignal(registration, signal)
  }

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
  private buildTransport(config: ResolvedConfig): void {
    this.readGate.setLimit(config.maxInFlightRequests)
    const client = new ZoteroHttpClient({
      gate: this.readGate,
      baseUrl: config.baseUrl,
      timeoutMs: config.timeoutMs,
      maxResponseBytes: config.maxResponseBytes,
      maxInFlight: config.maxInFlightRequests,
      sink: this.diagnostics.sink,
    })
    const writeEnabled = config.writeEnabled
    const writer =
      writeEnabled || config.userWriteEnabled
        ? new ZoteroWriteHttpClient({
            baseUrl: config.baseUrl,
            timeoutMs: config.timeoutMs,
            maxResponseBytes: config.maxResponseBytes,
            authorizeDeadlineMs: config.writeAuthorizeDeadlineMs,
            gate: this.writeGate,
            sink: this.diagnostics.sink,
            isCurrent: () => this.config === config,
          })
        : undefined
    const authorizer =
      writer === undefined
        ? undefined
        : new WriteAuthorizer({
            leaseGate: this.authorizationLeaseGate,
            promptBudget: this.authorizationPromptBudget,
            client: writer,
            credentials: () => this.credentials(),
            persistKey: () => this.config.writePersistKey,
          })
    const authorizerInstance = authorizer
    // The status probe reports the grant through the authorizer when writes are
    // on (provider preference: it also holds this process's in-memory key), and
    // reads the credential record directly when they are off — the settings row
    // must be able to revoke a grant that predates the switch.
    const readGrant = async (serverId: string): Promise<boolean> =>
      await persistedGrantBoundTo(this.credentials(), serverId)
    const provider = new LocalApiProvider({
      client,
      searchCacheRoot: dshCachePath('zotero-filtered-search', 'v1'),
      limits: () => localProviderLimits(this.config),
      ...(writer === undefined ? {} : { writer }),
      ...(authorizerInstance === undefined ? {} : { authorizer: authorizerInstance }),
      sink: this.diagnostics.sink,
      fulltextEnhancer: () => this.installedFulltextEnhancer,
      evidenceRanker: () => this.evidenceRanker(),
      readGrant,
    })
    // The swap is synchronous: registerProvider installs the new provider
    // under the stable id before this releases the old registration (whose
    // identity-checked disposer then no-ops), so a caller between the two
    // steps — and a construction failure before either — never sees zero
    // providers.
    const previousDispose = this.registerProvider(provider, { replace: true })
    this.providerDispose?.()
    this.providerDispose = previousDispose
    this.authorizer = authorizerInstance
    this.diagnostics.sink.info('transport.built', 'Zotero transport stack built', { writeEnabled })
  }

  /**
   * Register or retire the write tools as `writeEnabled` flips. When the
   * flag is off the tools are absent from the model's surface entirely. A
   * tool that can only ever answer "write capability is disabled" would
   * invite the model to retry it. Runs once at construction and again on
   * every structural volatile-update.
   */
  private reconcileWriteTools(enabled: boolean): void {
    const retrySurface = this.writeSurfaceFailure !== undefined
    // A failed transport cannot expose write tools even when the config flag
    // still says enabled: the fields keep their committed values for recovery,
    // while the model-facing surface follows the live transport state.
    const canExpose = enabled && this.transportFailure === undefined
    if (
      this.ctx.fiber.state !== FIBER_STATE.ACTIVE &&
      this.ctx.fiber.state !== FIBER_STATE.LOADING
    ) {
      for (const dispose of this.writeToolDisposes) dispose()
      this.writeToolDisposes = []
      return
    }
    let registrationFailed = false
    try {
      if (canExpose && this.writeToolDisposes.length === 0) {
        this.writeToolDisposes = registerWriteTools(this.ctx, this)
      } else if (!canExpose && this.writeToolDisposes.length > 0) {
        for (const dispose of this.writeToolDisposes) dispose()
        this.writeToolDisposes = []
      }
    } catch (error) {
      registrationFailed = true
      this.writeSurfaceFailure = errorMessageOf(error)
      for (const dispose of this.writeToolDisposes) dispose()
      this.writeToolDisposes = []
      this.ctx.logger.warn('zotero: write tool registration failed')
      this.ctx.logger.warn(error)
    }
    const active = this.writeToolDisposes.length > 0
    const changed =
      this.lastWriteSurfaceActive !== undefined && this.lastWriteSurfaceActive !== active
    // Record the surface before notifying listeners: the host runs every
    // listener and then throws an AggregateError for synchronous failures, so
    // a throwing listener must leave the committed state intact.
    this.lastWriteSurfaceActive = active
    if (changed || retrySurface) {
      try {
        this.ctx.emit('zotero/write-enabled', active)
        if (!registrationFailed) this.writeSurfaceFailure = undefined
      } catch (error) {
        this.writeSurfaceFailure = errorMessageOf(error)
        this.ctx.logger.warn('zotero: a zotero/write-enabled listener failed')
        this.ctx.logger.warn(error)
      }
    }
  }

  /**
   * The host credentials seam, resolved lazily: a composition without a
   * credentials service keeps write grants in memory only, and the plugin
   * never hard-depends on the seam being mounted.
   */
  private credentials(): CredentialProvider | undefined {
    return this.ctx.get('credentials')
  }

  /**
   * Register a provider into the seam. Effect-scoped: unloading the
   * registering fiber removes the provider. With `{replace: true}` a provider
   * under an already-registered id is a swap, not a duplicate: the transport
   * rebuild replaces its own provider across config reloads.
   * @throws {ZoteroError} `ZOTERO_PROVIDER_UNAVAILABLE` on a duplicate id
   *   without the replace option.
   * @returns the registration disposer.
   */
  registerProvider(provider: ZoteroProvider, options?: { replace?: boolean }): () => void {
    if (this.providers.has(provider.id) && options?.replace !== true) {
      throw new ZoteroError(
        `A Zotero provider with id "${provider.id}" is already registered.`,
        ZOTERO_PROVIDER_UNAVAILABLE,
      )
    }
    const providers = this.providers
    return this.ctx.effect(() => {
      if (provider.id === this.config.provider) this.fulltextSnapshots.clear()
      providers.set(provider.id, provider)
      return () => {
        // Only remove the registration this effect installed: a transport
        // rebuild swaps a newer provider under the same id, and this older
        // disposer must not delete it.
        if (providers.get(provider.id) === provider) {
          providers.delete(provider.id)
          if (provider.id === this.config.provider) this.fulltextSnapshots.clear()
        }
      }
    }, 'zotero.registerProvider()')
  }

  /**
   * Connectivity probe: the only health check. Ordinary calls fail with typed errors instead.
   * @param signal - caller cancellation; forwarded to the provider.
   * @returns live connectivity facts for the configured provider.
   */
  async status(signal?: AbortSignal): Promise<ZoteroStatus> {
    if (this.transportFailure !== undefined) {
      signal?.throwIfAborted()
      return {
        providerId: this.config.provider,
        endpoint: new URL(this.config.baseUrl).host,
        connected: false,
        diagnosis: `Zotero transport is unavailable: ${this.transportFailure}`,
        transport: { state: 'failed', code: 'ZOTERO_TRANSPORT_FAILED' },
        ...(this.writeSurfaceFailure === undefined
          ? {}
          : {
              writeSurface: {
                state: 'degraded' as const,
                code: 'ZOTERO_WRITE_SURFACE_FAILED' as const,
              },
            }),
        userWriteEnabled: this.config.userWriteEnabled,
      }
    }
    const status = await this.resolveProvider().status(signal)
    // Record flips only: a flapping connection shows as a short list of
    // transitions instead of one entry per probe, and the first probe always
    // records because `lastProbeConnected` starts unset.
    if (status.connected !== this.lastProbeConnected) {
      this.diagnostics.sink.info(
        'probe.changed',
        status.connected
          ? 'Zotero connected'
          : `Zotero unreachable: ${status.diagnosis ?? 'unknown reason'}`,
        { connected: status.connected },
      )
      this.lastProbeConnected = status.connected
    }
    return {
      ...status,
      userWriteEnabled: this.config.userWriteEnabled,
      ...(this.writeSurfaceFailure === undefined
        ? {}
        : {
            writeSurface: {
              state: 'degraded' as const,
              code: 'ZOTERO_WRITE_SURFACE_FAILED' as const,
            },
          }),
    }
  }

  /**
   * Discover candidates; the provider resolves scopes and serves the compact records.
   * @param request - the search request with scope, mode, filters, and pagination.
   * @param signal - caller cancellation; forwarded to the provider.
   * @param options - the caller's search policy (supplement, cache generation).
   * @returns the resolved scope plus the compact hit records and pagination facts.
   */
  async search(
    request: ZoteroSearchRequest,
    signal: AbortSignal | undefined,
    options: ZoteroSearchOptions,
  ): Promise<ZoteroSearchResult> {
    const provider = this.resolveProvider()
    this.requireCapability(provider, 'search')
    const search = this.requireMethod(provider, 'search')
    return await search(request, signal, options)
  }

  /**
   * Read one item's metadata plus optionally requested child content.
   * @param request - the item ref and the child kinds to include.
   * @param signal - caller cancellation; forwarded to the provider.
   * @returns the normalized item detail.
   */
  async get(request: ZoteroGetRequest, signal?: AbortSignal): Promise<ZoteroItemDetail> {
    const provider = this.resolveProvider()
    this.requireCapability(provider, 'metadata')
    const getItem = this.requireMethod(provider, 'getItem')
    return await getItem(request, signal)
  }

  /** Internal read authority for the enrichment-owned parsed Markdown index. */
  parsedSearchProvider(): Pick<
    LocalApiProvider,
    'parsedSearchAuthority' | 'parsedSearchAttachment' | 'parsedSearchAttachments'
  > {
    return this.parsedLibraryProvider()
  }

  parsePdfProvider(): Pick<LocalApiProvider, 'parsePdfCatalog' | 'parsePdfLibraries'> {
    return this.parsedLibraryProvider()
  }

  ambiguityProvider(): LocalApiProvider {
    const provider = this.resolveProvider()
    if (!(provider instanceof LocalApiProvider))
      throw new ZoteroError(
        'Structured selection requires the Zotero Local API provider.',
        ZOTERO_CAPABILITY_UNAVAILABLE,
      )
    return provider
  }

  private parsedLibraryProvider(): LocalApiProvider {
    const provider = this.resolveProvider()
    if (!(provider instanceof LocalApiProvider))
      throw new ZoteroError(
        'Parsed library search requires the Zotero Local API provider.',
        ZOTERO_CAPABILITY_UNAVAILABLE,
      )
    return provider
  }

  /** Apply the same complete-file projection to an enrichment-owned read tool. */
  readonly wrapReadTool: ToolWrapper = (definition) => this.resultDelivery.wrap(definition)

  /** Read multiple item refs with bounded concurrency and per-ref outcomes. */
  async getBatch(
    request: ZoteroGetBatchRequest,
    signal?: AbortSignal,
  ): Promise<ZoteroGetBatchResult> {
    const provider = this.resolveProvider()
    this.requireCapability(provider, 'metadata')
    const getBatch = this.requireMethod(provider, 'getBatch')
    return await getBatch(request, signal)
  }

  /** Match external reference fingerprints against local Zotero metadata. */
  async matchReferences(
    request: ZoteroMatchReferencesRequest,
    signal?: AbortSignal,
  ): Promise<ZoteroMatchReferencesResult> {
    const provider = this.resolveProvider()
    this.requireCapability(provider, 'metadata')
    const match = this.requireMethod(provider, 'matchReferences')
    return await match(request, signal)
  }

  /**
   * Read one page of a single child kind without re-reading the parent.
   * @param request - the item/attachment ref, kind, and page window.
   * @param signal - caller cancellation; forwarded to the provider.
   * @returns the normalized child page.
   */
  async childPage(request: ZoteroChildPageRequest, signal?: AbortSignal): Promise<ZoteroChildPage> {
    const provider = this.resolveProvider()
    this.requireCapability(provider, 'metadata')
    const childPage = this.requireMethod(provider, 'getChildPage')
    return await childPage(request, signal)
  }

  /**
   * Install or withdraw the optional document-enrichment enhancer.
   * Called by `dsh-zotero/enrichment` from a fiber-scoped effect, so unmounting
   * the row clears the slot. Passing `undefined` is the withdrawal.
   * @param enhancer - the enhancer to use, or none.
   */
  setFulltextEnhancer(enhancer: FulltextEnhancer | undefined): void {
    if (this.installedFulltextEnhancer !== enhancer) this.fulltextSnapshots.clear()
    this.installedFulltextEnhancer = enhancer
  }

  /**
   * The full-text enhancer in force: the installed row's, or none.
   *
   * The slot is the core's one hand-off for optional full-text acquisition.
   * `scholarly_read` reads it here rather than reaching for the enrichment
   * component's public field, so every consumer sees the same installed
   * instance and a future constraint on the slot covers both tools.
   * @returns the installed enhancer, or undefined while the row is absent.
   */
  fulltextEnhancer(): FulltextEnhancer | undefined {
    return this.installedFulltextEnhancer
  }

  /**
   * Install or withdraw the optional evidence-ranking strategy. Called by
   * `dsh-zotero/enrichment` from a fiber-scoped effect, so unmounting the row
   * restores the core's lexical ranker. Passing `undefined` is the withdrawal.
   * @param ranker - the strategy to use, or none.
   */
  setEvidenceRanker(ranker: EvidenceRanker | undefined): void {
    this.installedEvidenceRanker = ranker
  }

  /**
   * The ranking strategy in force: the installed one, or the core's own
   * lexical ranker while none is installed. Read per request, so a settings
   * flip or a component mount applies to the next call without a rebuild.
   * @returns the strategy `zotero_retrieve` must rank through.
   */
  evidenceRanker(): EvidenceRanker {
    return this.installedEvidenceRanker ?? this.bm25Ranker
  }

  /**
   * Install or withdraw the optional parsed-index passage locator. Called by
   * `dsh-zotero/enrichment` from a fiber-scoped effect; passing `undefined`
   * restores the core's Zotero-fulltext fallback.
   * @param locator - the locator to use, or none.
   */
  setPassageLocator(locator: PassageLocator | undefined): void {
    this.installedPassageLocator = locator
  }

  /**
   * The passage locator in force, read per request so mounting or unmounting
   * the enrichment row applies to the next call without a rebuild.
   * @returns the installed locator, or undefined for the core fallback.
   */
  passageLocator(): PassageLocator | undefined {
    return this.installedPassageLocator
  }

  /**
   * The live full-text chunk boundaries passage ranking cuts on, read by both
   * `zotero_retrieve` and `scholarly_read`. One settings edit moves every
   * passage boundary; a caller without this core uses the config schema
   * defaults.
   * @returns the word and character ceilings per passage.
   */
  evidenceChunkLimits(): { readonly chunkWords: number; readonly chunkChars: number } {
    return {
      chunkWords: this.config.fulltextChunkWords,
      chunkChars: this.config.maxEvidenceChars,
    }
  }

  /**
   * The live inline-delivery budget in tokens, read by both the result
   * delivery and the tools that decide whether a complete document is worth
   * persisting to spill storage. One settings edit moves every spill
   * threshold; a caller without this core uses the config schema default.
   * @returns the per-result inline token budget.
   */
  inlineResultTokenBudget(): number {
    return this.config.maxInlineResultTokens
  }

  /**
   * Resolve an attachment ref to its on-disk file or linked URL.
   * @param ref - the item or attachment ref to resolve.
   * @param signal - caller cancellation; forwarded to the provider.
   * @returns the verified file path or linked URL.
   */
  async attachment(ref: ZoteroObjectRef, signal?: AbortSignal): Promise<ZoteroAttachmentLocation> {
    const provider = this.resolveProvider()
    this.requireCapability(provider, 'attachments')
    const getAttachmentLocation = this.requireMethod(provider, 'getAttachmentLocation')
    return await getAttachmentLocation(ref, signal)
  }

  /**
   * Resolve an attachment ref string for the Typert Remote caller.
   * @param ref - the item or attachment ref string to resolve.
   * @param signal - caller cancellation; forwarded to the provider.
   * @returns the resolved location view with local file path or web URL.
   */
  async resolveAttachment(
    ref: string,
    signal?: AbortSignal,
  ): Promise<ZoteroAttachmentLocationView> {
    const parsedRef = parseRef(ref)
    const loc = await this.attachment(parsedRef, signal)
    return {
      ref: loc.ref,
      ...(loc.parentRef === undefined ? {} : { parentRef: loc.parentRef }),
      kind: loc.kind,
      title: loc.title,
      contentType: loc.contentType,
      ...(loc.kind === 'file' ? { path: loc.path } : { url: loc.url }),
    }
  }

  /**
   * Gather ranked evidence passages for one item across the requested sources,
   * or read one document (bounded by maxFulltextChars) in windows under `mode:"fulltext"`.
   * @param request - the mode, the item ref or fulltext source, and its bounds.
   * @param signal - caller cancellation; forwarded to the provider.
   * @param spill - optional whole-document spill for fulltext-mode reads.
   * @returns the bounded ranked evidence or one fulltext window.
   */
  retrieve(
    request: ZoteroEvidenceRetrieveRequest,
    signal?: AbortSignal,
  ): Promise<ZoteroEvidenceRetrieveResult>
  retrieve(
    request: ZoteroFulltextRetrieveRequest,
    signal?: AbortSignal,
    spill?: import('./fulltext-spill.js').FulltextSpillSink,
    sessionId?: string,
  ): Promise<ZoteroFulltextRetrieveResult>
  async retrieve(
    request: ZoteroRetrieveRequest,
    signal?: AbortSignal,
    spill?: import('./fulltext-spill.js').FulltextSpillSink,
    sessionId?: string,
  ): Promise<ZoteroRetrieveResult> {
    const provider = this.resolveProvider()
    // Retrieve and changes consume full-text sources internally; the public
    // domain gate is the capability for the requested operation, not a raw-text method.
    this.requireCapability(provider, 'retrieve')
    const retrieve = this.requireMethod(provider, 'retrieve')
    if (request.mode !== 'fulltext') return await retrieve(request, signal)
    if ('complete' in request && 'consistency' in request && request.consistency === 'snapshot')
      throw new ZoteroError(
        'complete cannot be combined with snapshot consistency.',
        ZOTERO_INVALID_ARGUMENT,
      )
    if ('complete' in request || request.consistency !== 'snapshot')
      return await retrieve(request, signal, spill)
    if (sessionId === undefined || sessionId === '' || !(provider instanceof LocalApiProvider))
      throw snapshotExpired()
    const generationIsCurrent = this.fulltextSnapshots.capture()
    return await provider.retrieve(request, signal, spill, {
      registry: this.fulltextSnapshots,
      sessionId,
      current: () =>
        generationIsCurrent() &&
        this.config.provider === provider.id &&
        this.providers.get(provider.id) === provider &&
        provider.capabilities.has('retrieve'),
    })
  }

  /**
   * Export citations, a bibliography, or translator formats for the requested items.
   * @param request - the item refs and the export format plus optional style/locale.
   * @param signal - caller cancellation; forwarded to the provider.
   * @param onProgress - optional progress reporter.
   * @returns per-ref citations or the joined export text.
   */
  async export(
    request: ZoteroExportRequest,
    signal?: AbortSignal,
    onProgress?: (progress: ZoteroProgressEvent) => void,
  ): Promise<ZoteroExportResult> {
    const provider = this.resolveProvider()
    this.requireCapability(provider, 'citation')
    const doExport = this.requireMethod(provider, 'export')
    return await doExport(request, signal, onProgress)
  }

  /**
   * Export rendered text/citations for the requested items, without the
   * tool-side per-document itemization. This is the text arm the library
   * panel's export endpoint serves; the tool keeps {@link export}.
   * @param request - the item refs and the export format plus optional style/locale.
   * @param signal - caller cancellation; forwarded to the provider.
   * @param onProgress - optional progress reporter.
   * @returns per-ref citations or the rendered export text.
   */
  async exportText(
    request: ZoteroExportRequest,
    signal?: AbortSignal,
    onProgress?: (progress: ZoteroProgressEvent) => void,
  ): Promise<ZoteroExportTextResult> {
    const provider = this.resolveProvider()
    this.requireCapability(provider, 'citation')
    const doExport = this.requireMethod(provider, 'exportText')
    return await doExport(request, signal, onProgress)
  }

  async collectionPath(
    request: ZoteroCollectionPathRequestView,
    signal?: AbortSignal,
  ): Promise<ZoteroCollectionPathResultView> {
    const provider = this.resolveProvider()
    this.requireCapability(provider, 'browse')
    return this.requireMethod(provider, 'collectionPath')(request, signal)
  }

  async browse(request: ZoteroBrowseRequest, signal?: AbortSignal): Promise<ZoteroBrowseResult> {
    const provider = this.resolveProvider()
    this.requireCapability(provider, 'browse')
    const browse = this.requireMethod(provider, 'browse')
    return await browse(request, signal)
  }

  /**
   * Diff the library against a local transaction version.
   * @param request - the baseline version and the resource kinds to diff.
   * @param signal - caller cancellation; forwarded to the provider.
   * @param onProgress - optional progress reporter.
   * @returns changed/deleted keys plus the library's current version.
   */
  async changes(
    request: ZoteroChangesRequest,
    signal?: AbortSignal,
    onProgress?: (progress: ZoteroProgressEvent) => void,
  ): Promise<ZoteroChangesResult> {
    const provider = this.resolveProvider()
    this.requireCapability(provider, 'changes')
    const changes = this.requireMethod(provider, 'changes')
    return await changes(request, signal, onProgress)
  }

  /**
   * Shared dispatch for personal library writes: capability and provider
   * checks, agent approval when applicable, and execution.
   */
  /** Reject a write source whose switch is off before provider or approval work. */
  private assertWriteSourceEnabled(source: ZoteroWriteCall['source']): void {
    const owner = source === 'owner-submitted'
    const agent = source === undefined || source === 'agent-approved'
    const enabled = owner ? this.config.userWriteEnabled : agent ? this.config.writeEnabled : false
    if (!enabled)
      throw new ZoteroError(
        'Zotero writes were disabled before the operation was sent.',
        ZOTERO_CAPABILITY_UNAVAILABLE,
      )
  }

  private async dispatchWrite<M extends ZoteroWriteMethod>(
    call: ZoteroWriteCall,
    methodName: M,
    request: Parameters<NonNullable<ZoteroProvider[M]>>[0],
    preflight?: ZoteroWritePreflight,
    beforeCommit?: (signal: AbortSignal) => Promise<void>,
  ): Promise<Awaited<ReturnType<NonNullable<ZoteroProvider[M]>>> | ZoteroWriteDeclined> {
    // Pin the resolved configuration used to prepare and approve this write;
    // the getter returns a new object after any config invalidation.
    const plannedConfig = this.config
    this.requireWriteSurface()
    this.assertWriteSourceEnabled(call.source)
    const provider = this.resolveProvider()
    this.requireCapability(provider, 'write')
    // Method presence before the plan card: a provider that cannot serve the
    // write must not spend the user's approval on a call that cannot run.
    const method = this.requireMethod(provider, methodName)
    assertWritePayload(request, plannedConfig.writeFieldMaxChars, plannedConfig.writeNoteMaxChars)
    if (call.source === 'owner-submitted' && this.ctx.invocation?.peer.principal.kind !== 'owner')
      throw new ZoteroError(
        'Direct Zotero writes require an owner Remote invocation.',
        ZOTERO_WRITE_APPROVAL_UNAVAILABLE,
      )
    let executionRequest = request
    let approvalCall = call
    if (preflight !== undefined) {
      const checked = await this.requireMethod(provider, 'preflightWrite')(
        preflight,
        call.exec.signal,
      )
      if (preflight.operation === 'metadata') {
        if (checked?.kind !== 'metadata')
          throw new ZoteroError('Metadata review is unavailable.', ZOTERO_UNEXPECTED)
        executionRequest = { ...request, approvedMetadata: checked.approval } as typeof request
        approvalCall = { ...call, plan: checked.plan }
      } else if (preflight.operation === 'annotation-update') {
        // The plan names the instance and the version the approval was granted
        // for; both ride to the execution so a switch is caught before any
        // write, not after it.
        if (checked?.kind !== 'annotation-update')
          throw new ZoteroError('Annotation review is unavailable.', ZOTERO_UNEXPECTED)
        executionRequest = {
          ...request,
          approvedVersion: checked.target.version,
          approvedServerId: checked.target.serverId,
        } as typeof request
        approvalCall = { ...call, plan: checked.plan }
      } else if (checked?.kind === 'collection-delete') {
        const target = checked.target
        executionRequest = { ...request, approvedTarget: target } as typeof request
        approvalCall = {
          ...call,
          plan: [
            ...call.plan
              .split('\n')
              .filter((line) => !line.startsWith('- Descendant collections:')),
            `- Resolved target: ${target.ref}`,
            `- Zotero instance: ${target.serverId}`,
            `- Target version: ${target.version}`,
            `- Library version: ${target.libraryVersion}`,
            `- Descendant collections: ${target.descendants.length} exact targets`,
            `- Exact descendants: ${
              target.descendants.length === 0
                ? 'none'
                : target.descendants
                    .map(({ ref, version }) => `${ref} (version ${version})`)
                    .join(', ')
            }`,
          ].join('\n'),
        }
      } else if (checked?.kind === 'create-collection') {
        executionRequest = {
          ...request,
          approvedServerId: checked.target.serverId,
          ...(checked.target.parentKey === undefined
            ? {}
            : { approvedParentKey: checked.target.parentKey }),
        } as typeof request
        approvalCall = {
          ...call,
          plan: [
            call.plan,
            `- Zotero instance: ${checked.target.serverId}`,
            `- Parent collection: ${checked.target.parentKey ?? 'top-level'}`,
          ].join('\n'),
        }
      } else if (checked?.kind === 'note-update') {
        executionRequest = {
          ...request,
          item: parseRef(checked.target.ref),
          approvedVersion: checked.target.version,
          approvedServerId: checked.target.serverId,
        } as typeof request
        approvalCall = {
          ...call,
          plan: [
            call.plan,
            `- Resolved note target: ${checked.target.ref}`,
            `- Zotero instance: ${checked.target.serverId}`,
            `- Approved note version: ${checked.target.version}`,
          ].join('\n'),
        }
      } else if (checked?.kind === 'item-delete') {
        const target = checked.target
        const requestedTarget = (request as ZoteroBatchItemsRequest).approvedDeleteTarget
        if (
          requestedTarget !== undefined &&
          JSON.stringify(requestedTarget) !== JSON.stringify(target)
        )
          throw new ZoteroError(
            'The item or its children changed after the Trash preview. Refresh the item and confirm again.',
            ZOTERO_WRITE_CONFLICT,
          )
        executionRequest = {
          ...request,
          delete: [parseRef(target.ref)],
          approvedDeleteTarget: requestedTarget ?? target,
        } as typeof request
        approvalCall = {
          ...call,
          plan: [
            call.plan,
            `- Exact item target: ${target.ref}`,
            `- Zotero instance: ${target.serverId}`,
            `- Item version: ${target.version}`,
            `- Child objects to move to Trash: ${target.descendants.length}`,
            ...target.descendants.map(({ ref, version }) => `- ${ref} (version ${version})`),
          ].join('\n'),
        }
      }
    }
    const approval =
      call.source === 'owner-submitted'
        ? { approved: true as const }
        : await this.approveWrite(approvalCall)
    if (!approval.approved)
      return {
        kind: 'declined',
        stage: approval.stage,
        ...(approval.feedback === undefined ? {} : { feedback: approval.feedback }),
      }
    const invoke = method as (
      req: Parameters<NonNullable<ZoteroProvider[M]>>[0],
      signal?: AbortSignal,
    ) => Promise<Awaited<ReturnType<NonNullable<ZoteroProvider[M]>>>>
    const approvedProvider = provider
    const source = call.source === 'owner-submitted' ? 'owner' : 'agent'
    const relatedRef =
      methodName === 'createAnnotations'
        ? formatRef((executionRequest as ZoteroCreateAnnotationsRequest).attachment)
        : undefined
    try {
      const result = await runWriteOperation(this.writeOperationGate, call.exec.signal, (signal) =>
        (async () => {
          if (this.config !== plannedConfig || this.resolveProvider() !== approvedProvider)
            throw new ZoteroError(
              'Zotero write configuration changed before the write was sent. Review the operation again.',
              ZOTERO_WRITE_CONFLICT,
            )
          if (
            call.source === 'owner-submitted'
              ? !this.config.userWriteEnabled
              : !this.config.writeEnabled
          )
            throw new ZoteroError(
              'Zotero writes were disabled before the operation was sent.',
              ZOTERO_CAPABILITY_UNAVAILABLE,
            )
          await beforeCommit?.(signal)
          return await invoke(executionRequest, signal)
        })(),
      )
      for (const change of writeEffects(result, source, relatedRef))
        this.libraryChanges.publish(change)
      return result
    } catch (error) {
      if (error instanceof ZoteroWriteCommitUnknownError) {
        this.libraryChanges.publish(
          uncertainWrite(source, [
            ...(error.completedRefs ?? []),
            ...(error.unverifiedRefs ?? []),
            ...(error.receipt?.ref ? [error.receipt.ref] : []),
          ]),
        )
      }
      throw error
    }
  }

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
  async createNote(
    request: ZoteroCreateNoteRequest,
    call: ZoteroWriteCall,
  ): Promise<ZoteroCreateNoteCommittedOutcome | ZoteroWriteDeclined> {
    return await this.dispatchWrite(call, 'createNote', request)
  }

  /**
   * Update one item's tags (add/remove in one write).
   * @param request - the item ref and the tags to add/remove.
   * @param call - the asking write call: its plan and its tool run.
   * @returns the merged tag list, the actual additions/removals, and versions,
   *   or `declined` when the user did not approve the plan.
   */
  async updateItemTags(
    request: ZoteroUpdateItemTagsRequest,
    call: ZoteroWriteCall,
  ): Promise<ZoteroUpdateItemTagsOutcome | ZoteroWriteDeclined> {
    return await this.dispatchWrite(call, 'updateItemTags', request)
  }

  async updateNote(
    request: ZoteroUpdateNoteRequest,
    call: ZoteroWriteCall,
  ): Promise<ZoteroUpdateNoteOutcome> {
    return await this.dispatchWrite(call, 'updateNote', request, {
      operation: 'updateNote',
      request,
    })
  }

  async modifyNote(request: ZoteroModifyNoteRequest, call: ZoteroWriteCall) {
    return await this.dispatchWrite(call, 'modifyNote', request)
  }

  /**
   * Update one item's collection membership (add/remove in one write).
   * @param request - the item ref and the collections to add/remove.
   * @param call - the asking write call: its plan and its tool run.
   * @returns the resulting collections, the actual additions/removals, and versions,
   *   or `declined` when the user did not approve the plan.
   */
  async updateItemCollections(
    request: ZoteroUpdateItemCollectionsRequest,
    call: ZoteroWriteCall,
  ): Promise<ZoteroUpdateItemCollectionsOutcome | ZoteroWriteDeclined> {
    return await this.dispatchWrite(call, 'updateItemCollections', request, {
      operation: 'updateItemCollections',
      request,
    })
  }

  async updateCollection(
    request: ZoteroUpdateCollectionRequest,
    call: ZoteroWriteCall,
  ): Promise<ZoteroUpdateCollectionOutcome> {
    return await this.dispatchWrite(call, 'updateCollection', request)
  }

  /**
   * Create a collection, optionally under a parent.
   * @param request - the name and the optional parent ref or name.
   * @param call - the asking write call: its plan and its tool run.
   * @returns the created collection, or `declined` when not approved.
   */
  async createCollection(
    request: ZoteroCreateCollectionRequest,
    call: ZoteroWriteCall,
  ): Promise<ZoteroCreateCollectionCommittedOutcome | ZoteroWriteDeclined> {
    return await this.dispatchWrite(call, 'createCollection', request, {
      operation: 'createCollection',
      request,
    })
  }

  /**
   * Delete a collection by ref or name.
   * @param request - the collection ref or name.
   * @param call - the asking write call: its plan and its tool run.
   * @returns the deletion receipt, or `declined` when not approved.
   */
  async deleteCollection(
    request: ZoteroDeleteCollectionRequest,
    call: ZoteroWriteCall,
  ): Promise<ZoteroDeleteCollectionOutcome | ZoteroWriteDeclined> {
    return await this.dispatchWrite(call, 'deleteCollection', request, {
      operation: 'deleteCollection',
      request,
    })
  }

  /** Resolve the collection subtree the owner must confirm before deletion. */
  async previewCollectionDelete(
    collection: ZoteroObjectRef,
    signal?: AbortSignal,
  ): Promise<ZoteroDeleteCollectionTarget> {
    if (!this.config.userWriteEnabled)
      throw new ZoteroError('Direct Zotero writes are disabled.', ZOTERO_CAPABILITY_UNAVAILABLE)
    this.requireWriteSurface()
    const provider = this.resolveProvider()
    this.requireCapability(provider, 'write')
    const result = await this.requireMethod(provider, 'preflightWrite')(
      { operation: 'deleteCollection', request: { collection: formatRef(collection) } },
      signal,
    )
    if (result?.kind !== 'collection-delete')
      throw new ZoteroError(
        'Zotero could not prepare a collection deletion preview.',
        ZOTERO_UNEXPECTED,
      )
    return result.target
  }

  /**
   * Create a bibliographic item from the closed field set.
   * @param request - the itemType plus title/url/date/doi/abstract/publicationTitle/creators.
   * @param call - the asking write call: its plan and its tool run.
   * @returns the created item, or `declined` when not approved.
   */
  async createItem(
    request: ZoteroCreateItemRequest,
    call: ZoteroWriteCall,
  ): Promise<ZoteroCreateItemCommittedOutcome | ZoteroWriteDeclined> {
    return await this.dispatchWrite(call, 'createItem', request)
  }

  async createAnnotations(
    request: ZoteroCreateAnnotationsRequest,
    call: ZoteroWriteCall,
    beforeCommit?: (signal: AbortSignal) => Promise<void>,
  ): Promise<ZoteroCreateAnnotationsResult | ZoteroWriteDeclined> {
    annotationCreateEntries(request)
    return await this.dispatchWrite(call, 'createAnnotations', request, undefined, beforeCommit)
  }

  async deleteAnnotation(
    request: ZoteroDeleteAnnotationRequest,
    call: ZoteroWriteCall,
  ): Promise<ZoteroDeleteAnnotationResult | ZoteroWriteDeclined> {
    return await this.dispatchWrite(call, 'deleteAnnotation', request)
  }

  /**
   * Update one item's scalar metadata fields.
   * @param request - the item ref and the closed-set field updates.
   * @param call - the asking write call: its plan and its tool run.
   * @returns the changed fields and versions, or `declined` when not approved.
   */
  async updateItem(
    request: ZoteroUpdateItemRequest,
    call: ZoteroWriteCall,
  ): Promise<ZoteroUpdateItemOutcome | ZoteroWriteDeclined> {
    if (call.source === 'owner-submitted' && request.clear !== undefined)
      throw new ZoteroError('Clearing metadata requires Agent review.', ZOTERO_INVALID_ARGUMENT)
    return await this.dispatchWrite(
      call,
      'updateItem',
      request,
      call.source === 'owner-submitted'
        ? undefined
        : request.item.kind === 'item'
          ? { operation: 'metadata', request }
          : request.item.kind === 'annotation'
            ? { operation: 'annotation-update', request }
            : undefined,
    )
  }

  /**
   * Delete tags library-wide. Irreversible.
   * @param request - the tag names to delete.
   * @param call - the asking write call: its plan and its tool run.
   * @returns the deletion receipt, or `declined` when not approved.
   */
  async deleteLibraryTags(
    request: ZoteroDeleteLibraryTagsRequest,
    call: ZoteroWriteCall,
  ): Promise<ZoteroDeleteLibraryTagsOutcome | ZoteroWriteDeclined> {
    return await this.dispatchWrite(call, 'deleteLibraryTags', request)
  }

  /**
   * Batch items operation: create/import, update metadata/tags/collections, delete.
   * @param request - the batch operations.
   * @param call - the asking write call: its plan and its tool run.
   * @returns the outcome describing created, updated, and deleted items, or declined.
   */
  async batchItems(
    request: ZoteroBatchItemsRequest,
    call: ZoteroWriteCall,
  ): Promise<ZoteroBatchItemsOutcome> {
    const metadata = isMetadataBatch(request)
    if (
      metadata &&
      (call.source === 'owner-submitted' ||
        (request.update?.length ?? 0) > this.config.writeListMaxItems)
    )
      throw new ZoteroError('Invalid metadata batch scope or size.', ZOTERO_INVALID_ARGUMENT)
    return await this.dispatchWrite(
      call,
      'batchItems',
      request,
      metadata ? { operation: 'metadata', request } : undefined,
    )
  }

  async previewItemTrash(
    item: ZoteroObjectRef,
    signal?: AbortSignal,
  ): Promise<ZoteroDeleteItemTarget> {
    if (!this.config.userWriteEnabled)
      throw new ZoteroError('Direct Zotero writes are disabled.', ZOTERO_CAPABILITY_UNAVAILABLE)
    this.requireWriteSurface()
    const provider = this.resolveProvider()
    this.requireCapability(provider, 'write')
    const result = await this.requireMethod(provider, 'preflightWrite')(
      { operation: 'deleteItem', request: { item } },
      signal,
    )
    if (result?.kind !== 'item-delete')
      throw new ZoteroError('Zotero could not prepare an item Trash preview.', ZOTERO_UNEXPECTED)
    return result.target
  }

  async trashItem(
    target: ZoteroDeleteItemTarget,
    call: ZoteroWriteCall,
  ): Promise<ZoteroBatchItemsOutcome> {
    const item = parseRef(target.ref)
    return await this.dispatchWrite(
      call,
      'batchItems',
      { delete: [item], approvedDeleteTarget: target },
      { operation: 'deleteItem', request: { item } },
    )
  }

  async restoreItems(
    request: ZoteroRestoreItemsRequest,
    call: ZoteroWriteCall,
  ): Promise<ZoteroRestoreItemsOutcome> {
    return await this.dispatchWrite(call, 'restoreItems', request)
  }

  async createSavedSearch(
    request: ZoteroCreateSavedSearchRequest,
    call: ZoteroWriteCall,
  ): Promise<ZoteroCreateSavedSearchOutcome> {
    return await this.dispatchWrite(call, 'createSavedSearch', request)
  }
  async updateSavedSearch(
    request: ZoteroUpdateSavedSearchRequest,
    call: ZoteroWriteCall,
  ): Promise<ZoteroUpdateSavedSearchOutcome> {
    return await this.dispatchWrite(call, 'updateSavedSearch', request)
  }
  async deleteSavedSearch(
    request: ZoteroDeleteSavedSearchRequest,
    call: ZoteroWriteCall,
  ): Promise<ZoteroDeleteSavedSearchOutcome> {
    return await this.dispatchWrite(call, 'deleteSavedSearch', request)
  }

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
  private async approveWrite(call: ZoteroWriteCall): Promise<WritePlanDecision> {
    const policy = await requestWriteApproval(this.ctx, call)
    this.diagnostics.sink.info('write.gate', `write policy decision: ${policy}`, {
      tool: call.exec.name,
    })
    if (policy === 'declined') return { approved: false, stage: 'session-approval' }
    if (policy === 'unavailable') {
      this.diagnostics.sink.error('write.gate', 'approval channel unavailable; write refused', {
        tool: call.exec.name,
      })
      throw new ZoteroError(WRITE_APPROVAL_UNAVAILABLE_MESSAGE, ZOTERO_WRITE_APPROVAL_UNAVAILABLE)
    }
    const approved = await askPlanApproval(this.ctx, call)
    this.diagnostics.sink.info(
      'write.gate',
      approved.approved ? 'plan review approved' : 'plan review declined',
      { tool: call.exec.name },
    )
    return approved
  }

  private resolveProvider(): ZoteroProvider {
    if (this.transportFailure !== undefined) {
      throw new ZoteroError(
        `Zotero transport is unavailable: ${this.transportFailure}`,
        ZOTERO_TRANSPORT_UNAVAILABLE,
      )
    }
    const provider = this.providers.get(this.config.provider)
    if (provider === undefined) {
      throw new ZoteroError(
        `No Zotero provider "${this.config.provider}" is registered.`,
        ZOTERO_PROVIDER_UNAVAILABLE,
      )
    }
    return provider
  }

  private requireWriteSurface(): void {
    if (this.writeSurfaceFailure !== undefined) {
      throw new ZoteroError(
        `Zotero writes are unavailable: ${this.writeSurfaceFailure}`,
        ZOTERO_WRITE_SURFACE_FAILED,
      )
    }
  }

  private requireCapability(provider: ZoteroProvider, capability: ZoteroCapability): void {
    if (!provider.capabilities.has(capability)) {
      this.diagnostics.sink.warn(
        'capability.denied',
        `Zotero provider "${provider.id}" does not support the ${capability} capability.`,
        { capability, provider: provider.id },
      )
      throw new ZoteroError(
        `Zotero provider "${provider.id}" does not support the ${capability} capability.`,
        ZOTERO_CAPABILITY_UNAVAILABLE,
      )
    }
  }

  /**
   * Second gate behind `requireCapability`: the method itself must exist.
   * A provider that declares a capability but leaves the method undefined is
   * miswired, so this fails with `ZOTERO_PROVIDER_UNAVAILABLE` (provider bug)
   * rather than the capability code (unsupported domain). The returned
   * function is bound to the provider so class-method `this` survives the
   * detachment.
   */
  private requireMethod<M extends ZoteroProviderMethod>(
    provider: ZoteroProvider,
    method: M,
  ): NonNullable<ZoteroProvider[M]> {
    const fn: unknown = provider[method]
    if (typeof fn !== 'function') {
      throw new ZoteroError(
        `Zotero provider "${provider.id}" declares support but does not implement ${method}.`,
        ZOTERO_PROVIDER_UNAVAILABLE,
      )
    }
    const bound = (fn as (...args: never[]) => unknown).bind(provider)
    return bound as NonNullable<ZoteroProvider[M]>
  }
}

export default ZoteroService
