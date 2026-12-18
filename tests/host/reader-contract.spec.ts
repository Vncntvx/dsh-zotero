import { describe, expect, it } from 'vitest'
import {
  ReaderConfigSchema,
  readerTranslationPreferences,
  resolveReaderConfig,
} from '../../src/reader/config.js'

describe('Reader contracts', () => {
  it('uses schema defaults for a mounted Reader component', () => {
    const value = ReaderConfigSchema({})
    expect(resolveReaderConfig(value)).toEqual({
      historyLimit: 50,
      persistReadingState: true,
      defaultFitMode: 'width',
      defaultPanel: 'none',
      defaultTranslationTarget: 'auto',
      translationEngine: 'browser',
      translationConcurrency: 4,
      captureWatermark: false,
      annotationColor: '#ffd400',
      captureScale: 2,
    })
  })

  it('preserves explicit Reader settings supplied without volatile wrappers', () => {
    const settings = {
      historyLimit: 12,
      persistReadingState: false,
      defaultFitMode: 'width',
      defaultPanel: 'none',
      defaultTranslationTarget: 'ja',
      translationEngine: 'model',
      translationProvider: 'deepseek',
      translationModel: 'deepseek-chat',
      translationConcurrency: 6,
      captureWatermark: true,
      annotationColor: '#ffd400',
      captureScale: 2,
    } as const
    expect(resolveReaderConfig(settings)).toEqual(settings)
  })

  it('bounds model translation concurrency', () => {
    expect(resolveReaderConfig(ReaderConfigSchema({ translationConcurrency: 8 }))).toMatchObject({
      translationConcurrency: 8,
    })
    expect(() => ReaderConfigSchema({ translationConcurrency: 0 })).toThrow()
    expect(() => ReaderConfigSchema({ translationConcurrency: 9 })).toThrow()
    expect(() => ReaderConfigSchema({ translationConcurrency: 2.5 })).toThrow()
  })

  it('validates the default translation target against supported Reader languages', () => {
    expect(
      resolveReaderConfig(ReaderConfigSchema({ defaultTranslationTarget: 'fr' })),
    ).toMatchObject({ defaultTranslationTarget: 'fr' })
    expect(() => ReaderConfigSchema({ defaultTranslationTarget: 'xx-invalid' as never })).toThrow()
  })

  it('projects a complete provider route only and keeps a partial pair on the Session model', () => {
    const complete = resolveReaderConfig(
      ReaderConfigSchema({
        translationEngine: 'model',
        translationProvider: 'deepseek',
        translationModel: 'deepseek-chat',
      }),
    )
    expect(readerTranslationPreferences(complete)).toEqual({
      target: 'auto',
      engine: 'model',
      route: { provider: 'deepseek', model: 'deepseek-chat' },
    })
    const partial = resolveReaderConfig(ReaderConfigSchema({ translationProvider: 'deepseek' }))
    expect(readerTranslationPreferences(partial)).toEqual({
      target: 'auto',
      engine: 'browser',
      invalidRoute: true,
    })
    expect(() => ReaderConfigSchema({ translationEngine: 'auto' as never })).toThrow()
  })
})
