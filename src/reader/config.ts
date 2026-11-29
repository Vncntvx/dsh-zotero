/** Configuration for the optional Reader component. */
import type { Volatile } from '@deepseek-ai/cordis'
import Schema from '@deepseek-ai/schemastery'
import { ZOTERO_READER_TRANSLATION_LANGUAGES } from '../constants.js'
import { currentVolatile, schemaChoices } from '../schema-helpers.js'

const TRANSLATION_TARGETS = ['auto', ...ZOTERO_READER_TRANSLATION_LANGUAGES] as const
export type ReaderTranslationTarget = (typeof TRANSLATION_TARGETS)[number]

export type ReaderConfig = {
  [K in keyof ResolvedReaderConfig]?: ResolvedReaderConfig[K] | Volatile<ResolvedReaderConfig[K]>
}

export const ReaderConfigSchema = Schema.object({
  historyLimit: Schema.number()
    .default(50)
    .min(1)
    .max(500)
    .step(1)
    .description('Maximum Reader history entries retained in the browser.')
    .volatile(),
  persistReadingState: Schema.boolean()
    .default(true)
    .description('Persist attachment-scoped Reader position and viewing preferences.')
    .volatile(),
  defaultTranslationTarget: schemaChoices(TRANSLATION_TARGETS)
    .default('auto')
    .description('Default language for Reader selection translation.')
    .volatile(),
  captureWatermark: Schema.boolean()
    .default(false)
    .description('Include the document title and page labels in the PDF capture footer by default.')
    .volatile(),
})

export interface ResolvedReaderConfig {
  readonly historyLimit: number
  readonly persistReadingState: boolean
  readonly defaultTranslationTarget: ReaderTranslationTarget
  readonly captureWatermark: boolean
}

export function resolveReaderConfig(config: ReaderConfig): ResolvedReaderConfig {
  return {
    historyLimit: currentVolatile(config.historyLimit) ?? 50,
    persistReadingState: currentVolatile(config.persistReadingState) ?? true,
    defaultTranslationTarget: currentVolatile(config.defaultTranslationTarget) ?? 'auto',
    captureWatermark: currentVolatile(config.captureWatermark) ?? false,
  }
}
