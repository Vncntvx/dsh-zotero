/** Configuration for the optional Reader component. */
import type { Volatile } from '@deepseek-ai/cordis';
import Schema from '@deepseek-ai/schemastery';
import type { ResolvedReaderConfig } from '../contract.js';
export type ReaderConfig = {
    [K in keyof ResolvedReaderConfig]?: ResolvedReaderConfig[K] | Volatile<ResolvedReaderConfig[K]>;
};
export declare const ReaderConfigSchema: Schema<Schemastery.ObjectS<NoInfer<{
    historyLimit: Schema<number, number, "volatile-defined">;
    persistReadingState: Schema<boolean, boolean, "volatile-defined">;
    defaultFitMode: Schema<"page" | "width", "page" | "width", "volatile-defined">;
    defaultPanel: Schema<"annotations" | "none" | "outline", "annotations" | "none" | "outline", "volatile-defined">;
    annotationColor: Schema<string, string, "volatile-defined">;
    captureScale: Schema<number, number, "volatile-defined">;
    defaultTranslationTarget: Schema<"auto" | "de" | "en" | "es" | "fr" | "it" | "ja" | "ko" | "pt" | "ru" | "zh" | "zh-Hant", "auto" | "de" | "en" | "es" | "fr" | "it" | "ja" | "ko" | "pt" | "ru" | "zh" | "zh-Hant", "volatile-defined">;
    translationEngine: Schema<"browser" | "model", "browser" | "model", "volatile-defined">;
    translationProvider: Schema<string, string, "volatile">;
    translationModel: Schema<string, string, "volatile">;
    translationConcurrency: Schema<number, number, "volatile-defined">;
    captureWatermark: Schema<boolean, boolean, "volatile-defined">;
}>>, Schemastery.ObjectT<NoInfer<{
    historyLimit: Schema<number, number, "volatile-defined">;
    persistReadingState: Schema<boolean, boolean, "volatile-defined">;
    defaultFitMode: Schema<"page" | "width", "page" | "width", "volatile-defined">;
    defaultPanel: Schema<"annotations" | "none" | "outline", "annotations" | "none" | "outline", "volatile-defined">;
    annotationColor: Schema<string, string, "volatile-defined">;
    captureScale: Schema<number, number, "volatile-defined">;
    defaultTranslationTarget: Schema<"auto" | "de" | "en" | "es" | "fr" | "it" | "ja" | "ko" | "pt" | "ru" | "zh" | "zh-Hant", "auto" | "de" | "en" | "es" | "fr" | "it" | "ja" | "ko" | "pt" | "ru" | "zh" | "zh-Hant", "volatile-defined">;
    translationEngine: Schema<"browser" | "model", "browser" | "model", "volatile-defined">;
    translationProvider: Schema<string, string, "volatile">;
    translationModel: Schema<string, string, "volatile">;
    translationConcurrency: Schema<number, number, "volatile-defined">;
    captureWatermark: Schema<boolean, boolean, "volatile-defined">;
}>>, "plain">;
export { DEFAULT_READER_TRANSLATION_PREFERENCES, readerTranslationPreferences, type ReaderDefaultFitMode, type ReaderDefaultPanel, type ReaderTranslationEngine, type ReaderTranslationPreferences, type ReaderTranslationRoute, type ReaderTranslationTarget, type ResolvedReaderConfig, } from '../contract.js';
export declare function resolveReaderConfig(config: ReaderConfig): ResolvedReaderConfig;
//# sourceMappingURL=config.d.ts.map