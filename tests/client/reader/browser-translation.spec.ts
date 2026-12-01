import { expect, it, vi } from 'vitest'
import {
  browserTranslationProvider,
  browserTranslationSession,
  guessBrowserTranslationSource,
} from '../../../src/client/reader/browser-translation.ts'

function fixture() {
  const detector = {
    detect: vi.fn().mockResolvedValue([{ detectedLanguage: 'fr', confidence: 0.96 }]),
    destroy: vi.fn(),
  }
  const translator = { translate: vi.fn().mockResolvedValue('An experiment'), destroy: vi.fn() }
  const apis = {
    LanguageDetector: { create: vi.fn().mockResolvedValue(detector) },
    Translator: { create: vi.fn().mockResolvedValue(translator) },
  }
  return { provider: browserTranslationProvider(apis)!, detector, translator, apis }
}

it('is absent when the browser has no translator', () => {
  expect(browserTranslationProvider({})).toBeUndefined()
})

it('detects the selected passage locally and disposes both models', async () => {
  const { provider, detector, translator, apis } = fixture()
  const signal = new AbortController().signal
  await expect(provider.translate('Une expérience', 'auto', 'en', signal)).resolves.toBe(
    'An experiment',
  )
  expect(detector.detect).toHaveBeenCalledExactlyOnceWith('Une expérience', { signal })
  expect(apis.Translator.create).toHaveBeenCalledExactlyOnceWith(
    expect.objectContaining({
      sourceLanguage: 'fr',
      targetLanguage: 'en',
      signal,
    }),
  )
  expect(translator.translate).toHaveBeenCalledExactlyOnceWith('Une expérience', { signal })
  expect(detector.destroy).toHaveBeenCalledOnce()
  expect(translator.destroy).toHaveBeenCalledOnce()
})

it('reports bounded model-download progress for detection and translation', async () => {
  const { provider, apis } = fixture()
  const onProgress = vi.fn()
  const signal = new AbortController().signal
  await provider.translate('Une expérience', 'auto', 'en', signal, onProgress)
  const detectorMonitor = apis.LanguageDetector.create.mock.calls[0]?.[0].monitor
  const translatorMonitor = apis.Translator.create.mock.calls[0]?.[0].monitor
  detectorMonitor?.({
    addEventListener: (
      _type: 'downloadprogress',
      listener: (event: Event & { loaded: number }) => void,
    ) => listener({ loaded: 0.4 } as Event & { loaded: number }),
  })
  translatorMonitor?.({
    addEventListener: (
      _type: 'downloadprogress',
      listener: (event: Event & { loaded: number }) => void,
    ) => listener({ loaded: 1.2 } as Event & { loaded: number }),
  })
  expect(onProgress.mock.calls).toEqual([[undefined], [undefined], [40], [100]])
})

it('offers manual language selection when detection is unavailable or uncertain', async () => {
  const { provider, detector, apis } = fixture()
  detector.detect.mockResolvedValue([])
  const signal = new AbortController().signal
  await expect(provider.translate('Une expérience', 'auto', 'en', signal)).rejects.toThrow(
    'identified',
  )
  expect(apis.Translator.create).not.toHaveBeenCalled()
  expect(detector.destroy).toHaveBeenCalledOnce()
  await expect(provider.translate('Une expérience', 'fr', 'en', signal)).resolves.toBe(
    'An experiment',
  )
})

it('releases the translator even when the passage fails to translate', async () => {
  const { provider, translator } = fixture()
  translator.translate.mockRejectedValue(new Error('Language pair unavailable'))
  await expect(
    provider.translate('Une expérience', 'fr', 'en', new AbortController().signal),
  ).rejects.toThrow('unavailable')
  expect(translator.destroy).toHaveBeenCalledOnce()
})

it('returns the passage when the chosen languages match', async () => {
  const { provider, apis } = fixture()
  await expect(
    provider.translate('Une expérience', 'fr', 'fr', new AbortController().signal),
  ).resolves.toBe('Une expérience')
  expect(apis.Translator.create).not.toHaveBeenCalled()
})

it('starts one translator with the click and reuses it for every document chunk', async () => {
  const translator = { translate: vi.fn(async (text: string) => `译:${text}`), destroy: vi.fn() }
  const create = vi.fn(async () => translator)
  const session = browserTranslationSession(
    { source: 'en', target: 'zh', signal: new AbortController().signal },
    { Translator: { create } },
  )!
  expect(create).toHaveBeenCalledExactlyOnceWith(
    expect.objectContaining({ sourceLanguage: 'en', targetLanguage: 'zh' }),
  )
  await expect(session.translate('one', new AbortController().signal)).resolves.toBe('译:one')
  await expect(session.translate('two', new AbortController().signal)).resolves.toBe('译:two')
  expect(create).toHaveBeenCalledOnce()
  expect(translator.translate).toHaveBeenCalledTimes(2)
  session.close()
  await vi.waitFor(() => expect(translator.destroy).toHaveBeenCalledOnce())
})

it('serializes chunks on the one browser translator', async () => {
  let resolveFirst: ((value: string) => void) | undefined
  const translator = {
    translate: vi
      .fn()
      .mockImplementationOnce(() => new Promise<string>((resolve) => (resolveFirst = resolve)))
      .mockResolvedValueOnce('second'),
    destroy: vi.fn(),
  }
  const session = browserTranslationSession(
    { source: 'en', target: 'zh', signal: new AbortController().signal },
    { Translator: { create: vi.fn(async () => translator) } },
  )!
  const first = session.translate('one', new AbortController().signal)
  const second = session.translate('two', new AbortController().signal)
  await vi.waitFor(() => expect(translator.translate).toHaveBeenCalledOnce())
  resolveFirst?.('first')
  await expect(first).resolves.toBe('first')
  await expect(second).resolves.toBe('second')
  expect(translator.translate.mock.calls.map(([text]) => text)).toEqual(['one', 'two'])
  session.close()
})

it('fails a browser download that never starts instead of hanging the job', async () => {
  vi.useFakeTimers()
  const session = browserTranslationSession(
    { source: 'en', target: 'zh', signal: new AbortController().signal },
    { Translator: { create: vi.fn(() => new Promise<never>(() => {})) } },
  )!
  const pending = expect(session.translate('one', new AbortController().signal)).rejects.toThrow(
    'did not start',
  )
  await vi.advanceTimersByTimeAsync(31_000)
  await pending
  session.close()
  vi.useRealTimers()
})

it('returns the document when its language already matches the target', async () => {
  const create = vi.fn()
  const session = browserTranslationSession(
    { source: 'zh', target: 'zh', signal: new AbortController().signal },
    { Translator: { create } },
  )!
  await expect(session.translate('中文', new AbortController().signal)).resolves.toBe('中文')
  expect(create).not.toHaveBeenCalled()
  session.close()
})

it('guesses the document source when browser detection is unavailable', () => {
  expect(guessBrowserTranslationSource('This article examines information systems.')).toBe('en')
  expect(guessBrowserTranslationSource('本文研究信息系统与组织绩效之间的关系。')).toBe('zh')
  expect(guessBrowserTranslationSource('これは情報システムの研究です。')).toBe('ja')
  expect(guessBrowserTranslationSource('정보 시스템 연구입니다.')).toBe('ko')
  expect(guessBrowserTranslationSource('Исследование информационных систем.')).toBe('ru')
})
