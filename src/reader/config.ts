/** Configuration for the optional Reader component. */
import type { Volatile } from '@deepseek-ai/cordis'
import Schema from '@deepseek-ai/schemastery'
import {
  ZOTERO_READER_ANNOTATION_COLOR_DEFAULT,
  ZOTERO_READER_CAPTURE_SCALE_DEFAULT,
  ZOTERO_READER_FIT_MODE_DEFAULT,
  ZOTERO_READER_HISTORY_DEFAULT_LIMIT,
  ZOTERO_READER_HISTORY_PERSIST_DEFAULT,
  ZOTERO_READER_PANEL_DEFAULT,
  ZOTERO_READER_TRANSLATION_LANGUAGES,
} from '../constants.js'
import { currentVolatile, schemaChoices } from '../schema-helpers.js'

const TRANSLATION_TARGETS = ['auto', ...ZOTERO_READER_TRANSLATION_LANGUAGES] as const
export type ReaderTranslationTarget = (typeof TRANSLATION_TARGETS)[number]

const TRANSLATION_ENGINES = ['browser', 'model'] as const
export type ReaderTranslationEngine = (typeof TRANSLATION_ENGINES)[number]

const FIT_MODES = ['width', 'page'] as const
export type ReaderDefaultFitMode = (typeof FIT_MODES)[number]

const PANEL_MODES = ['none', 'outline', 'annotations'] as const
export type ReaderDefaultPanel = (typeof PANEL_MODES)[number]

/** The one colour shape the Reader paints; presets and custom values both match it. */
const ANNOTATION_COLOR_PATTERN = /^#[\da-f]{6}$/i

export type ReaderConfig = {
  [K in keyof ResolvedReaderConfig]?: ResolvedReaderConfig[K] | Volatile<ResolvedReaderConfig[K]>
}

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
  defaultFitMode: schemaChoices(FIT_MODES)
    .default(ZOTERO_READER_FIT_MODE_DEFAULT)
    .description('Initial fit mode for a PDF without a saved reading position.')
    .volatile(),
  defaultPanel: schemaChoices(PANEL_MODES)
    .default(ZOTERO_READER_PANEL_DEFAULT)
    .description('Panel arrangement opened for a PDF without a saved reading position.')
    .volatile(),
  annotationColor: Schema.string()
    .pattern(ANNOTATION_COLOR_PATTERN)
    .default(ZOTERO_READER_ANNOTATION_COLOR_DEFAULT)
    .description('Default colour for new Reader annotations.')
    .volatile(),
  captureScale: Schema.number()
    .default(ZOTERO_READER_CAPTURE_SCALE_DEFAULT)
    .min(1)
    .max(3)
    .step(1)
    .description('Pixel-scale cap for a captured PDF region, 1-3.')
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
    .description(
      'Registered model provider route for Reader translation; pair it with translationModel.',
    )
    .volatile(),
  translationModel: Schema.string()
    .description(
      'Provider-owned model id for Reader translation; pair it with translationProvider.',
    )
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
})

export interface ResolvedReaderConfig {
  readonly historyLimit: number
  readonly persistReadingState: boolean
  readonly defaultFitMode: ReaderDefaultFitMode
  readonly defaultPanel: ReaderDefaultPanel
  readonly annotationColor: string
  readonly captureScale: number
  readonly defaultTranslationTarget: ReaderTranslationTarget
  readonly translationEngine: ReaderTranslationEngine
  readonly translationProvider?: string
  readonly translationModel?: string
  readonly translationConcurrency: number
  readonly captureWatermark: boolean
}

export {
  DEFAULT_READER_TRANSLATION_PREFERENCES,
  readerTranslationPreferences,
  type ReaderTranslationPreferences,
  type ReaderTranslationRoute,
} from '../contract.js'

export function resolveReaderConfig(config: ReaderConfig): ResolvedReaderConfig {
  const translationProvider = currentVolatile(config.translationProvider)
  const translationModel = currentVolatile(config.translationModel)
  return {
    historyLimit: currentVolatile(config.historyLimit) ?? ZOTERO_READER_HISTORY_DEFAULT_LIMIT,
    persistReadingState:
      currentVolatile(config.persistReadingState) ?? ZOTERO_READER_HISTORY_PERSIST_DEFAULT,
    defaultFitMode: currentVolatile(config.defaultFitMode) ?? ZOTERO_READER_FIT_MODE_DEFAULT,
    defaultPanel: currentVolatile(config.defaultPanel) ?? ZOTERO_READER_PANEL_DEFAULT,
    annotationColor:
      currentVolatile(config.annotationColor) ?? ZOTERO_READER_ANNOTATION_COLOR_DEFAULT,
    captureScale: currentVolatile(config.captureScale) ?? ZOTERO_READER_CAPTURE_SCALE_DEFAULT,
    defaultTranslationTarget: currentVolatile(config.defaultTranslationTarget) ?? 'auto',
    translationEngine: currentVolatile(config.translationEngine) ?? 'browser',
    ...(translationProvider === undefined ? {} : { translationProvider }),
    ...(translationModel === undefined ? {} : { translationModel }),
    translationConcurrency: currentVolatile(config.translationConcurrency) ?? 4,
    captureWatermark: currentVolatile(config.captureWatermark) ?? false,
  }
}
