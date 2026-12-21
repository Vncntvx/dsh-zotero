// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { ParsedDocumentTab } from '../../../src/client/components/library/ParsedDocumentTab.tsx'
import type { ResolvedReaderConfig } from '../../../src/contract.ts'
import { mockT } from '../helpers/mock-translate.ts'
import { composer, documentRead, parsedRuntime } from './support/parsed-document.tsx'

const owned: Awaited<ReturnType<typeof parsedRuntime>>[] = []

afterEach(async () => {
  cleanup()
  for (const runtime of owned.splice(0)) await runtime.dispose()
  vi.restoreAllMocks()
})

const config = {
  defaultTranslationTarget: 'en',
  translationEngine: 'model',
  translationProvider: 'test',
  translationModel: 'test',
  translationConcurrency: 4,
} as ResolvedReaderConfig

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
