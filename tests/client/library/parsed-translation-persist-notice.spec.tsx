// @vitest-environment jsdom
/** A completed translation whose save failed says so in the panel. */
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { ParsedDocumentTab } from '../../../src/client/components/library/ParsedDocumentTab.tsx'
import { clearParsedTranslationJobs } from '../../../src/client/components/library/parsed-translation-jobs.ts'
import type { ResolvedReaderConfig } from '../../../src/reader/config.ts'
import { mockT } from '../helpers/mock-translate.ts'
import { composer, documentRead, parsedRuntime } from './support/parsed-document.tsx'

const owned: Awaited<ReturnType<typeof parsedRuntime>>[] = []
afterEach(async () => {
  cleanup()
  for (const runtime of owned.splice(0)) await runtime.dispose()
  window.localStorage.clear()
  clearParsedTranslationJobs()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

const config = {
  defaultTranslationTarget: 'en',
  translationEngine: 'model',
  translationProvider: 'test',
  translationModel: 'test',
  translationConcurrency: 1,
} as ResolvedReaderConfig

const text = '# Heading\n\nOne paragraph.'

async function mount() {
  const actions = composer()
  const runtime = await parsedRuntime(documentRead(text, { title: 'Paper' }))
  owned.push(runtime)
  const translate = vi.fn(async ({ text: source }: { text: string }) =>
    source.replaceAll('One', 'Translated'),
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
}

/**
 * jsdom has no IndexedDB, so the default store reports `unavailable` after a
 * successful translation. The panel must surface that instead of pretending
 * the result will survive a reload.
 */
it('reports a translation that could not be saved locally', async () => {
  await mount()
  fireEvent.click(screen.getByRole('button', { name: mockT('parsedTranslateDocument') }))
  fireEvent.click(
    await screen.findByRole('button', { name: new RegExp(mockT('parsedTranslationModel')) }),
  )
  await screen.findByRole('tablist', { name: mockT('parsedTranslationView') })
  expect(await screen.findByText(mockT('parsedTranslationStorageUnavailable'))).toBeTruthy()
  expect(screen.getByText('Translated paragraph.')).toBeTruthy()
})
