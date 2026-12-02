import { createHash, randomUUID } from 'node:crypto'
import { createReadStream } from 'node:fs'
import { refFieldsOf } from '../ref-grammar.js'
import { acquireSlot, ConcurrencyGate } from '../concurrency.js'
import type { DisplayArtifactLookup } from './artifact-reads.js'
import {
  discardParsedDocument,
  listParsedDocuments,
  type ArtifactManagementDeps,
} from './artifact-management.js'
/**
 * Cordis Service plugin providing `ctx.enrichment`.
 *
 * The component exposes committed artifacts through a read-only
 * FulltextEnhancer. Explicit enrichment jobs acquire documents and submit them
 * to MinerU.
 *
 * **Dependency direction.** enrichment → core. The core defines the pure
 * `FulltextEnhancer` type and holds an optional slot; enrichment imports that
 * type and installs itself. The core never imports `src/enrichment/**`, owns no
 * MinerU transport, host table, or credentials, and keeps its loopback path
 * byte-for-byte unchanged when the slot is empty.
 *
 * **Cache before bytes.** `lookup` checks the source index before probing a
 * local attachment with stat or an indexed URL with HEAD. A hit only reads
 * local artifacts. The active-parse domain re-checks remote access, the
 * session, and the user's explicit submission of the one target before any
 * source probe or document acquisition; mounting the component is what
 * authorizes egress at all.
 *
 * **Failures propagate.** Configuration, authorization, source, protocol,
 * task, archive, and storage failures are explicit errors. The output path
 * is resolved before any document bytes are obtained or uploaded.
 * @module dsh-zotero/enrichment/service
 */

import { Context } from '@deepseek-ai/cordis'
// Type-only: brings the `ctx.settings` Context merge into this program.
import type {} from '@deepseek-ai/dsh-settings'
import { LRUCache } from 'lru-cache'
import { TypertRemoteService, type RemoteStream } from '@deepseek-ai/dsh-typert-protocol'
import {
  errorMessageOf,
  domainCall,
  ZOTERO_INVALID_ARGUMENT,
  ZOTERO_FILE_UNREADABLE,
  ZOTERO_ENRICHMENT_SEMANTIC_UNAVAILABLE,
  ZOTERO_PROVIDER_UNAVAILABLE,
  ZoteroError,
} from '../errors.js'
import {
  zoteroSemanticModelStatusRequestSchema,
  zoteroSemanticModelDownloadRequestSchema,
  zoteroSemanticModelCancelRequestSchema,
  zoteroSemanticModelDeleteRequestSchema,
  zoteroSemanticModelVerifyRequestSchema,
} from '../wire-schemas.js'
import type {
  ZoteroSemanticModelStatusRequestView,
  ZoteroSemanticModelStatusResultView,
  ZoteroSemanticModelDownloadRequestView,
  ZoteroSemanticModelDownloadResultView,
  ZoteroSemanticModelCancelRequestView,
  ZoteroSemanticModelCancelResultView,
  ZoteroSemanticModelDeleteRequestView,
  ZoteroSemanticModelDeleteResultView,
  ZoteroSemanticModelVerifyRequestView,
  ZoteroAttachmentLocationView,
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
  ZoteroBatchCatalogRequestView,
  ZoteroBatchCatalogView,
  ZoteroBatchPdfView,
  ZoteroBatchParseStatusRequestView,
  ZoteroBatchParseView,
  ZoteroParsedIndexStatusView,
  ZoteroSessionRequestView,
  ZoteroStartBatchParseRequestView,
} from '../contract.js'
import type { EnrichmentPreferences } from '../enrichment-preferences.js'
import { ZOTERO_ENRICHMENT_SERVICE_KEY, ZOTERO_SETTINGS_NAMESPACE } from '../settings-namespace.js'
import {
  isPdfCandidateContentType,
  type FulltextArtifactProvenance,
  type FulltextEnhancer,
  type FulltextEnhancerInput,
  type FulltextLookupResult,
  type FulltextPublicationObserver,
} from '../local/fulltext-enhancer.js'
import type { ArtifactId } from '../contract.js'
import { EnrichmentConfigSchema, resolveEnrichmentConfig, type EnrichmentConfig } from './config.js'
import {
  dnsAddressResolver,
  createPinnedDispatcher,
  publicFetch,
} from '../transport/connections.js'
import { MineruClient } from './transport.js'
import { hostSourceBytesDeps, probeSource } from './source-bytes.js'
import { resolveOutputDir } from './output-dir.js'
import {
  ParsedArtifactStore,
  type SourceIndexRecord,
  type StoredArtifactMeta,
} from './artifact-store.js'
import { resolveArtifactTarget } from './artifact-target.js'
import { ParseFlight, type parseOnce } from './parse-once.js'
import { parseDocument } from './parse-document.js'
import {
  DiskParseJobPersistence,
  EnrichmentParseJobs,
  type ParseJobPersistence,
} from './parse-jobs.js'
import { resolveMineruToken } from './credentials.js'
import { sourceKeyOf, stampMatches } from './source-stamp.js'
import { canonicalSourceIdentityOf } from './identity.js'
import { ParsedIndex } from './parsed-index.js'
import { registerParsedSearchTool } from './search-parsed-tool.js'
import { parseTargetOf } from './parse-target.js'
import { limitsFor, type ParsedArtifactMeta } from './types.js'
import {
  AttachmentResolutionCache,
  probeAttachments,
  storedMetadata,
  type ArtifactMetadataDeps,
} from './artifact-metadata.js'
import { resolveSemanticModelDir } from './model-dir.js'
import { ModelDownloadManager } from './model-downloader.js'
import { clearVerifiedSnapshots } from './model-bundle-inspector.js'
import {
  SemanticEmbedderLoader,
  semanticTargetOf,
  type RankingScope,
  semanticUnavailable,
  type SemanticModelTarget,
} from './semantic/loader.js'
import { semanticEvidenceRanker } from './semantic/ranker.js'
import { createPersistentVectorStore } from './semantic/persistent-vector-store.js'
import { admissionProfileOf } from './semantic/model-profiles.js'
import type { SemanticModelEntry, SemanticModelKey } from '../enrichment-model-catalog.js'
import {
  createVectorCache,
  vectorCacheIdentityDigestOf,
  type VectorCache,
  type VectorCacheIdentity,
} from './semantic/vector-cache.js'
import {
  bm25EvidenceRanker,
  type EvidenceRankRequest,
  type EvidenceRanker,
} from '../local/evidence-ranker.js'

declare module '@deepseek-ai/cordis' {
  interface Context {
    enrichment: EnrichmentService
  }
}

/**
 * One vector cache generation: the entries a single model identity owns.
 *
 * The cache outlives its admission active period and must outlive every scope
 * that was admitted against it: a switch or a teardown retires the generation,
 * and the last scope to release it disposes it. Disposing on the switch instead
 * handed an in-flight ranking a retired cache, which throws a bare `Error`.
 */
interface CacheGeneration {
  readonly digest: string
  readonly cache: VectorCache
  scopes: number
  retiring: boolean
}

/** One committed foreground ranking snapshot, fixed before source I/O. */
interface RankingSnapshot {
  readonly tier: SemanticModelKey
  readonly target: SemanticModelTarget
  readonly generation: CacheGeneration
  readonly loaderScope: RankingScope
  readonly config: ReturnType<typeof resolveEnrichmentConfig>
}

/**
 * The one vector-cache identity for a model. The generation digest and the
 * cache's own key both derive from it, so a new identity field cannot change
 * one and miss the other.
 */
const VECTOR_SCORING_VERSION = 'fixed-floor-margin-v1'

function vectorCacheIdentityOf(spec: SemanticModelEntry): VectorCacheIdentity {
  return {
    key: spec.key,
    physicalKey: spec.physicalKey,
    revision: spec.revision,
    dimension: spec.dimension,
    maxTokens: spec.maxTokens,
    pooling: spec.pooling,
    normalize: spec.normalize,
    queryPrefix: spec.queryPrefix,
    documentPrefix: spec.documentPrefix,
    scoringVersion: VECTOR_SCORING_VERSION,
    fileDigests: Object.fromEntries(spec.files.map((file) => [file.path, file.sha256])),
  }
}

/** Core service face enrichment needs: the two slots and the attachment resolver. */
interface EnrichmentCoreLink {
  setFulltextEnhancer(enhancer: FulltextEnhancer | undefined): void
  setEvidenceRanker(ranker: EvidenceRanker | undefined): void
  resolveAttachment(ref: string, signal?: AbortSignal): Promise<ZoteroAttachmentLocationView>
}

/** Host seams, injectable so a spec never opens a socket or writes to disk. */
interface EnrichmentServiceDeps {
  readonly client?: MineruClient
  readonly parse?: typeof parseOnce
  readonly store?: (config: EnrichmentPreferences, create: boolean) => Promise<ParsedArtifactStore>
  readonly flight?: ParseFlight
  readonly parsePersistence?: ParseJobPersistence
  readonly parsedIndex?: ParsedIndex
  /** The model-asset manager; tests inject a scripted one. */
  readonly downloads?: ModelDownloadManager
  /** The semantic loader factory; tests inject one with a controlled `open`. */
  readonly loader?: () => SemanticEmbedderLoader
}

/**
 * Wrap a bare error from a read-only artifact lookup. The lookup never talks
 * to MinerU, so the message must not borrow the parse task's wording: the
 * stored artifact could not be read from its own store. A ZoteroError already
 * carries its domain code and message, so it passes through unchanged.
 */
function artifactReadFailureOf(error: unknown): Error {
  return error instanceof ZoteroError
    ? error
    : new ZoteroError(
        `The stored parsed artifact could not be read: ${errorMessageOf(error)}`,
        ZOTERO_FILE_UNREADABLE,
        { cause: error },
      )
}

/**
 * A bounded read-through cache for whole committed documents.
 *
 * A `mode:"fulltext"` read walks one document one character window at a time,
 * and every window would otherwise re-resolve the artifact id and re-read
 * `full.md` from the store. The key is the artifact id and the store's write
 * counter. The fingerprint and generation are provenance on the cached value.
 * The cache is service-instance state,
 * never module state: it dies with the service, and an explicit discard
 * retires its entry alongside the readers it belongs to. An entry holds the
 * full artifactId hit (resolved source facts, provenance and Markdown), so a
 * hit answers a window read with no file I/O at all; the two-entry, 64 MiB
 * bound keeps the worst case at the size of two large parsed documents.
 */
interface CachedDocument {
  readonly text: string
  readonly format: 'markdown'
  readonly source: string
  readonly sourceKind: 'attachment' | 'url'
  readonly sourceLabel: string
  readonly attachmentRef?: string
  readonly provenance: FulltextArtifactProvenance
  readonly pageCount?: number
}

class DocumentCache {
  static readonly MAX_ENTRIES = 2
  static readonly MAX_BYTES = 64 * 1024 * 1024

  private readonly entries = new LRUCache<string, CachedDocument>({
    max: DocumentCache.MAX_ENTRIES,
    // ttlAutopurge keeps an idle entry from holding 64 MiB indefinitely; the
    // identity key already guarantees freshness, so the TTL is memory hygiene.
    ttl: DOCUMENT_CACHE_TTL_MS,
    ttlAutopurge: true,
  })

  hit(cacheKey: string, storeWrites: number): CachedDocument | undefined {
    return this.entries.get(documentCacheKeyOf(cacheKey, storeWrites))
  }

  put(cacheKey: string, storeWrites: number, hit: CachedDocument): void {
    if (Buffer.byteLength(hit.text, 'utf8') > DocumentCache.MAX_BYTES) return
    this.entries.set(documentCacheKeyOf(cacheKey, storeWrites), hit)
  }

  /** Drop one artifact's entries: a discard retires readers and cache together. */
  retire(cacheKey: string): void {
    for (const key of [...this.entries.keys()]) {
      if (key.startsWith(`${cacheKey}:`)) this.entries.delete(key)
    }
  }
}

/** How long an untouched document stays cached; idle-timeout, not freshness. */
const DOCUMENT_CACHE_TTL_MS = 120_000

/**
 * The cache key of one committed document: the artifact id and the store's
 * write counter. The counter is the one invalidation signal that covers every
 * commit path — a re-parse publishes through the same store — so the
 * fingerprint and generation do not need to ride in the key; the cached
 * entry's provenance states the identity it was read for.
 */
function documentCacheKeyOf(cacheKey: string, storeWrites: number): string {
  return `${cacheKey}:${storeWrites}`
}

export class EnrichmentService extends TypertRemoteService {
  static readonly Config = EnrichmentConfigSchema

  private readonly client: MineruClient
  private readonly storeFactory: (
    config: EnrichmentPreferences,
    create: boolean,
  ) => Promise<ParsedArtifactStore>
  private readonly resolveAttachment: EnrichmentCoreLink['resolveAttachment']
  private readonly parsing: EnrichmentParseJobs
  private readonly management: ArtifactManagementDeps
  private readonly parsedIndex: ParsedIndex
  private readonly artifactDiscards = new ConcurrencyGate(4)
  private readonly pdfCatalogs = new LRUCache<
    string,
    {
      sessionId: string
      pdfs: readonly ZoteroBatchPdfView[]
    }
  >({ max: 16, ttl: 30 * 60_000, updateAgeOnGet: true })

  /** The enhancer installed into the core. Stable identity for cleanup. */
  public readonly enhancer: FulltextEnhancer

  /** The resident embedder holder: one model at a time, released on disposal. */
  private loader: SemanticEmbedderLoader | undefined

  /** The model-asset manager: status, download, cancel, verify, per service. */
  private readonly downloads: ModelDownloadManager

  /** One bounded vector cache per model identity, ref-counted by admitted scopes. */
  private vectorCache: CacheGeneration | undefined

  /** The pending idle recycle for the resident model, restarted per admission. */
  private semanticIdleTimer: ReturnType<typeof setTimeout> | undefined

  /**
   * Restart the idle-recycle clock for the resident model. `retire()` marks
   * the instance retiring rather than disposing it: a ranking still holding
   * this scope keeps its model until it releases, exactly as the loader
   * documents, while the next admission opens a fresh instance.
   */
  private armSemanticIdleRecycle(
    idleTimeoutMs: number,
    loader: SemanticEmbedderLoader,
    target: SemanticModelTarget,
  ): void {
    clearTimeout(this.semanticIdleTimer)
    this.semanticIdleTimer = undefined
    if (idleTimeoutMs <= 0) return
    this.semanticIdleTimer = setTimeout(() => {
      this.semanticIdleTimer = undefined
      loader.retire(target)
    }, idleTimeoutMs)
    this.semanticIdleTimer.unref?.()
  }

  /**
   * The whole-document read-through cache behind `zotero_retrieve
   * mode:"fulltext"`: one lookup per window would otherwise re-read
   * meta.json and full.md for every window of the same document.
   */
  private readonly documents = new DocumentCache()

  /**
   * The badge-probe memo: one attachment resolution per ref per listing, so a
   * second page does not resolve the rows the first page already asked about.
   * Cleared on teardown with the other owned state.
   */
  private readonly attachmentResolutions = new AttachmentResolutionCache()

  /** Builds one loader per core-injection generation; tests inject a controlled one. */
  private readonly loaderFactory: () => SemanticEmbedderLoader

  /**
   * The ranker installed into the core. It reads the live config on every
   * call: disabled, it *is* the core's lexical ranker; enabled, it is the
   * hybrid one over the selected model, and a model that cannot serve fails
   * the call rather than degrading silently.
   */
  readonly liveEvidenceRanker: EvidenceRanker

  constructor(
    ctx: Context,
    public config: EnrichmentConfig = {},
    deps: EnrichmentServiceDeps = {},
  ) {
    super(ctx, ZOTERO_ENRICHMENT_SERVICE_KEY, { namespace: ZOTERO_SETTINGS_NAMESPACE })
    this.parsedIndex = deps.parsedIndex ?? new ParsedIndex()
    ctx.on('agent/disposed', ({ agent }) => {
      for (const [id, catalog] of this.pdfCatalogs)
        if (catalog.sessionId === agent.session.id) this.pdfCatalogs.delete(id)
    })
    this.downloads = deps.downloads ?? new ModelDownloadManager()
    this.loaderFactory = deps.loader ?? (() => new SemanticEmbedderLoader())
    this.client =
      deps.client ??
      new MineruClient({
        resolver: dnsAddressResolver,
        dispatcher: createPinnedDispatcher,
        fetch: publicFetch,
      })
    this.storeFactory =
      deps.store ?? (async (config, create) => await this.storeFor(config, create))
    this.resolveAttachment = async (ref, signal) => {
      const core = ctx.get('zotero')
      if (core === undefined) {
        throw new ZoteroError(
          'The Zotero service is not composed; a local attachment cannot be resolved.',
          ZOTERO_PROVIDER_UNAVAILABLE,
        )
      }
      return await core.resolveAttachment(ref, signal)
    }
    // The archive admission follows the configured reader limits. The policy is
    // read on every admission, so a configuration change applies to the next
    // operation without rebuilding the coordinator.
    const flight =
      deps.flight ?? new ParseFlight(() => resolveEnrichmentConfig(this.config).artifactReader)
    const persistence = deps.parsePersistence ?? new DiskParseJobPersistence()
    this.parsing = new EnrichmentParseJobs(ctx, {
      config: () => resolveEnrichmentConfig(this.config),
      resolveAttachment: this.resolveAttachment,
      store: async (config) => await this.storeFactory(config, false),
      execute: async ({ input, config, generation, signal, onProgress }) =>
        await parseDocument(
          input,
          {
            config,
            generation,
            client: this.client,
            store: async (snapshot) => await this.storeFactory(snapshot, true),
            ...(deps.parse !== undefined ? { parse: deps.parse } : {}),
            flight,
            resolveAttachment: this.resolveAttachment,
            resolveToken: async (reference) => await resolveMineruToken(ctx, reference),
            onProgress,
            ...(deps.store === undefined
              ? {
                  onCommitted: async (store, artifactId) => {
                    try {
                      await this.parsedIndex.publish(store, artifactId)
                    } catch (error) {
                      // The artifact and source publication have already succeeded.
                      // The next search can reconcile the derived index from disk.
                      ctx.logger?.warn?.(`parsed index publication: ${errorMessageOf(error)}`)
                    }
                  },
                }
              : {}),
          },
          signal,
        ),
      displayCandidate: async (input, config, signal, targetLabel, record) => {
        try {
          return await this.displayCandidate(input, config, signal, targetLabel, record)
        } catch (error) {
          if (signal.aborted) throw signal.reason
          throw artifactReadFailureOf(error)
        }
      },
      metadata: async (config, request, signal) => {
        try {
          return await storedMetadata(this.metadataDeps(config), config, request, signal)
        } catch (error) {
          if (signal.aborted) throw signal.reason
          throw artifactReadFailureOf(error)
        }
      },
      probe: async (config, request, signal) => {
        try {
          return await probeAttachments(this.metadataDeps(config), config, request, signal)
        } catch (error) {
          if (signal.aborted) throw signal.reason
          throw artifactReadFailureOf(error)
        }
      },
      persistence,
    })
    this.management = {
      store: async (config, create) => await this.storeFactory(config, create),
      config: () => resolveEnrichmentConfig(this.config),
      persistence,
      jobs: this.parsing,
      removeSearchIndex: (root, artifactId) => this.parsedIndex.discard(root, artifactId),
    }
    // One admitted snapshot per foreground read. `admit()` runs before any
    // source I/O and fixes config, target, calibration and model generation;
    // `rank()` consumes the scope's own loader handle and cache generation, so
    // an unmount or a switch cannot release either while this request is still
    // ranking.
    const snapshots = new Map<symbol, RankingSnapshot>()

    const snapshotOf = (): RankingSnapshot | undefined => {
      const cfg = resolveEnrichmentConfig(this.config)
      if (!cfg.enableSemanticSearch) return undefined
      const target = semanticTargetOf(cfg, (physicalKey, configuredDir) =>
        resolveSemanticModelDir(physicalKey, configuredDir),
      )
      const spec = target.spec
      const loader = this.loader
      if (loader === undefined) {
        // Semantic ranking on with no core composed: fail closed instead of
        // degrading to lexical results behind the operator's back.
        throw new ZoteroError(
          'Semantic ranking is enabled but no model loader is installed; the enrichment component needs the zotero core.',
          ZOTERO_ENRICHMENT_SEMANTIC_UNAVAILABLE,
        )
      }
      // Admission fixes the model generation first: a closed loader throws here,
      // before this call can create a cache generation nobody would release.
      const loaderScope = loader.scope(target)
      // Every admitted scope restarts the idle clock: once no ranking has run
      // for the configured interval, the resident model is released and the
      // next admission re-opens it from disk. `0` opts out of recycling.
      this.armSemanticIdleRecycle(cfg.semanticIdleTimeoutMs, loader, target)
      // The vector cache is bound to the physical model identity: a different
      // revision or inference contract must not reuse another tier's vectors.
      const identity = vectorCacheIdentityOf(spec)
      const digest = vectorCacheIdentityDigestOf(identity)
      return {
        tier: spec.key,
        target,
        generation: this.acquireCacheGeneration(digest, identity),
        loaderScope,
        config: cfg,
      }
    }
    this.liveEvidenceRanker = {
      admit: () => {
        const snapshot = snapshotOf()
        const id = Symbol('ranking-scope')
        if (snapshot !== undefined) snapshots.set(id, snapshot)
        return {
          handle: id,
          release: () => {
            const held = snapshots.get(id)
            snapshots.delete(id)
            if (held === undefined) return
            held.loaderScope.release()
            this.releaseCacheGeneration(held.generation)
          },
        }
      },
      rank: async (request: EvidenceRankRequest) => {
        const admitted = request.scope === undefined ? undefined : snapshots.get(request.scope)
        const snapshot = admitted ?? snapshotOf()
        if (snapshot === undefined) return await bm25EvidenceRanker.rank(request)
        try {
          const store = request.chunks.some(({ artifact }) => artifact !== undefined)
            ? await this.storeFactory(snapshot.config, false)
            : undefined
          return await semanticEvidenceRanker({
            embedder: (signal) => snapshot.loaderScope.embedder(signal),
            profile: () => admissionProfileOf(snapshot.tier),
            vectorCache: snapshot.generation.cache,
            sink: ctx.get('zotero')?.diagnostics?.sink,
            ...(store === undefined
              ? {}
              : { persistentVectors: createPersistentVectorStore(store.root) }),
          }).rank(request)
        } catch (error) {
          // A cancelled request keeps its own reason; anything else that the
          // model layer throws is a fail-closed semantic error, never a bare
          // `Error` escaping into a retrieve.
          if (request.signal?.aborted === true) throw request.signal.reason ?? error
          throw semanticUnavailable(error)
        } finally {
          // A direct rank() without an admitted scope borrowed both handles;
          // release them in the same order an admitted scope does.
          if (admitted === undefined) {
            snapshot.loaderScope.release()
            this.releaseCacheGeneration(snapshot.generation)
          }
        }
      },
    }

    this.enhancer = {
      lookup: async (input, signal, observe) =>
        await this.lookup(input, signal, undefined, observe),
      lookupArtifact: async (artifactId, signal, observe) =>
        await this.lookupArtifact(artifactId, signal, observe),
    }

    // This component ships its own settings page; the schema-generated page
    // would be a second, conflicting surface for the same namespace. The
    // policy belongs to this plugin's own fiber, not to the zotero-injection
    // child, and it must be registered even when the core is not composed.
    ctx.inject(['settings'], (settingsCtx) => {
      settingsCtx.effect(() => settingsCtx.settings.configure({ auto: false }, ctx.fiber))
    })

    // The component-level teardown: abort every owned download and release
    // the resident embedder and the vector cache, whether or not the core is
    // composed. Accepted scopes drain on their own release, exactly as the
    // loader documents. The owned workers are allSettled so a failing one
    // cannot skip the model and cache release: those hold real resources
    // (an ONNX session, vectors) and outlive any single job's cleanup.
    ctx.effect(() => async () => {
      this.pdfCatalogs.clear()
      const settled = await Promise.allSettled([
        this.parsing.dispose().finally(() => this.parsedIndex.close()),
        this.downloads.dispose(),
      ])
      for (const outcome of settled) {
        if (outcome.status === 'rejected')
          ctx.logger?.warn?.(`enrichment teardown: ${errorMessageOf(outcome.reason)}`)
      }
      this.retireActiveCache()
      // The idle recycle must not outlive the registration it was armed by.
      clearTimeout(this.semanticIdleTimer)
      this.semanticIdleTimer = undefined
      // The bundle inspector's verification memo is process-wide state filled
      // by this registration; clear it so an unmounted row leaves no memory
      // behind for addresses it no longer serves.
      clearVerifiedSnapshots()
      // The probe memo answers for the Zotero instance this registration was
      // serving; an unmounted row keeps none of those answers.
      this.attachmentResolutions.clear()
      const loader = this.loader
      this.loader = undefined
      if (loader !== undefined) await loader.dispose()
    })

    ctx.inject(['zotero', 'tools'], (scoped) => {
      registerParsedSearchTool(
        scoped,
        async (request, signal) => {
          const config = resolveEnrichmentConfig(this.config)
          const store = await this.storeFactory(config, false)
          return await this.parsedIndex.search(
            {
              store,
              sink: ctx.get('zotero')?.diagnostics?.sink,
              provider: () => {
                const core = ctx.get('zotero')
                if (core === undefined)
                  throw new ZoteroError(
                    'The Zotero service is unavailable.',
                    ZOTERO_PROVIDER_UNAVAILABLE,
                  )
                return core.parsedSearchProvider()
              },
              probe: async (ref, record, meta, callSignal) => {
                const target = parseTargetOf({ kind: 'attachment', ref })
                const maxBytes = limitsFor(meta.mode).maxBytes
                const resolved = await this.resolveAttachment(ref, callSignal)
                const stamp = await probeSource(
                  { ...target.input, resolvedAttachment: resolved },
                  maxBytes,
                  hostSourceBytesDeps(this.resolveAttachment, this.client),
                  callSignal,
                )
                if (!stampMatches(record.stamp, stamp)) return false
                if (refFieldsOf(meta.identity)?.serverId !== undefined) return true
                // A legacy, unqualified ref is not proof of instance identity.
                // Verify its local PDF before binding the artifact to this instance.
                if (
                  resolved.kind !== 'file' ||
                  resolved.path === undefined ||
                  stamp.kind !== 'file'
                )
                  return false
                const hash = createHash('sha256')
                let bytes = 0
                for await (const chunk of createReadStream(resolved.path, {
                  end: maxBytes,
                  signal: callSignal,
                })) {
                  bytes += chunk.byteLength
                  hash.update(chunk)
                }
                return bytes === stamp.size && hash.digest('hex') === meta.contentFingerprint
              },
            },
            request,
            signal,
          )
        },
        scoped.zotero.wrapReadTool,
      )
    })

    // Install the enhancer and the ranking strategy into the core, and
    // withdraw both on disposal. The injected effect is fiber-scoped, so
    // unmounting the row clears the slots. Each injection generation gets its
    // own loader: the loader closes permanently on disposal, so re-running the
    // inject callback over the old instance left semantic ranking dead while
    // the namespace still reported ready.
    ctx.inject(['zotero'], (scoped) => {
      const zotero: EnrichmentCoreLink = scoped.zotero
      const previous = this.loader
      const loader = this.loaderFactory()
      this.loader = loader
      if (previous !== undefined && previous !== loader) {
        void previous.dispose().catch((error: unknown) => {
          ctx.logger?.warn?.(`semantic loader replacement disposal: ${errorMessageOf(error)}`)
        })
      }
      zotero.setFulltextEnhancer(this.enhancer)
      zotero.setEvidenceRanker(this.liveEvidenceRanker)
      scoped.effect(() => async () => {
        zotero.setFulltextEnhancer(undefined)
        zotero.setEvidenceRanker(undefined)
        if (this.loader === loader) this.loader = undefined
        await loader.dispose()
      })
    })
  }

  /**
   * Retire a cache generation. Disposal waits for its last scope: the generation
   * is what an admitted `rank()` reads, and disposing it on a switch gave that
   * call a retired cache and a bare `Error`.
   */
  private maybeDisposeCacheGeneration(generation: CacheGeneration): void {
    if (!generation.retiring || generation.scopes > 0) return
    generation.cache.dispose()
  }

  /** One admitted scope finished with this generation. */
  private releaseCacheGeneration(generation: CacheGeneration): void {
    generation.scopes -= 1
    this.maybeDisposeCacheGeneration(generation)
  }

  /**
   * The generation a new admission runs against, created on an identity change.
   * The previous one is retired, not disposed: its admitted scopes still read it.
   */
  private acquireCacheGeneration(digest: string, identity: VectorCacheIdentity): CacheGeneration {
    if (this.vectorCache === undefined || this.vectorCache.digest !== digest) {
      const previous = this.vectorCache
      this.vectorCache = {
        digest,
        cache: createVectorCache(identity),
        scopes: 0,
        retiring: false,
      }
      if (previous !== undefined) {
        previous.retiring = true
        this.maybeDisposeCacheGeneration(previous)
      }
    }
    const generation = this.vectorCache
    generation.scopes += 1
    return generation
  }

  /** Teardown and model deletion: no new admission may reuse the current cache. */
  private retireActiveCache(): void {
    const generation = this.vectorCache
    this.vectorCache = undefined
    if (generation === undefined) return
    generation.retiring = true
    this.maybeDisposeCacheGeneration(generation)
  }

  /** Parsing endpoints retain the current invocation context for action/session checks. */
  async startDocumentParse(
    request: ZoteroStartDocumentParseRequestView,
    signal: AbortSignal,
  ): Promise<ZoteroStartDocumentParseResultView> {
    return await domainCall(
      async () => await this.parsing.startDocumentParse(request, signal, this.ctx),
    )
  }

  async documentArtifact(
    request: ZoteroDocumentArtifactRequestView,
    signal: AbortSignal,
  ): Promise<ZoteroDocumentArtifactResultView> {
    return await domainCall(
      async () => await this.parsing.documentArtifact(request, signal, this.ctx),
    )
  }

  async documentParseReceipt(
    request: ZoteroDocumentParseReceiptRequestView,
    signal: AbortSignal,
  ): Promise<ZoteroDocumentParseReceiptResultView> {
    return await domainCall(
      async () => await this.parsing.documentParseReceipt(request, signal, this.ctx),
    )
  }

  async listParsedDocuments(
    request: ZoteroListParsedDocumentsRequestView,
    signal: AbortSignal,
  ): Promise<ZoteroListParsedDocumentsResultView> {
    return await domainCall(async () => {
      this.parsing.authorizeManagement(request.sessionId, 'listParsedDocuments', this.ctx)
      return await listParsedDocuments(this.management, request, signal)
    })
  }

  async discardParsedDocument(
    request: ZoteroDiscardParsedDocumentRequestView,
    signal: AbortSignal,
  ): Promise<ZoteroDiscardParsedDocumentResultView> {
    return await domainCall(async () => {
      this.parsing.authorizeManagement(request.sessionId, 'discardParsedDocument', this.ctx)
      return await this.discardArtifact(request.artifactId, signal)
    })
  }

  async *discardParsedDocuments(
    request: ZoteroDiscardParsedDocumentsRequestView,
    signal: AbortSignal,
  ): RemoteStream<ZoteroDiscardParsedDocumentOutcomeView> {
    const controller = new AbortController()
    const batchSignal = AbortSignal.any([signal, controller.signal])
    const authorize = () =>
      this.parsing.authorizeManagement(request.sessionId, 'discardParsedDocuments', this.ctx)
    const pending = request.artifactIds.values()
    const running = new Map<string, Promise<ZoteroDiscardParsedDocumentOutcomeView>>()
    const discard = async (artifactId: string): Promise<ZoteroDiscardParsedDocumentOutcomeView> => {
      try {
        return {
          artifactId,
          result: await this.discardArtifact(artifactId, batchSignal, authorize),
        }
      } catch (error) {
        return {
          artifactId,
          result: { kind: 'failed', message: errorMessageOf(error).slice(0, 512) },
        }
      }
    }
    try {
      for (;;) {
        batchSignal.throwIfAborted()
        authorize()
        while (running.size < 4) {
          const next = pending.next()
          if (next.done) break
          running.set(next.value, discard(next.value))
        }
        if (running.size === 0) return
        const outcome = await Promise.race(running.values())
        running.delete(outcome.artifactId)
        batchSignal.throwIfAborted()
        authorize()
        yield outcome
      }
    } finally {
      controller.abort()
      await Promise.allSettled(running.values())
    }
  }

  private readonly discardArtifact = async (
    artifactId: string,
    signal: AbortSignal,
    authorize?: () => void,
  ) => {
    const release = await acquireSlot(this.artifactDiscards, signal)
    try {
      authorize?.()
      const result = await discardParsedDocument(this.management, artifactId, signal)
      if (result.kind === 'discarded') this.documents.retire(artifactId)
      return result
    } finally {
      release()
    }
  }

  async parsedIndexStatus(
    request: ZoteroSessionRequestView,
    signal: AbortSignal,
  ): Promise<ZoteroParsedIndexStatusView> {
    return await domainCall(async () => {
      this.parsing.authorizeManagement(request.sessionId, 'parsedIndexStatus', this.ctx)
      const store = await this.storeFactory(resolveEnrichmentConfig(this.config), false)
      const status = await this.parsedIndex.status(store, signal)
      this.parsing.authorizeManagement(request.sessionId, 'parsedIndexStatus', this.ctx)
      const rebuild = this.parsing.indexRebuildStatus(request.sessionId, store.root)
      return rebuild === undefined ? status : { ...status, rebuild }
    })
  }

  async rebuildParsedIndex(
    request: ZoteroSessionRequestView,
    signal: AbortSignal,
  ): Promise<{ jobId: string }> {
    return await domainCall(async () => {
      this.parsing.authorizeManagement(request.sessionId, 'rebuildParsedIndex', this.ctx)
      const store = await this.storeFactory(resolveEnrichmentConfig(this.config), false)
      return await this.parsing.startIndexRebuild(
        request.sessionId,
        store.root,
        (jobSignal, authorize, report) =>
          this.parsedIndex.rebuild(store, jobSignal, authorize, report),
        signal,
        this.ctx,
      )
    })
  }

  async batchPdfCatalog(
    request: ZoteroBatchCatalogRequestView,
    signal: AbortSignal,
  ): Promise<ZoteroBatchCatalogView> {
    return await domainCall(async () => {
      const authorize = () =>
        this.parsing.authorizeManagement(request.sessionId, 'batchPdfCatalog', this.ctx)
      authorize()
      const core = this.ctx.get('zotero')
      if (core === undefined)
        throw new ZoteroError('The Zotero service is unavailable.', ZOTERO_PROVIDER_UNAVAILABLE)
      if (request.kind === 'libraries') {
        const libraries = await core.parsePdfProvider().parsePdfLibraries(signal)
        authorize()
        return { kind: 'libraries', libraries }
      }
      const { source } = request
      let catalogId: string
      let pdfs: readonly ZoteroBatchPdfView[]
      if ('catalogId' in source) {
        catalogId = source.catalogId
        pdfs = this.pdfCatalog(request.sessionId, catalogId)
      } else {
        pdfs = await core.parsePdfProvider().parsePdfCatalog(source.library, signal)
        authorize()
        signal.throwIfAborted()
        catalogId = randomUUID()
        this.pdfCatalogs.set(catalogId, { sessionId: request.sessionId, pdfs })
      }
      const query = request.query.trim().toLowerCase()
      const matches =
        query === ''
          ? pdfs
          : pdfs.filter(({ title, authors, venue, year, fileLabel }) =>
              [title, authors, venue, year, fileLabel].some((field) =>
                String(field ?? '')
                  .toLowerCase()
                  .includes(query),
              ),
            )
      return {
        kind: 'pdfs',
        catalogId,
        rows: matches.slice(request.offset, request.offset + 50),
        matching: matches.length,
        total: pdfs.length,
      }
    })
  }

  private pdfCatalog(sessionId: string, catalogId: string): readonly ZoteroBatchPdfView[] {
    const catalog = this.pdfCatalogs.get(catalogId)
    if (catalog?.sessionId !== sessionId)
      throw new ZoteroError(
        'The PDF listing expired. Reload the Zotero library before submitting.',
        ZOTERO_INVALID_ARGUMENT,
      )
    return catalog.pdfs
  }

  async startBatchParse(
    request: ZoteroStartBatchParseRequestView,
    signal: AbortSignal,
  ): Promise<ZoteroBatchParseView> {
    return await domainCall(async () => {
      const { sessionId, catalogId, operationId, selection } = request
      const refs = new Set(selection.refs)
      const binding = createHash('sha256')
        .update(JSON.stringify([catalogId, selection.all, [...refs].sort()]))
        .digest('hex')
      return await this.parsing.startBatchParse(
        sessionId,
        operationId,
        binding,
        () => {
          const catalog = this.pdfCatalog(sessionId, catalogId)
          const targets = catalog.filter((pdf) => refs.has(pdf.ref) !== selection.all)
          const expected = selection.all ? catalog.length - refs.size : refs.size
          if (targets.length === 0 || targets.length !== expected)
            throw new ZoteroError(
              'Select at least one PDF from the current listing.',
              ZOTERO_INVALID_ARGUMENT,
            )
          this.pdfCatalogs.delete(catalogId)
          return targets
        },
        signal,
        this.ctx,
      )
    })
  }

  async batchParseStatus(
    request: ZoteroBatchParseStatusRequestView,
    signal: AbortSignal,
  ): Promise<ZoteroBatchParseView | null> {
    signal.throwIfAborted()
    return await domainCall(async () =>
      this.parsing.batchParseStatus(request.sessionId, request.offset, this.ctx),
    )
  }

  async cancelBatchParse(
    request: ZoteroSessionRequestView & { operationId: string },
    signal: AbortSignal,
  ): Promise<ZoteroBatchParseView> {
    signal.throwIfAborted()
    return await domainCall(async () =>
      this.parsing.cancelBatchParse(request.sessionId, request.operationId, this.ctx),
    )
  }

  /** The model endpoints live here, on the component: unmounting the row
   * removes the egress capability along with it, exactly like the MinerU
   * authorization. Request fields override the committed settings; omitted
   * fields resolve from live config. A schema refusal is a model-facing
   * invalid argument, not an internal error. */
  private parseWire<T>(schema: { parse(value: unknown): T }, request: unknown): T {
    try {
      return schema.parse(request)
    } catch (error) {
      const issues = error instanceof Error ? error.message : String(error)
      throw new ZoteroError(`Invalid model request: ${issues}`, ZOTERO_INVALID_ARGUMENT)
    }
  }

  async semanticModelStatus(
    request: ZoteroSemanticModelStatusRequestView,
    signal: AbortSignal,
  ): Promise<ZoteroSemanticModelStatusResultView> {
    return await domainCall(async () => {
      signal.throwIfAborted()
      const parsed = this.parseWire(zoteroSemanticModelStatusRequestSchema, request)
      const cfg = resolveEnrichmentConfig(this.config)
      return await this.downloads.status(
        parsed.model ?? cfg.semanticModel,
        parsed.modelDir ?? cfg.semanticModelDir,
      )
    })
  }

  async downloadSemanticModel(
    request: ZoteroSemanticModelDownloadRequestView,
    signal: AbortSignal,
  ): Promise<ZoteroSemanticModelDownloadResultView> {
    return await domainCall(async () => {
      signal.throwIfAborted()
      const parsed = this.parseWire(zoteroSemanticModelDownloadRequestSchema, request)
      const cfg = resolveEnrichmentConfig(this.config)
      return await this.downloads.start({
        model: parsed.model ?? cfg.semanticModel,
        source: parsed.source ?? cfg.semanticDownloadSource,
        modelDir: parsed.modelDir ?? cfg.semanticModelDir,
        force: parsed.force,
        onInstalled: (dir) => this.loader?.forgetBundleFailures(dir),
      })
    })
  }

  async cancelSemanticModelDownload(
    request: ZoteroSemanticModelCancelRequestView,
    signal: AbortSignal,
  ): Promise<ZoteroSemanticModelCancelResultView> {
    return await domainCall(async () => {
      signal.throwIfAborted()
      const parsed = this.parseWire(zoteroSemanticModelCancelRequestSchema, request)
      const cfg = resolveEnrichmentConfig(this.config)
      return {
        cancelled: await this.downloads.cancel(
          parsed.model ?? cfg.semanticModel,
          parsed.modelDir ?? cfg.semanticModelDir,
        ),
      }
    })
  }

  async deleteSemanticModel(
    request: ZoteroSemanticModelDeleteRequestView,
    signal: AbortSignal,
  ): Promise<ZoteroSemanticModelDeleteResultView> {
    return await domainCall(async () => {
      signal.throwIfAborted()
      const parsed = this.parseWire(zoteroSemanticModelDeleteRequestSchema, request)
      const cfg = resolveEnrichmentConfig(this.config)
      const model = parsed.model ?? cfg.semanticModel
      const modelDir = parsed.modelDir ?? cfg.semanticModelDir
      const result = await this.downloads.remove(model, modelDir, signal)
      // The pinned files are gone. A resident embedder would keep serving them
      // from memory, so the deletion would be invisible to the next read while
      // the settings page says the model is not installed; retire the instance
      // and the vectors it validated, and let the next admission re-open from
      // disk (where it now fails closed).
      if (result.success) {
        const target = semanticTargetOf(
          { semanticModel: model, semanticModelDir: modelDir },
          (physicalKey, configuredDir) => resolveSemanticModelDir(physicalKey, configuredDir),
        )
        this.loader?.retire(target)
        this.loader?.forgetBundleFailures(result.path)
        // Only the deleted tier's vectors are invalidated: deleting an unused
        // tier must not flush the warm cache of the configured model.
        const deletedDigest = vectorCacheIdentityDigestOf(vectorCacheIdentityOf(target.spec))
        if (this.vectorCache?.digest === deletedDigest) this.retireActiveCache()
      }
      return result
    })
  }

  async verifySemanticModel(
    request: ZoteroSemanticModelVerifyRequestView,
    signal: AbortSignal,
  ): Promise<ZoteroSemanticModelStatusResultView> {
    return await domainCall(async () => {
      signal.throwIfAborted()
      const parsed = this.parseWire(zoteroSemanticModelVerifyRequestSchema, request)
      const cfg = resolveEnrichmentConfig(this.config)
      return await this.downloads.verify(
        parsed.model ?? cfg.semanticModel,
        parsed.modelDir ?? cfg.semanticModelDir,
      )
    })
  }

  /**
   * Directory validation belongs to the accepted snapshot and is repeated on
   * every operation. One store instance is kept per resolved root, so its
   * per-generation caches (index snapshot, inventory) survive across calls.
   */
  private resolvedStore: { readonly dir: string; readonly store: ParsedArtifactStore } | undefined

  private async storeFor(
    config: EnrichmentPreferences,
    create: boolean,
  ): Promise<ParsedArtifactStore> {
    const dir = await resolveOutputDir(
      config.outputDir,
      undefined,
      create ? { create: true } : { create: false, readOnly: true, allowMissing: true },
    )
    if (this.resolvedStore?.dir !== dir) {
      this.resolvedStore = { dir, store: new ParsedArtifactStore(dir) }
    }
    return this.resolvedStore.store
  }

  private async displayCandidate(
    input: FulltextEnhancerInput,
    config: EnrichmentPreferences,
    signal: AbortSignal,
    targetLabel: string,
    resolvedRecord?: SourceIndexRecord,
  ): Promise<DisplayArtifactLookup> {
    const store = await this.storeFactory(config, false)
    const identity = canonicalSourceIdentityOf(input.key)
    const source = canonicalSourceIdentityOf(
      input.source.kind === 'url' ? input.source.url : input.source.attachmentRef,
    )
    if (identity !== source) throw new Error('The parsed source identity is inconsistent')
    // Artifact targets arrive with the record their expansion already read;
    // concrete targets look it up by source key.
    const record = resolvedRecord ?? (await store.sourceRecord(sourceKeyOf(identity)))
    signal.throwIfAborted()
    if (record === undefined) return { kind: 'missing' }
    const meta = await store.metadataFor(record)
    signal.throwIfAborted()
    if (meta === undefined) return { kind: 'expired' }
    const stamp = await probeSource(
      input,
      limitsFor(meta.mode).maxBytes,
      hostSourceBytesDeps(this.resolveAttachment, this.client),
      signal,
    )
    signal.throwIfAborted()
    if (!stampMatches(record.stamp, stamp)) return { kind: 'expired' }
    const contentListDigest = meta.contentListSha256
    return {
      metadata: {
        sourceId: meta.sourceId,
        ...(input.source.kind === 'local' ? { sourceRef: input.source.attachmentRef } : {}),
        targetLabel,
        mode: meta.mode,
        artifactId: record.cacheKey,
        fingerprint: meta.contentFingerprint,
        characterCount: meta.characterCount,
        images: meta.images ?? [],
        ...(meta.pageCount !== undefined ? { pageCount: meta.pageCount } : {}),
      },
      markdownBytes: meta.markdownBytes,
      read: () =>
        store.readMarkdown(
          record.cacheKey,
          meta.characterCount,
          meta.markdownBytes,
          meta.markdownSha256,
        ),
      image: (name) => store.readImage(record.cacheKey, name, meta),
      ...(input.source.kind === 'local' &&
        contentListDigest !== undefined && {
          locations: () => store.readLocations(record.cacheKey, contentListDigest, meta.pageCount),
          regionText: (regions) =>
            store.readRegionText(record.cacheKey, contentListDigest, regions, meta.pageCount),
        }),
    }
  }

  /**
   * One composition per accepted snapshot: the store and its source seams.
   * The resolution memo is the component's, not the call's: it is what makes
   * two pages of one listing resolve each ref once.
   */
  private metadataDeps(config: EnrichmentPreferences): ArtifactMetadataDeps {
    return {
      store: async () => await this.storeFactory(config, false),
      resolveAttachment: this.resolveAttachment,
      client: this.client,
      resolutionCache: this.attachmentResolutions,
    }
  }

  /**
   * Read a stored artifact when the source has not changed. This arm never
   * obtains document bytes and never contacts MinerU; a local source is
   * `stat`ed and an indexed URL gets one HEAD. Selection is independent of
   * the currently configured parsing mode.
   */
  private async lookup(
    input: FulltextEnhancerInput,
    signal?: AbortSignal,
    snapshot?: EnrichmentPreferences,
    observe?: FulltextPublicationObserver,
  ): Promise<FulltextLookupResult> {
    try {
      const cfg = snapshot ?? resolveEnrichmentConfig(this.config)
      if (!isPdfCandidateContentType(input.contentType)) return { kind: 'miss', reason: 'absent' }
      const store = await this.storeFactory(cfg, false)
      const generation = store.stableGeneration
      const result = await this.lookupSource(input, store, signal)
      if (result.kind === 'hit' && observe !== undefined)
        this.#observePublication(store, generation, cfg.outputDir, observe)
      return result
    } catch (error) {
      return lookupFailureOf(error, signal)
    }
  }

  /**
   * Resolve an opaque artifact id back into its stored source, then read it
   * through the same read-only arm. The browser never holds a complete URL or
   * absolute path; the host reconstructs the target from the source index.
   */
  private async lookupArtifact(
    artifactId: ArtifactId,
    signal?: AbortSignal,
    observe?: FulltextPublicationObserver,
  ): Promise<FulltextLookupResult> {
    try {
      const cfg = resolveEnrichmentConfig(this.config)
      const store = await this.storeFactory(cfg, false)
      const generation = store.stableGeneration
      const result = await this.lookupArtifactFrom(artifactId, store, signal)
      if (result.kind === 'hit' && observe !== undefined)
        this.#observePublication(store, generation, cfg.outputDir, observe)
      return result
    } catch (error) {
      return lookupFailureOf(error, signal)
    }
  }

  #observePublication(
    store: ParsedArtifactStore,
    generation: ParsedArtifactStore['stableGeneration'],
    outputDir: EnrichmentPreferences['outputDir'],
    observe: FulltextPublicationObserver,
  ): void {
    observe(
      () =>
        generation !== undefined &&
        store.stableGeneration === generation &&
        resolveEnrichmentConfig(this.config).outputDir === outputDir &&
        (this.resolvedStore === undefined || this.resolvedStore.store === store),
    )
  }

  /**
   * The artifactId read with its read-through cache. The cache entry carries
   * everything a committed artifact's window read needs — the resolved source
   * facts, provenance and Markdown — scoped to the store instance and its
   * stable generation. A hit answers with zero file reads; a miss resolves the
   * target once and fills the entry.
   */
  private async lookupArtifactFrom(
    artifactId: ArtifactId,
    store: ParsedArtifactStore,
    signal?: AbortSignal,
  ): Promise<FulltextLookupResult> {
    signal?.throwIfAborted()
    const cached = this.documents.hit(artifactId, store.writes)
    if (cached !== undefined) return { kind: 'hit', ...cached }
    const resolved = await resolveArtifactTarget(artifactId, store)
    const input = resolved.target.input
    // The resolved target carries the safe display label and the concrete
    // source; the meta it already read rides along, so the artifact read
    // below re-reads neither the index nor meta.json. An orphan directory
    // has no index record: its meta is the only authority, and it was just
    // validated by the resolution.
    const display = {
      sourceKind: (input.source.kind === 'url' ? 'url' : 'attachment') as 'url' | 'attachment',
      sourceLabel: resolved.target.targetLabel,
      ...(input.source.kind === 'local' ? { attachmentRef: input.source.attachmentRef } : {}),
    }
    const meta = resolved.stored.meta
    const markdown = await store.readMarkdown(
      artifactId,
      meta.characterCount,
      meta.markdownBytes,
      meta.markdownSha256,
    )
    signal?.throwIfAborted()
    if (markdown.trim() === '') throw new Error('The parsed artifact has no Markdown')
    const hit: CachedDocument = {
      text: markdown,
      format: 'markdown',
      source: `MinerU (${meta.mode})`,
      ...display,
      provenance: {
        parser: 'mineru',
        mode: meta.mode,
        artifactId,
        fingerprint: meta.contentFingerprint,
        sourceId: meta.sourceId,
        generation: meta.generation,
      },
      ...(meta.pageCount !== undefined ? { pageCount: meta.pageCount } : {}),
    }
    this.documents.put(artifactId, store.writes, hit)
    return { kind: 'hit', ...hit }
  }

  /**
   * Shared read-only lookup kernel for both direct and artifact-addressed
   * reads. `display` names the stored source when the caller already knows it
   * (an artifactId handle does not); `record` skips the source-index read when
   * the caller just resolved it. `probe` decides whether the live source is
   * revalidated before the stored bytes are trusted: a direct lookup names a
   * live source and checks it, while an artifactId read addresses the stored
   * artifact itself and never contacts the origin (AGENTS.md grants the
   * token-free HEAD to `lookup`, not to `lookupArtifact`).
   */
  private async lookupSource(
    input: FulltextEnhancerInput,
    store: ParsedArtifactStore,
    signal?: AbortSignal,
    display?: Pick<
      Extract<FulltextLookupResult, { kind: 'hit' }>,
      'sourceKind' | 'sourceLabel' | 'attachmentRef'
    >,
    record?: SourceIndexRecord,
    captured?: StoredArtifactMeta,
    probe: boolean = true,
  ): Promise<FulltextLookupResult> {
    signal?.throwIfAborted()
    const identity = canonicalSourceIdentityOf(input.key)
    const sourceIdentity = canonicalSourceIdentityOf(
      input.source.kind === 'url' ? input.source.url : input.source.attachmentRef,
    )
    if (identity !== sourceIdentity) throw new Error('The parsed source identity is inconsistent')
    const sourceKey = sourceKeyOf(identity)
    const candidate = record ?? (await store.sourceRecord(sourceKey))
    signal?.throwIfAborted()
    if (candidate === undefined) return { kind: 'miss', reason: 'absent' }
    const meta = captured?.meta ?? (await store.metadataFor(candidate))
    signal?.throwIfAborted()
    if (meta === undefined) return { kind: 'miss', reason: 'expired' }
    if (probe) {
      const stamp = await probeSource(
        input,
        limitsFor(meta.mode).maxBytes,
        hostSourceBytesDeps(this.resolveAttachment, this.client),
        signal,
      )
      signal?.throwIfAborted()
      if (!stampMatches(candidate.stamp, stamp)) return { kind: 'miss', reason: 'expired' }
    }
    // The meta (captured by the caller's resolution or read here) validates
    // the record before the bytes are read; the artifact read enforces the
    // meta's own byte and character counts.
    const markdown = await store.readMarkdown(
      candidate.cacheKey,
      meta.characterCount,
      meta.markdownBytes,
      meta.markdownSha256,
    )
    signal?.throwIfAborted()
    if (markdown.trim() === '') throw new Error('The parsed artifact has no Markdown')
    return this.hitResultOf(candidate, meta, markdown, display, input)
  }

  /** The fulltext hit the lookup kernel returns, from validated meta and text. */
  private hitResultOf(
    candidate: SourceIndexRecord,
    meta: ParsedArtifactMeta,
    markdown: string,
    display?: Pick<
      Extract<FulltextLookupResult, { kind: 'hit' }>,
      'sourceKind' | 'sourceLabel' | 'attachmentRef'
    >,
    input?: FulltextEnhancerInput,
  ): Extract<FulltextLookupResult, { kind: 'hit' }> {
    // A direct lookup knows its own source; an artifactId read receives the
    // facts from the resolved target instead.
    const sourceFacts =
      display ??
      (input?.source.kind === 'url'
        ? {
            sourceKind: 'url' as const,
            sourceLabel: `${new URL(input.source.url).origin}/…`,
          }
        : {
            sourceKind: 'attachment' as const,
            sourceLabel: input !== undefined ? input.source.attachmentRef : candidate.cacheKey,
            ...(input !== undefined ? { attachmentRef: input.source.attachmentRef } : {}),
          })
    return {
      kind: 'hit',
      text: markdown,
      format: 'markdown',
      source: `MinerU (${meta.mode})`,
      ...sourceFacts,
      provenance: {
        parser: 'mineru',
        mode: meta.mode,
        artifactId: candidate.cacheKey,
        fingerprint: meta.contentFingerprint,
        sourceId: meta.sourceId,
        generation: meta.generation,
      },
      ...(meta.pageCount !== undefined ? { pageCount: meta.pageCount } : {}),
    }
  }
}

/** Turn a lookup error into the read-only slot's miss or fault arm. */
function lookupFailureOf(error: unknown, signal?: AbortSignal): FulltextLookupResult {
  if (signal?.aborted) throw signal.reason ?? error
  if ((error as NodeJS.ErrnoException).code === 'ENOENT') return { kind: 'miss', reason: 'expired' }
  return { kind: 'fault', error: artifactReadFailureOf(error) }
}

export default EnrichmentService
