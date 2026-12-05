// @vitest-environment jsdom
import 'fake-indexeddb/auto'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { ParsedDocumentTab } from '../../../src/client/components/library/ParsedDocumentTab.tsx'
import {
  clearParsedTranslation,
  saveParsedTranslation,
} from '../../../src/client/components/library/parsed-translation-storage.ts'
import { clearParsedTranslationJobs } from '../../../src/client/components/library/parsed-translation-jobs.ts'
import type { ResolvedReaderConfig } from '../../../src/reader/config.ts'
import { mockT } from '../helpers/mock-translate.ts'
import {
  composer,
  documentRead,
  METADATA,
  parsedRuntime,
  SESSION,
} from './support/parsed-document.tsx'

const owned: Awaited<ReturnType<typeof parsedRuntime>>[] = []
afterEach(async () => {
  cleanup()
  for (const runtime of owned.splice(0)) await runtime.dispose()
  window.localStorage.clear()
  clearParsedTranslationJobs()
  await clearParsedTranslation({
    artifactId: METADATA.artifactId,
    fingerprint: METADATA.fingerprint,
  })
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

const config = {
  defaultTranslationTarget: 'en',
  translationEngine: 'model',
  translationProvider: 'test',
  translationModel: 'test',
  translationConcurrency: 4,
} as ResolvedReaderConfig

const text = `# Selected heading\n\n${Array.from(
  { length: 500 },
  (_, index) => `Selected paragraph ${index}.`,
).join('\n\n')}`

async function mount(
  readerConfigValue: ResolvedReaderConfig = config,
  translateImpl: (input: { text: string }) => Promise<string> = async ({ text }) =>
    text.replaceAll('Selected', 'Translated'),
) {
  const actions = composer()
  const runtime = await parsedRuntime(documentRead(text, { title: 'Paper' }))
  owned.push(runtime)
  const translate = vi.fn(translateImpl)
  const readerSnapshot = { status: 'ready' as const, value: readerConfigValue }
  const readerConfig = {
    subscribe: () => () => {},
    getSnapshot: () => readerSnapshot,
  }
  const session = {
    removed: false,
    subagent: null,
    running: false,
    openState: 'open',
    blank: false,
  }
  const defaults = runtime.props({ actions })
  const props = {
    ...defaults,
    readerConfig,
    translate,
    useRemoteAccess: () => true,
    useSession: (selector: (snapshot: typeof session) => unknown) => selector(session),
  } as typeof defaults
  render(<ParsedDocumentTab {...props} />)
  await screen.findByText('Selected paragraph 0.')
  return translate
}

it('translates the whole Markdown document and switches between source and translation', async () => {
  const translate = await mount()
  expect(screen.queryByRole('tablist')).toBeNull()
  fireEvent.click(screen.getByRole('button', { name: mockT('parsedTranslateDocument') }))
  fireEvent.click(
    await screen.findByRole('button', { name: new RegExp(mockT('parsedTranslationModel')) }),
  )
  await screen.findByRole('tablist', { name: mockT('parsedTranslationView') })
  expect(screen.getByRole('tab', { name: mockT('parsedViewSplit') })).toBeTruthy()
  expect(screen.getByRole('tab', { name: mockT('parsedViewStacked') })).toBeTruthy()
  expect(translate.mock.calls.length).toBeGreaterThan(1)
  expect(translate).toHaveBeenCalledWith(
    expect.objectContaining({
      sessionId: SESSION,
      target: 'en',
      format: 'markdown',
      context: expect.stringContaining('Document title: Paper'),
    }),
    expect.any(AbortSignal),
  )
  expect(screen.getByText('Translated paragraph 0.')).toBeTruthy()

  fireEvent.click(screen.getByRole('tab', { name: mockT('parsedViewStacked') }))
  const sourcePane = screen
    .getAllByText('Selected heading')
    .map((node) => node.closest('[data-stacked-pane="source"]'))
    .find((node) => node !== null)
  const translationPane = screen
    .getAllByText('Translated heading')
    .map((node) => node.closest('[data-stacked-pane="translation"]'))
    .find((node) => node !== null)
  expect(sourcePane).toBeTruthy()
  expect(translationPane).toBeTruthy()

  const sourceScroll = document.querySelector('[data-stacked-scroll="source"]') as HTMLDivElement
  const translationScroll = document.querySelector(
    '[data-stacked-scroll="translation"]',
  ) as HTMLDivElement
  Object.defineProperty(sourceScroll, 'scrollHeight', { configurable: true, value: 1_000 })
  Object.defineProperty(sourceScroll, 'clientHeight', { configurable: true, value: 200 })
  Object.defineProperty(translationScroll, 'scrollHeight', { configurable: true, value: 800 })
  Object.defineProperty(translationScroll, 'clientHeight', { configurable: true, value: 200 })
  sourceScroll.scrollTop = 400
  fireEvent.scroll(sourceScroll)
  expect(translationScroll.scrollTop).toBe(300)

  fireEvent.click(screen.getByRole('tab', { name: mockT('parsedViewTranslation') }))
  const translationPanel = screen.getByRole('tabpanel')
  expect(within(translationPanel).getByText('Translated paragraph 0.')).toBeTruthy()
  expect(within(translationPanel).queryByText('Selected paragraph 0.')).toBeNull()

  fireEvent.click(screen.getByRole('tab', { name: mockT('parsedViewOriginal') }))
  const originalPanel = screen.getByRole('tabpanel')
  expect(within(originalPanel).getByText('Selected paragraph 0.')).toBeTruthy()
  expect(within(originalPanel).queryByText('Translated paragraph 0.')).toBeNull()
})

it('keeps the original and translation DOM in the selected panel', async () => {
  const translate = await mount()
  fireEvent.click(screen.getByRole('button', { name: mockT('parsedTranslateDocument') }))
  fireEvent.click(
    await screen.findByRole('button', { name: new RegExp(mockT('parsedTranslationModel')) }),
  )
  await screen.findByRole('tablist', { name: mockT('parsedTranslationView') })
  const panels = screen.getAllByRole('tabpanel', { hidden: true })
  expect(panels.filter((panel) => panel.children.length > 0)).toEqual([
    screen.getByRole('tabpanel', { name: mockT('parsedViewSplit') }),
  ])
  fireEvent.click(screen.getByRole('tab', { name: mockT('parsedViewTranslation') }))
  expect(panels.filter((panel) => panel.children.length > 0)).toEqual([
    screen.getByRole('tabpanel', { name: mockT('parsedViewTranslation') }),
  ])
  expect(translate).toHaveBeenCalled()
})

it('runs model chunks at the configured concurrency', async () => {
  let active = 0
  let peak = 0
  const translate = await mount(
    { ...config, translationConcurrency: 3 },
    async ({ text: source }) => {
      active += 1
      peak = Math.max(peak, active)
      await new Promise((resolve) => setTimeout(resolve, 20))
      active -= 1
      return source.replaceAll('Selected', 'Translated')
    },
  )
  fireEvent.click(screen.getByRole('button', { name: mockT('parsedTranslateDocument') }))
  fireEvent.click(
    await screen.findByRole('button', { name: new RegExp(mockT('parsedTranslationModel')) }),
  )
  await screen.findByRole('tablist', { name: mockT('parsedTranslationView') })
  expect(translate.mock.calls.length).toBeGreaterThanOrEqual(4)
  await waitFor(() => expect(peak).toBe(3))
})

it('asks for a translation mode and follows the browser translation choice', async () => {
  vi.stubGlobal('LanguageDetector', {
    create: vi.fn(async () => ({
      detect: vi.fn(async () => [{ detectedLanguage: 'en', confidence: 1 }]),
      destroy: vi.fn(),
    })),
  })
  const translator = {
    translate: vi.fn(async (text: string) => text.replaceAll('Selected', 'Browser')),
    destroy: vi.fn(),
  }
  const create = vi.fn(async () => translator)
  vi.stubGlobal('Translator', { create })
  const translate = await mount({
    ...config,
    defaultTranslationTarget: 'zh',
    translationEngine: 'browser',
  })

  fireEvent.click(screen.getByRole('button', { name: mockT('parsedTranslateDocument') }))
  expect(await screen.findByRole('dialog')).toBeTruthy()
  expect(
    screen.getByRole('button', { name: new RegExp(mockT('parsedTranslationBrowser')) }),
  ).toBeTruthy()
  expect(
    screen.getByRole('button', { name: new RegExp(mockT('parsedTranslationModel')) }),
  ).toBeTruthy()
  fireEvent.click(
    screen.getByRole('button', { name: new RegExp(mockT('parsedTranslationBrowser')) }),
  )
  await screen.findByRole('tablist', { name: mockT('parsedTranslationView') })
  expect(translate).not.toHaveBeenCalled()
  expect(create).toHaveBeenCalledOnce()
  expect(screen.getByText('Browser paragraph 0.')).toBeTruthy()

  fireEvent.click(screen.getByRole('button', { name: mockT('parsedTranslateDocumentAgain') }))
  fireEvent.click(
    await screen.findByRole('button', { name: new RegExp(mockT('parsedTranslationModel')) }),
  )
  await waitFor(() => expect(translate).toHaveBeenCalled())
})

it('restores the last local translation and offers retranslation', async () => {
  await saveParsedTranslation({
    artifactId: METADATA.artifactId,
    fingerprint: METADATA.fingerprint,
    target: 'en',
    engine: 'model',
    text: '# Saved heading\n\nSaved paragraph 0.',
  })
  const translate = await mount()
  expect(translate).not.toHaveBeenCalled()
  expect(await screen.findByText('Saved paragraph 0.')).toBeTruthy()
  expect(screen.getByRole('button', { name: mockT('parsedTranslateDocumentAgain') })).toBeTruthy()
})

it('opens the exact cited revision even when a newer translation has the same language', async () => {
  const artifact = { artifactId: METADATA.artifactId, fingerprint: METADATA.fingerprint }
  const revision = '647c80f9-9edd-4edc-a428-087a931a0612'
  await saveParsedTranslation({
    ...artifact,
    target: 'en',
    engine: 'model',
    revision,
    text: 'Cited words.',
  })
  await saveParsedTranslation({
    ...artifact,
    target: 'en',
    engine: 'model',
    text: 'Replacement words.',
  })
  const runtime = await parsedRuntime(documentRead('Source text.'))
  owned.push(runtime)
  runtime.mount({
    passage: {
      attachmentRef: METADATA.sourceRef,
      fingerprint: METADATA.fingerprint,
      textRange: { start: 0, end: 11 },
      textPrefix: 'Cited words',
      textLane: { kind: 'translation', target: 'en', engine: 'model', revision },
    },
  })
  expect(await screen.findByText('Cited words.')).toBeTruthy()
  await waitFor(() =>
    expect(runtime.notify).toHaveBeenCalledWith(mockT('parsedPassageFound'), 'success'),
  )
  expect(screen.queryByText('Replacement words.')).toBeNull()
})

it('uses the target language chosen in the mode dialog', async () => {
  const translate = await mount()
  fireEvent.click(screen.getByRole('button', { name: mockT('parsedTranslateDocument') }))
  fireEvent.change(
    await screen.findByRole('combobox', { name: mockT('parsedTranslationTargetLabel') }),
    { target: { value: 'zh' } },
  )
  fireEvent.click(screen.getByRole('button', { name: new RegExp(mockT('parsedTranslationModel')) }))
  await screen.findByRole('tablist', { name: mockT('parsedTranslationView') })
  expect(translate).toHaveBeenCalledWith(
    expect.objectContaining({ target: 'zh' }),
    expect.any(AbortSignal),
  )
})

it('reports progress and cancels the request', async () => {
  const actions = composer()
  const runtime = await parsedRuntime(documentRead(text, { title: 'Paper' }))
  owned.push(runtime)
  const translate = vi.fn(
    ({ text }: { text: string }, signal: AbortSignal) =>
      new Promise<string>((resolve, reject) => {
        signal.addEventListener('abort', () => reject(signal.reason), { once: true })
        setTimeout(() => resolve(text.replaceAll('Selected', 'Translated')), 50)
      }),
  )
  const readerSnapshot = { status: 'ready' as const, value: config }
  const readerConfig = {
    subscribe: () => () => {},
    getSnapshot: () => readerSnapshot,
  }
  const session = {
    removed: false,
    subagent: null,
    running: false,
    openState: 'open',
    blank: false,
  }
  const defaults = runtime.props({ actions })
  const props = {
    ...defaults,
    readerConfig,
    translate,
    useRemoteAccess: () => true,
    useSession: (selector: (snapshot: typeof session) => unknown) => selector(session),
  } as typeof defaults
  render(<ParsedDocumentTab {...props} />)
  await screen.findByText('Selected paragraph 0.')
  fireEvent.click(screen.getByRole('button', { name: mockT('parsedTranslateDocument') }))
  fireEvent.click(
    await screen.findByRole('button', { name: new RegExp(mockT('parsedTranslationModel')) }),
  )
  const status = screen.getByRole('status')
  await waitFor(() => expect(status.textContent).toMatch(/\d+\/\d+/))
  // The running action shows the count, stays legible, and ignores activation.
  const running = screen.getByRole<HTMLButtonElement>('button', { busy: true })
  expect(running.textContent).toBe(status.textContent?.match(/\d+\/\d+/)?.[0])
  expect([running.getAttribute('aria-disabled'), running.disabled]).toEqual(['true', false])
  fireEvent.click(running)
  expect(screen.queryByRole('dialog')).toBeNull()
  fireEvent.click(screen.getByRole('button', { name: mockT('parsedTranslationCancel') }))
  await waitFor(() => expect(screen.queryByRole('status')).toBeNull())
  expect(screen.getByRole('button', { name: mockT('parsedTranslateDocument') })).toBeTruthy()
  expect(screen.queryByRole('button', { name: mockT('parsedTranslationCancel') })).toBeNull()
  expect(translate.mock.calls.length).toBeGreaterThan(0)
})

it('restores the original scroll position after unmounting its Markdown', async () => {
  await mount()
  fireEvent.click(screen.getByRole('button', { name: mockT('parsedTranslateDocument') }))
  fireEvent.click(
    await screen.findByRole('button', { name: new RegExp(mockT('parsedTranslationModel')) }),
  )
  await screen.findByRole('tablist', { name: mockT('parsedTranslationView') })
  const originalPanel = () =>
    document.querySelector('[id$="-original-panel"]') as HTMLElement | null
  fireEvent.click(screen.getByRole('tab', { name: mockT('parsedViewOriginal') }))
  const paragraph = within(originalPanel()!).getByText('Selected paragraph 0.')
  const scroller = originalPanel()!.parentElement!
  scroller.scrollTop = 137

  fireEvent.click(screen.getByRole('tab', { name: mockT('parsedViewStacked') }))
  expect(paragraph.isConnected).toBe(false)
  fireEvent.click(screen.getByRole('tab', { name: mockT('parsedViewOriginal') }))

  expect(within(originalPanel()!).getByText('Selected paragraph 0.')).toBeDefined()
  expect(scroller.scrollTop).toBe(137)
})

it('raises a failed translation as a shell notice instead of a panel banner', async () => {
  const actions = composer()
  const runtime = await parsedRuntime(
    documentRead('# Heading\n\nOne paragraph.', { title: 'Paper' }),
  )
  owned.push(runtime)
  const translate = vi.fn(async () => {
    throw new Error('model unavailable')
  })
  const readerSnapshot = { status: 'ready' as const, value: config }
  const readerConfig = {
    subscribe: () => () => {},
    getSnapshot: () => readerSnapshot,
  }
  const session = {
    removed: false,
    subagent: null,
    running: false,
    openState: 'open',
    blank: false,
  }
  const defaults = runtime.props({ actions })
  render(
    <ParsedDocumentTab
      {...({
        ...defaults,
        readerConfig,
        translate,
        useRemoteAccess: () => true,
        useSession: (selector: (snapshot: typeof session) => unknown) => selector(session),
      } as typeof defaults)}
    />,
  )
  await screen.findByText('One paragraph.')
  fireEvent.click(screen.getByRole('button', { name: mockT('parsedTranslateDocument') }))
  fireEvent.click(
    await screen.findByRole('button', { name: new RegExp(mockT('parsedTranslationModel')) }),
  )

  await waitFor(() => expect(runtime.notify).toHaveBeenCalledWith(mockT('parsedTranslationFailed')))
  expect(screen.queryByText(mockT('parsedTranslationFailed'))).toBeNull()
})
