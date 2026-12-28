import { ZoteroRemoteService } from '../remote-service.js';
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
 */
import { Context } from '@deepseek-ai/cordis';
import { type RemoteStream } from '@deepseek-ai/dsh-typert-protocol';
import type { ZoteroSemanticModelStatusRequestView, ZoteroSemanticModelStatusResultView, ZoteroSemanticModelDownloadRequestView, ZoteroSemanticModelDownloadResultView, ZoteroSemanticModelCancelRequestView, ZoteroSemanticModelCancelResultView, ZoteroSemanticModelDeleteRequestView, ZoteroSemanticModelDeleteResultView, ZoteroSemanticModelVerifyRequestView, ZoteroStartDocumentParseRequestView, ZoteroStartDocumentParseResultView, ZoteroDocumentArtifactRequestView, ZoteroDocumentArtifactResultView, ZoteroDocumentParseReceiptRequestView, ZoteroDocumentParseReceiptResultView, ZoteroListParsedDocumentsRequestView, ZoteroListParsedDocumentsResultView, ZoteroDiscardParsedDocumentRequestView, ZoteroDiscardParsedDocumentResultView, ZoteroDiscardParsedDocumentsRequestView, ZoteroDiscardParsedDocumentOutcomeView, ZoteroBatchCatalogRequestView, ZoteroBatchCatalogView, ZoteroBatchParseStatusRequestView, ZoteroBatchParseView, ZoteroParsedIndexStatusView, ZoteroSessionRequestView, ZoteroStartBatchParseRequestView } from '../contract.js';
import type { EnrichmentPreferences } from '../enrichment-preferences.js';
import { type FulltextEnhancer } from '../local/fulltext-enhancer.js';
import { type EnrichmentConfig } from './config.js';
import { MineruClient } from './transport.js';
import { ParsedArtifactStore } from './artifact-store.js';
import { ParseFlight, type parseOnce } from './parse-once.js';
import { type ParseJobPersistence } from './parse-jobs.js';
import { ParsedIndex } from './parsed-index.js';
import { ModelDownloadManager } from './model-downloader.js';
import { SemanticEmbedderLoader } from './semantic/loader.js';
import { type EvidenceRanker } from '../local/evidence-ranker.js';
declare module '@deepseek-ai/cordis' {
    interface Context {
        enrichment: EnrichmentService;
    }
}
/** Host seams, injectable so a spec never opens a socket or writes to disk. */
interface EnrichmentServiceDeps {
    readonly client?: MineruClient;
    readonly parse?: typeof parseOnce;
    readonly store?: (config: EnrichmentPreferences, create: boolean) => Promise<ParsedArtifactStore>;
    readonly flight?: ParseFlight;
    readonly parsePersistence?: ParseJobPersistence;
    readonly parsedIndex?: ParsedIndex;
    /** The model-asset manager; tests inject a scripted one. */
    readonly downloads?: ModelDownloadManager;
    /** The semantic loader factory; tests inject one with a controlled `open`. */
    readonly loader?: () => SemanticEmbedderLoader;
}
export declare class EnrichmentService extends ZoteroRemoteService {
    #private;
    config: EnrichmentConfig;
    static readonly Config: import("@deepseek-ai/schemastery").default<Schemastery.ObjectS<NoInfer<{
        artifactReader: import("@deepseek-ai/schemastery").default<NoInfer<Schemastery.ObjectS<NoInfer<{
            [k: string]: import("@deepseek-ai/schemastery").default<number, number, "defined">;
        }>>>, NoInfer<Schemastery.ObjectT<NoInfer<{
            [k: string]: import("@deepseek-ai/schemastery").default<number, number, "defined">;
        }>>>, "volatile-defined">;
        mode: import("@deepseek-ai/schemastery").default<"free" | "pro", "free" | "pro", "volatile-defined">;
        ocrLanguage: import("@deepseek-ai/schemastery").default<string, string, "volatile-defined">;
        mineruTokenRef: import("@deepseek-ai/schemastery").default<string, string, "volatile-defined">;
        outputDir: import("@deepseek-ai/schemastery").default<string, string, "volatile-defined">;
        enableSemanticSearch: import("@deepseek-ai/schemastery").default<boolean, boolean, "volatile-defined">;
        semanticModel: import("@deepseek-ai/schemastery").default<"academic" | "balanced" | "bilingual" | "english" | "hybrid" | "lightweight", "academic" | "balanced" | "bilingual" | "english" | "hybrid" | "lightweight", "volatile-defined">;
        semanticDownloadSource: import("@deepseek-ai/schemastery").default<"hf-mirror" | "huggingface", "hf-mirror" | "huggingface", "volatile-defined">;
        semanticModelDir: import("@deepseek-ai/schemastery").default<string, string, "volatile-defined">;
        semanticIdleTimeoutMs: import("@deepseek-ai/schemastery").default<number, number, "volatile-defined">;
    }>>, Schemastery.ObjectT<NoInfer<{
        artifactReader: import("@deepseek-ai/schemastery").default<NoInfer<Schemastery.ObjectS<NoInfer<{
            [k: string]: import("@deepseek-ai/schemastery").default<number, number, "defined">;
        }>>>, NoInfer<Schemastery.ObjectT<NoInfer<{
            [k: string]: import("@deepseek-ai/schemastery").default<number, number, "defined">;
        }>>>, "volatile-defined">;
        mode: import("@deepseek-ai/schemastery").default<"free" | "pro", "free" | "pro", "volatile-defined">;
        ocrLanguage: import("@deepseek-ai/schemastery").default<string, string, "volatile-defined">;
        mineruTokenRef: import("@deepseek-ai/schemastery").default<string, string, "volatile-defined">;
        outputDir: import("@deepseek-ai/schemastery").default<string, string, "volatile-defined">;
        enableSemanticSearch: import("@deepseek-ai/schemastery").default<boolean, boolean, "volatile-defined">;
        semanticModel: import("@deepseek-ai/schemastery").default<"academic" | "balanced" | "bilingual" | "english" | "hybrid" | "lightweight", "academic" | "balanced" | "bilingual" | "english" | "hybrid" | "lightweight", "volatile-defined">;
        semanticDownloadSource: import("@deepseek-ai/schemastery").default<"hf-mirror" | "huggingface", "hf-mirror" | "huggingface", "volatile-defined">;
        semanticModelDir: import("@deepseek-ai/schemastery").default<string, string, "volatile-defined">;
        semanticIdleTimeoutMs: import("@deepseek-ai/schemastery").default<number, number, "volatile-defined">;
    }>>, "plain">;
    private readonly client;
    private readonly storeFactory;
    private readonly resolveAttachment;
    private readonly parsing;
    private readonly management;
    private readonly parsedIndex;
    private readonly safeDirectory;
    private shuttingDown;
    private readonly parsedSearches;
    private readonly artifactDiscards;
    private readonly pdfCatalogs;
    /** The enhancer installed into the core. Stable identity for cleanup. */
    readonly enhancer: FulltextEnhancer;
    /** The resident embedder holder: one model at a time, released on disposal. */
    private loader;
    /** The model-asset manager: status, download, cancel, verify, per service. */
    private readonly downloads;
    /** One bounded vector cache per model identity, ref-counted by admitted scopes. */
    private vectorCache;
    /** The pending idle recycle for the resident model, restarted per admission. */
    private semanticIdleTimer;
    /**
     * Restart the idle-recycle clock for the resident model. `retire()` marks
     * the instance retiring rather than disposing it: a ranking still holding
     * this scope keeps its model until it releases, exactly as the loader
     * documents, while the next admission opens a fresh instance.
     */
    private armSemanticIdleRecycle;
    /**
     * The whole-document read-through cache behind `zotero_retrieve
     * mode:"fulltext"`: one lookup per window would otherwise re-read
     * meta.json and full.md for every window of the same document.
     */
    private readonly documents;
    /**
     * The badge-probe memo: one attachment resolution per ref per listing, so a
     * second page does not resolve the rows the first page already asked about.
     * Cleared on teardown with the other owned state.
     */
    private readonly attachmentResolutions;
    /** Builds one loader per core-injection generation; tests inject a controlled one. */
    private readonly loaderFactory;
    /**
     * The ranker installed into the core. It reads the live config on every
     * call: disabled, it *is* the core's lexical ranker; enabled, it is the
     * hybrid one over the selected model, and a model that cannot serve fails
     * the call rather than degrading silently.
     */
    readonly liveEvidenceRanker: EvidenceRanker;
    private readonly fallbackRanker;
    private readonly semanticLexicalScorer;
    constructor(ctx: Context, config?: EnrichmentConfig, deps?: EnrichmentServiceDeps);
    /**
     * Retire a cache generation. Disposal waits for its last scope: the generation
     * is what an admitted `rank()` reads, and disposing it on a switch gave that
     * call a retired cache and a bare `Error`.
     */
    private maybeDisposeCacheGeneration;
    /** One admitted scope finished with this generation. */
    private releaseCacheGeneration;
    /**
     * The generation a new admission runs against, created on an identity change.
     * The previous one is retired, not disposed: its admitted scopes still read it.
     */
    private acquireCacheGeneration;
    /** Teardown and model deletion: no new admission may reuse the current cache. */
    private retireActiveCache;
    /** Parsing endpoints retain the current invocation context for action/session checks. */
    startDocumentParse(request: ZoteroStartDocumentParseRequestView, signal: AbortSignal): Promise<ZoteroStartDocumentParseResultView>;
    documentArtifact(request: ZoteroDocumentArtifactRequestView, signal: AbortSignal): Promise<ZoteroDocumentArtifactResultView>;
    documentParseReceipt(request: ZoteroDocumentParseReceiptRequestView, signal: AbortSignal): Promise<ZoteroDocumentParseReceiptResultView>;
    listParsedDocuments(request: ZoteroListParsedDocumentsRequestView, signal: AbortSignal): Promise<ZoteroListParsedDocumentsResultView>;
    discardParsedDocument(request: ZoteroDiscardParsedDocumentRequestView, signal: AbortSignal): Promise<ZoteroDiscardParsedDocumentResultView>;
    discardParsedDocuments(request: ZoteroDiscardParsedDocumentsRequestView, signal: AbortSignal): RemoteStream<ZoteroDiscardParsedDocumentOutcomeView>;
    private readonly discardArtifact;
    /**
     * The parsed-index search dependencies: the output store, diagnostics sink,
     * core parsed-search provider, and the attachment revalidation probe. One
     * builder serves both the model-facing parsed-search tool and the optional
     * passage locator, so their authority checks cannot drift.
     * @returns the dependencies for one parsed-index search.
     */
    private parsedSearchDeps;
    parsedIndexStatus(request: ZoteroSessionRequestView, signal: AbortSignal): Promise<ZoteroParsedIndexStatusView>;
    rebuildParsedIndex(request: ZoteroSessionRequestView, signal: AbortSignal): Promise<{
        jobId: string;
    }>;
    batchPdfCatalog(request: ZoteroBatchCatalogRequestView, signal: AbortSignal): Promise<ZoteroBatchCatalogView>;
    private pdfCatalog;
    startBatchParse(request: ZoteroStartBatchParseRequestView, signal: AbortSignal): Promise<ZoteroBatchParseView>;
    batchParseStatus(request: ZoteroBatchParseStatusRequestView, signal: AbortSignal): Promise<ZoteroBatchParseView | null>;
    watchBatchParse(request: ZoteroSessionRequestView, signal: AbortSignal): AsyncGenerator<import("../contract.js").ZoteroBatchParseFrame, any, any>;
    cancelBatchParse(request: ZoteroSessionRequestView & {
        operationId: string;
    }, signal: AbortSignal): Promise<ZoteroBatchParseView>;
    /** The model endpoints live here, on the component: unmounting the row
     * removes the egress capability along with it, exactly like the MinerU
     * authorization. Request fields override the committed settings; omitted
     * fields resolve from live config. A schema refusal is a model-facing
     * invalid argument, not an internal error. */
    private parseWire;
    semanticModelStatus(request: ZoteroSemanticModelStatusRequestView, signal: AbortSignal): Promise<ZoteroSemanticModelStatusResultView>;
    downloadSemanticModel(request: ZoteroSemanticModelDownloadRequestView, signal: AbortSignal): Promise<ZoteroSemanticModelDownloadResultView>;
    cancelSemanticModelDownload(request: ZoteroSemanticModelCancelRequestView, signal: AbortSignal): Promise<ZoteroSemanticModelCancelResultView>;
    deleteSemanticModel(request: ZoteroSemanticModelDeleteRequestView, signal: AbortSignal): Promise<ZoteroSemanticModelDeleteResultView>;
    verifySemanticModel(request: ZoteroSemanticModelVerifyRequestView, signal: AbortSignal): Promise<ZoteroSemanticModelStatusResultView>;
    /**
     * Directory validation belongs to the accepted snapshot and is repeated on
     * every operation. One store instance is kept per resolved root, so its
     * per-generation caches (index snapshot, inventory) survive across calls.
     */
    private resolvedStore;
    private storeFor;
    private displayCandidate;
    /**
     * One composition per accepted snapshot: the store and its source seams.
     * The resolution memo is the component's, not the call's: it is what makes
     * two pages of one listing resolve each ref once.
     */
    private metadataDeps;
    /**
     * Read a stored artifact when the source has not changed. This arm never
     * obtains document bytes and never contacts MinerU; a local source is
     * `stat`ed and an indexed URL gets one HEAD. Selection is independent of
     * the currently configured parsing mode.
     */
    private lookup;
    /**
     * Resolve an opaque artifact id back into its stored source, then read it
     * through the same read-only arm. The browser never holds a complete URL or
     * absolute path; the host reconstructs the target from the source index.
     */
    private lookupArtifact;
    /**
     * The artifactId read with its read-through cache. The cache entry carries
     * everything a committed artifact's window read needs — the resolved source
     * facts, provenance and Markdown — scoped to the store instance and its
     * stable generation. A hit checks both file revisions without reading their
     * contents; a miss resolves the target once and fills the entry.
     */
    private lookupArtifactFrom;
    /** Direct lookup checks the indexed source before reading the committed artifact. */
    private lookupSource;
}
export default EnrichmentService;
//# sourceMappingURL=service.d.ts.map