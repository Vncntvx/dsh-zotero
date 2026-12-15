import { describe, expect, it } from 'vitest'
import {
  ReaderConfigSchema,
  readerTranslationPreferences,
  resolveReaderConfig,
} from '../../src/reader/config.js'
import {
  documentIdentityKey,
  sameDocument,
  type ReaderDocumentRef,
} from '../../src/reader/identity.js'
import { normalizeReadingState, readingStateStorageKeyOf } from '../../src/reader/reading-state.js'
import type { ReadingState } from '../../src/contract.js'

const documentRef: ReaderDocumentRef = {
  instanceId: 'instance-a',
  libraryRef: 'zotero://user/0/',
  itemRef: 'zotero://user/0/items/ITEM1234',
  attachmentRef: 'zotero://user/0/attachment/ATT1234',
  documentType: 'pdf',
  contentFingerprint: 'sha256:abc',
}

describe('Reader contracts', () => {
  it('keeps document identity scoped to instance, library, attachment, and content', () => {
    const sameAttachment = { ...documentRef }
    const otherInstance = { ...documentRef, instanceId: 'instance-b' }
    expect(documentIdentityKey(documentRef)).toContain('ATT1234')
    expect(sameDocument(documentRef, sameAttachment)).toBe(true)
    expect(sameDocument(documentRef, otherInstance)).toBe(false)
    expect(readingStateStorageKeyOf(documentRef)).toContain('dsh-zotero:reader:state:')
  })

  it('normalizes invalid reading values without changing the attachment identity', () => {
    const state: ReadingState = {
      pageIndex: -1,
      pageOffset: -2,
      zoom: 20,
      fitMode: 'width',
      rotation: 90,
      attachmentRef: documentRef.attachmentRef,
      panels: { outline: true, info: false },
      readingSeconds: -5,
      lastVisitedAt: -1,
    }
    expect(normalizeReadingState(state)).toMatchObject({
      pageIndex: 0,
      pageOffset: 0,
      zoom: 8,
      rotation: 90,
      attachmentRef: documentRef.attachmentRef,
      readingSeconds: 0,
      lastVisitedAt: 0,
    })
  })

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
