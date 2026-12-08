// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { ReaderTranslation } from '../../../src/client/reader/ReaderTranslation.tsx'
import { ReaderTranslationPreferencesContext } from '../../../src/client/reader/translation-preferences.ts'
import { readerEn } from '../../../src/client/reader/locales.ts'
import { deferred } from '../../helpers/sync.ts'
import { makeTranslate } from '../helpers/mock-translate.ts'

const t = makeTranslate(readerEn)
const text = 'Une expérience'

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

it('requires confirmation and reuses the language-pair result for the same excerpt', async () => {
  const translated = 'An experiment'
  const create = vi
    .fn()
    .mockResolvedValue({ translate: vi.fn().mockResolvedValue(translated), destroy: vi.fn() })
  vi.stubGlobal('Translator', { create })
  const quote = vi.fn(() => true)
  const cache = new Map<string, string>()
  const props = {
    t,
    text,
    tabSignal: new AbortController().signal,
    cache,
    onQuote: quote,
    onClose: vi.fn(),
  }
  function request() {
    fireEvent.change(screen.getByLabelText(readerEn.translationSource), { target: { value: 'fr' } })
    fireEvent.change(screen.getByLabelText(readerEn.translationTarget), { target: { value: 'en' } })
    fireEvent.click(screen.getByRole('button', { name: readerEn.translate }))
  }
  const first = render(<ReaderTranslation {...props} />)
  expect(create).not.toHaveBeenCalled()
  request()
  expect(await screen.findByText(translated)).toBeTruthy()
  expect(screen.getByText(text)).toBeTruthy()
  first.unmount()
  render(<ReaderTranslation {...props} />)
  request()
  expect(screen.getByText(translated)).toBeTruthy()
  expect(create).toHaveBeenCalledTimes(1)
  fireEvent.click(screen.getByRole('button', { name: readerEn.translationQuote }))
  expect(quote).toHaveBeenCalledExactlyOnceWith({
    text: translated,
    target: 'en',
    engine: 'browser',
  })
})

it('starts with the configured default target language', () => {
  const create = vi.fn().mockResolvedValue({
    translate: vi.fn().mockResolvedValue('Ein Experiment'),
    destroy: vi.fn(),
  })
  vi.stubGlobal('Translator', { create })
  render(
    <ReaderTranslationPreferencesContext.Provider value={{ target: 'de', engine: 'browser' }}>
      <ReaderTranslation
        t={t}
        text={text}
        tabSignal={new AbortController().signal}
        cache={new Map()}
        onClose={vi.fn()}
      />
    </ReaderTranslationPreferencesContext.Provider>,
  )
  expect(screen.getByLabelText(readerEn.translationTarget)).toHaveProperty('value', 'de')
})

it('makes the configured engine the primary action while keeping the other reachable', () => {
  vi.stubGlobal('Translator', { create: vi.fn() })
  render(
    <ReaderTranslationPreferencesContext.Provider value={{ target: 'auto', engine: 'model' }}>
      <ReaderTranslation
        t={t}
        text={text}
        tabSignal={new AbortController().signal}
        cache={new Map()}
        onClose={vi.fn()}
        modelTranslation={vi.fn()}
      />
    </ReaderTranslationPreferencesContext.Provider>,
  )
  expect(screen.getByRole('button', { name: readerEn.translationModel }).className).toMatch(
    /_primary_/,
  )
  expect(screen.getByRole('button', { name: readerEn.translate }).className).toMatch(/_outline_/)
  expect(screen.queryByText(readerEn.translationLocal)).toBeNull()
})

it('labels the model action as the pinned route when one is configured', () => {
  vi.stubGlobal('Translator', undefined)
  render(
    <ReaderTranslationPreferencesContext.Provider
      value={{ target: 'auto', engine: 'model', route: { provider: 'pinned', model: 'pinned' } }}
    >
      <ReaderTranslation
        t={t}
        text={text}
        tabSignal={new AbortController().signal}
        cache={new Map()}
        onClose={vi.fn()}
        modelTranslation={vi.fn()}
      />
    </ReaderTranslationPreferencesContext.Provider>,
  )
  expect(screen.getByRole('button', { name: readerEn.translationModelPinned })).toBeTruthy()
  expect(screen.queryByRole('button', { name: readerEn.translationModel })).toBeNull()
})

it('shows browser language-model download progress', async () => {
  const timeout = vi.spyOn(AbortSignal, 'timeout')
  const translation = deferred<string>()
  const create = vi
    .fn()
    .mockImplementation(
      ({
        monitor,
      }: {
        monitor?: (monitor: {
          addEventListener: (_type: string, listener: (event: { loaded: number }) => void) => void
        }) => void
      }) => {
        monitor?.({ addEventListener: (_type, listener) => listener({ loaded: 0.42 }) })
        return Promise.resolve({
          translate: vi.fn().mockReturnValue(translation.promise),
          destroy: vi.fn(),
        })
      },
    )
  vi.stubGlobal('Translator', { create })
  render(
    <ReaderTranslation
      t={t}
      text={text}
      tabSignal={new AbortController().signal}
      cache={new Map()}
      onClose={vi.fn()}
    />,
  )
  fireEvent.change(screen.getByLabelText(readerEn.translationSource), { target: { value: 'fr' } })
  fireEvent.change(screen.getByLabelText(readerEn.translationTarget), { target: { value: 'en' } })
  fireEvent.click(screen.getByRole('button', { name: readerEn.translate }))
  const progress = t('translationDownloadProgress', { percent: 42 })
  expect((await screen.findByText(progress)).closest('[role="status"]')).not.toBeNull()
  expect(timeout).toHaveBeenCalledWith(5 * 60_000)
  translation.resolve('An experiment')
  await screen.findByText('An experiment')
  expect(screen.queryByText(progress)).toBeNull()
})

it('aborts an outstanding translation when the panel closes', () => {
  const pending = deferred<never>()
  const create = vi.fn((_options: { signal: AbortSignal }) => pending.promise)
  vi.stubGlobal('Translator', { create })
  const { unmount } = render(
    <ReaderTranslation
      t={t}
      text={text}
      tabSignal={new AbortController().signal}
      cache={new Map()}
      onClose={vi.fn()}
    />,
  )
  fireEvent.change(screen.getByLabelText(readerEn.translationSource), { target: { value: 'fr' } })
  fireEvent.change(screen.getByLabelText(readerEn.translationTarget), { target: { value: 'en' } })
  fireEvent.click(screen.getByRole('button', { name: readerEn.translate }))
  const signal = create.mock.calls[0]?.[0].signal
  expect(signal?.aborted).toBe(false)
  unmount()
  expect(signal?.aborted).toBe(true)
  pending.reject(signal?.reason)
})

it('offers a Composer request in the chosen language when the browser translator is absent', () => {
  vi.stubGlobal('Translator', undefined)
  const onModelRequest = vi.fn(() => true)
  const onClose = vi.fn()
  render(
    <ReaderTranslation
      t={t}
      text={text}
      tabSignal={new AbortController().signal}
      cache={new Map()}
      onClose={onClose}
      onModelRequest={onModelRequest}
    />,
  )
  expect(screen.queryByRole('button', { name: readerEn.translate })).toBeNull()
  fireEvent.change(screen.getByLabelText(readerEn.translationTarget), { target: { value: 'ja' } })
  fireEvent.click(screen.getByRole('button', { name: readerEn.translateInChat }))
  expect(onModelRequest).toHaveBeenCalledExactlyOnceWith('Japanese')
  expect(onClose).toHaveBeenCalledOnce()
})

it('sends just the excerpt to the session model after an explicit click and displays both texts', async () => {
  vi.stubGlobal('Translator', undefined)
  const cache = new Map<string, string>()
  const modelTranslation = vi.fn().mockResolvedValue('実験')
  render(
    <ReaderTranslation
      t={t}
      text={text}
      tabSignal={new AbortController().signal}
      cache={cache}
      onClose={vi.fn()}
      modelTranslation={modelTranslation}
    />,
  )
  fireEvent.change(screen.getByLabelText(readerEn.translationTarget), { target: { value: 'ja' } })
  expect(modelTranslation).not.toHaveBeenCalled()
  fireEvent.click(screen.getByRole('button', { name: readerEn.translationModel }))
  expect(await screen.findByText('実験')).toBeTruthy()
  expect(screen.getByText(text)).toBeTruthy()
  expect(modelTranslation).toHaveBeenCalledExactlyOnceWith(text, 'ja', expect.any(AbortSignal))
  expect(cache.size).toBe(0)
})

it('rejects an empty model response and lets the user retry and review a complete translation', async () => {
  vi.stubGlobal('Translator', undefined)
  const translate = vi.fn().mockResolvedValueOnce('  ').mockResolvedValueOnce('An experiment')
  const onQuote = vi.fn().mockReturnValueOnce(false).mockReturnValueOnce(true)
  const onClose = vi.fn()
  const notify = vi.fn()
  render(
    <ReaderTranslation
      t={t}
      text={text}
      tabSignal={new AbortController().signal}
      cache={new Map()}
      onClose={onClose}
      notify={notify}
      onQuote={onQuote}
      modelTranslation={translate}
    />,
  )
  const model = screen.getByRole('button', { name: readerEn.translationModel })
  fireEvent.click(model)
  await vi.waitFor(() => expect(notify).toHaveBeenLastCalledWith(readerEn.translationFailed))
  expect(screen.queryByRole('button', { name: readerEn.translationQuote })).toBeNull()

  fireEvent.click(model)
  await screen.findByText('An experiment')
  const quote = screen.getByRole('button', { name: readerEn.translationQuote })
  fireEvent.click(quote)
  expect(notify).toHaveBeenLastCalledWith(readerEn.quoteFailed)
  expect(onClose).not.toHaveBeenCalled()
  fireEvent.click(quote)
  expect(onClose).toHaveBeenCalledOnce()
  expect(translate).toHaveBeenCalledTimes(2)
})

it('bounds local translations and evicts only the oldest cached excerpt when the cache is full', async () => {
  const reply = vi.fn().mockResolvedValue('An experiment')
  const destroy = vi.fn()
  vi.stubGlobal('Translator', { create: vi.fn().mockResolvedValue({ translate: reply, destroy }) })
  const cache = new Map(Array.from({ length: 12 }, (_, index) => [String(index), 'Earlier text']))
  render(
    <ReaderTranslation
      t={t}
      text={text}
      tabSignal={new AbortController().signal}
      cache={cache}
      onClose={vi.fn()}
    />,
  )
  fireEvent.change(screen.getByLabelText(readerEn.translationSource), { target: { value: 'fr' } })
  fireEvent.change(screen.getByLabelText(readerEn.translationTarget), { target: { value: 'en' } })
  fireEvent.click(screen.getByRole('button', { name: readerEn.translate }))
  await screen.findByText('An experiment')
  expect(cache.size).toBe(12)
  expect(cache.has('0')).toBe(false)
  expect(cache.get('1')).toBe('Earlier text')
  expect(cache.get(JSON.stringify(['fr', 'en', text]))).toBe('An experiment')
  expect(destroy).toHaveBeenCalledOnce()
})

it('reports a failed copy and omits quote/model actions when the reader provides none', async () => {
  const write = deferred<void>()
  const writeText = vi.fn().mockReturnValue(write.promise)
  vi.stubGlobal(
    'navigator',
    Object.create(navigator, { language: { value: 'en-US' }, clipboard: { value: { writeText } } }),
  )
  const execCommand = Object.getOwnPropertyDescriptor(document, 'execCommand')
  Object.defineProperty(document, 'execCommand', {
    configurable: true,
    value: vi.fn(() => false),
  })
  vi.stubGlobal('Translator', {
    create: vi.fn().mockResolvedValue({
      translate: vi.fn().mockResolvedValue('An experiment'),
      destroy: vi.fn(),
    }),
  })
  const notify = vi.fn()
  render(
    <ReaderTranslation
      t={t}
      text={text}
      tabSignal={new AbortController().signal}
      cache={new Map()}
      onClose={vi.fn()}
      notify={notify}
    />,
  )
  fireEvent.change(screen.getByLabelText(readerEn.translationSource), { target: { value: 'fr' } })
  fireEvent.change(screen.getByLabelText(readerEn.translationTarget), { target: { value: 'en' } })
  fireEvent.click(screen.getByRole('button', { name: readerEn.translate }))
  expect(await screen.findByText('An experiment')).toBeTruthy()
  expect(screen.queryByRole('button', { name: readerEn.translationQuote })).toBeNull()
  try {
    fireEvent.click(screen.getByRole('button', { name: readerEn.translationCopy }))
    expect(writeText).toHaveBeenCalledExactlyOnceWith('An experiment')
    await act(async () => write.reject(new DOMException('blocked', 'NotAllowedError')))
    await waitFor(() => expect(notify).toHaveBeenLastCalledWith(readerEn.translationCopyFailed))
  } finally {
    if (execCommand) Object.defineProperty(document, 'execCommand', execCommand)
    else Reflect.deleteProperty(document, 'execCommand')
  }
})
