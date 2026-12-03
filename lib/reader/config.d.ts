/** Configuration for the optional Reader component. */
import type { Volatile } from '@deepseek-ai/cordis';
import Schema from '@deepseek-ai/schemastery';
declare const TRANSLATION_TARGETS: readonly ["auto", "en", "zh", "zh-Hant", "de", "es", "fr", "it", "ja", "ko", "pt", "ru"];
export type ReaderTranslationTarget = (typeof TRANSLATION_TARGETS)[number];
declare const TRANSLATION_ENGINES: readonly ['browser', 'model'];
export type ReaderTranslationEngine = (typeof TRANSLATION_ENGINES)[number];
export type ReaderConfig = {
    [K in keyof ResolvedReaderConfig]?: ResolvedReaderConfig[K] | Volatile<ResolvedReaderConfig[K]>;
};
export declare const ReaderConfigSchema: Schema<Schemastery.ObjectS<NoInfer<{
    historyLimit: Schema<number, number, "volatile-defined">;
    persistReadingState: Schema<boolean, boolean, "volatile-defined">;
    defaultTranslationTarget: Schema<"auto" | "de" | "en" | "es" | "fr" | "it" | "ja" | "ko" | "pt" | "ru" | "zh" | "zh-Hant", "auto" | "de" | "en" | "es" | "fr" | "it" | "ja" | "ko" | "pt" | "ru" | "zh" | "zh-Hant", "volatile-defined">;
    translationEngine: Schema<"browser" | "model", "browser" | "model", "volatile-defined">;
    translationProvider: Schema<string, string, "volatile">;
    translationModel: Schema<string, string, "volatile">;
    translationConcurrency: Schema<number, number, "volatile-defined">;
    captureWatermark: Schema<boolean, boolean, "volatile-defined">;
}>>, Schemastery.ObjectT<NoInfer<{
    historyLimit: Schema<number, number, "volatile-defined">;
    persistReadingState: Schema<boolean, boolean, "volatile-defined">;
    defaultTranslationTarget: Schema<"auto" | "de" | "en" | "es" | "fr" | "it" | "ja" | "ko" | "pt" | "ru" | "zh" | "zh-Hant", "auto" | "de" | "en" | "es" | "fr" | "it" | "ja" | "ko" | "pt" | "ru" | "zh" | "zh-Hant", "volatile-defined">;
    translationEngine: Schema<"browser" | "model", "browser" | "model", "volatile-defined">;
    translationProvider: Schema<string, string, "volatile">;
    translationModel: Schema<string, string, "volatile">;
    translationConcurrency: Schema<number, number, "volatile-defined">;
    captureWatermark: Schema<boolean, boolean, "volatile-defined">;
}>>, "plain">;
export interface ResolvedReaderConfig {
    readonly historyLimit: number;
    readonly persistReadingState: boolean;
    readonly defaultTranslationTarget: ReaderTranslationTarget;
    readonly translationEngine: ReaderTranslationEngine;
    readonly translationProvider?: string;
    readonly translationModel?: string;
    readonly translationConcurrency: number;
    readonly captureWatermark: boolean;
}
export { DEFAULT_READER_TRANSLATION_PREFERENCES, readerTranslationPreferences, type ReaderTranslationPreferences, type ReaderTranslationRoute, } from '../contract.js';
export declare function resolveReaderConfig(config: ReaderConfig): ResolvedReaderConfig;
//# sourceMappingURL=config.d.ts.map