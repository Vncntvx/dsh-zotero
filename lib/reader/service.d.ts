/** Cordis service for the optional Zotero Reader component. */
import { ZoteroRemoteService } from '../remote-service.js';
import type { Context } from '@deepseek-ai/cordis';
import { type ZoteroItemDetailView, type ZoteroLibraryWriteResultView, type ZoteroReaderAnnotationsRequest, type ZoteroReaderAnnotationsView, type ZoteroReaderCreateAnnotationsRequest, type ZoteroReaderCreateAnnotationsView, type ZoteroReaderDeleteAnnotationRequest, type ZoteroReaderDetailsRequest, type ZoteroReaderNoteRequest, type ZoteroReaderNoteView, type ZoteroReaderPdfDigestRequest, type ZoteroReaderTranslateRequest, type ZoteroReaderWriteNoteRequest, type ZoteroReaderUpdateAnnotationRequest } from '../contract.js';
import { type ReaderConfig, type ResolvedReaderConfig } from './config.js';
declare module '@deepseek-ai/cordis' {
    interface Context {
        reader: ReaderService;
    }
}
export declare class ReaderService extends ZoteroRemoteService {
    config: ReaderConfig;
    static readonly Config: import("@deepseek-ai/schemastery").default<Schemastery.ObjectS<NoInfer<{
        historyLimit: import("@deepseek-ai/schemastery").default<number, number, "volatile-defined">;
        persistReadingState: import("@deepseek-ai/schemastery").default<boolean, boolean, "volatile-defined">;
        defaultFitMode: import("@deepseek-ai/schemastery").default<"page" | "width", "page" | "width", "volatile-defined">;
        defaultPanel: import("@deepseek-ai/schemastery").default<"annotations" | "none" | "outline", "annotations" | "none" | "outline", "volatile-defined">;
        annotationColor: import("@deepseek-ai/schemastery").default<string, string, "volatile-defined">;
        captureScale: import("@deepseek-ai/schemastery").default<number, number, "volatile-defined">;
        defaultTranslationTarget: import("@deepseek-ai/schemastery").default<"auto" | "de" | "en" | "es" | "fr" | "it" | "ja" | "ko" | "pt" | "ru" | "zh" | "zh-Hant", "auto" | "de" | "en" | "es" | "fr" | "it" | "ja" | "ko" | "pt" | "ru" | "zh" | "zh-Hant", "volatile-defined">;
        translationEngine: import("@deepseek-ai/schemastery").default<"browser" | "model", "browser" | "model", "volatile-defined">;
        translationProvider: import("@deepseek-ai/schemastery").default<string, string, "volatile">;
        translationModel: import("@deepseek-ai/schemastery").default<string, string, "volatile">;
        translationConcurrency: import("@deepseek-ai/schemastery").default<number, number, "volatile-defined">;
        captureWatermark: import("@deepseek-ai/schemastery").default<boolean, boolean, "volatile-defined">;
    }>>, Schemastery.ObjectT<NoInfer<{
        historyLimit: import("@deepseek-ai/schemastery").default<number, number, "volatile-defined">;
        persistReadingState: import("@deepseek-ai/schemastery").default<boolean, boolean, "volatile-defined">;
        defaultFitMode: import("@deepseek-ai/schemastery").default<"page" | "width", "page" | "width", "volatile-defined">;
        defaultPanel: import("@deepseek-ai/schemastery").default<"annotations" | "none" | "outline", "annotations" | "none" | "outline", "volatile-defined">;
        annotationColor: import("@deepseek-ai/schemastery").default<string, string, "volatile-defined">;
        captureScale: import("@deepseek-ai/schemastery").default<number, number, "volatile-defined">;
        defaultTranslationTarget: import("@deepseek-ai/schemastery").default<"auto" | "de" | "en" | "es" | "fr" | "it" | "ja" | "ko" | "pt" | "ru" | "zh" | "zh-Hant", "auto" | "de" | "en" | "es" | "fr" | "it" | "ja" | "ko" | "pt" | "ru" | "zh" | "zh-Hant", "volatile-defined">;
        translationEngine: import("@deepseek-ai/schemastery").default<"browser" | "model", "browser" | "model", "volatile-defined">;
        translationProvider: import("@deepseek-ai/schemastery").default<string, string, "volatile">;
        translationModel: import("@deepseek-ai/schemastery").default<string, string, "volatile">;
        translationConcurrency: import("@deepseek-ai/schemastery").default<number, number, "volatile-defined">;
        captureWatermark: import("@deepseek-ai/schemastery").default<boolean, boolean, "volatile-defined">;
    }>>, "plain">;
    static readonly inject: string[];
    private readonly parentRefs;
    private parentCacheCore?;
    private readonly digestSlots;
    private readonly digestLifetime;
    private readonly digests;
    constructor(ctx: Context, config?: ReaderConfig);
    get currentConfig(): ResolvedReaderConfig;
    readerPdfDigest(request: ZoteroReaderPdfDigestRequest, signal: AbortSignal): Promise<string>;
    readerDetails({ sessionId, ref, offset, notesOffset }: ZoteroReaderDetailsRequest, signal: AbortSignal): Promise<ZoteroItemDetailView>;
    readerTitle({ sessionId, ref }: import('../contract.js').ZoteroReaderTitleRequest, signal: AbortSignal): Promise<string>;
    readerNote({ sessionId, ref }: ZoteroReaderNoteRequest, signal: AbortSignal): Promise<ZoteroReaderNoteView>;
    readerTranslate(request: ZoteroReaderTranslateRequest, signal: AbortSignal): Promise<string>;
    readerWriteNote(request: ZoteroReaderWriteNoteRequest, signal: AbortSignal): Promise<ZoteroLibraryWriteResultView>;
    readerAnnotations(request: ZoteroReaderAnnotationsRequest, signal: AbortSignal): Promise<ZoteroReaderAnnotationsView>;
    readerUpdateAnnotation({ sessionId, ...args }: ZoteroReaderUpdateAnnotationRequest, signal: AbortSignal): Promise<ZoteroLibraryWriteResultView>;
    readerCreateAnnotations({ sessionId, ref, file, ...input }: ZoteroReaderCreateAnnotationsRequest, signal: AbortSignal): Promise<ZoteroReaderCreateAnnotationsView>;
    readerDeleteAnnotation({ sessionId, ref, expectedVersion }: ZoteroReaderDeleteAnnotationRequest, signal: AbortSignal): Promise<ZoteroLibraryWriteResultView>;
}
export default ReaderService;
//# sourceMappingURL=service.d.ts.map