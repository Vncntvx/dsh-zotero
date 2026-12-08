/** `dsh-zotero/reader` optional component entry point. */

export { default, ReaderService } from './service.js'
export {
  DEFAULT_READER_TRANSLATION_PREFERENCES,
  ReaderConfigSchema,
  readerTranslationPreferences,
  resolveReaderConfig,
  type ReaderConfig,
  type ReaderTranslationEngine,
  type ReaderTranslationPreferences,
  type ReaderTranslationRoute,
  type ReaderTranslationTarget,
  type ResolvedReaderConfig,
} from './config.js'
// Identity, evidence shapes, and reading state are internals of this
// component. Code that needs them imports the owning module directly; the
// public entry stays the component class, its config, and the translation
// preferences that a host may resolve.
