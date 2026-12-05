import Schema from '@deepseek-ai/schemastery';
import { ZOTERO_READER_HISTORY_DEFAULT_LIMIT, ZOTERO_READER_HISTORY_PERSIST_DEFAULT, ZOTERO_READER_TRANSLATION_LANGUAGES, } from '../constants.js';
import { currentVolatile, schemaChoices } from '../schema-helpers.js';
const TRANSLATION_TARGETS = ['auto', ...ZOTERO_READER_TRANSLATION_LANGUAGES];
const TRANSLATION_ENGINES = ['browser', 'model'];
export const ReaderConfigSchema = Schema.object({
    historyLimit: Schema.number()
        .default(ZOTERO_READER_HISTORY_DEFAULT_LIMIT)
        .min(1)
        .max(500)
        .step(1)
        .description('Maximum Reader history entries retained in the browser.')
        .volatile(),
    persistReadingState: Schema.boolean()
        .default(ZOTERO_READER_HISTORY_PERSIST_DEFAULT)
        .description('Persist attachment-scoped Reader position and viewing preferences.')
        .volatile(),
    defaultTranslationTarget: schemaChoices(TRANSLATION_TARGETS)
        .default('auto')
        .description('Default language for Reader selection translation.')
        .volatile(),
    translationEngine: schemaChoices(TRANSLATION_ENGINES)
        .default('browser')
        .description('Preferred engine for Reader selection translation.')
        .volatile(),
    translationProvider: Schema.string()
        .description('Registered model provider route for Reader translation; pair it with translationModel.')
        .volatile(),
    translationModel: Schema.string()
        .description('Provider-owned model id for Reader translation; pair it with translationProvider.')
        .volatile(),
    translationConcurrency: Schema.number()
        .default(4)
        .min(1)
        .max(8)
        .step(1)
        .description('Parallel model translation chunk requests, 1-8.')
        .volatile(),
    captureWatermark: Schema.boolean()
        .default(false)
        .description('Include the document title and page labels in the PDF capture footer by default.')
        .volatile(),
});
export { DEFAULT_READER_TRANSLATION_PREFERENCES, readerTranslationPreferences, } from '../contract.js';
export function resolveReaderConfig(config) {
    const translationProvider = currentVolatile(config.translationProvider);
    const translationModel = currentVolatile(config.translationModel);
    return {
        historyLimit: currentVolatile(config.historyLimit) ?? ZOTERO_READER_HISTORY_DEFAULT_LIMIT,
        persistReadingState: currentVolatile(config.persistReadingState) ?? ZOTERO_READER_HISTORY_PERSIST_DEFAULT,
        defaultTranslationTarget: currentVolatile(config.defaultTranslationTarget) ?? 'auto',
        translationEngine: currentVolatile(config.translationEngine) ?? 'browser',
        ...(translationProvider === undefined ? {} : { translationProvider }),
        ...(translationModel === undefined ? {} : { translationModel }),
        translationConcurrency: currentVolatile(config.translationConcurrency) ?? 4,
        captureWatermark: currentVolatile(config.captureWatermark) ?? false,
    };
}
//# sourceMappingURL=config.js.map