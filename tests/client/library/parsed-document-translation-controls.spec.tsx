// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, expect, it } from 'vitest'
import { ParsedDocumentTab } from '../../../src/client/components/library/ParsedDocumentTab.tsx'
import type { ResolvedReaderConfig } from '../../../src/contract.ts'
import { mockT } from '../helpers/mock-translate.ts'
import { composer, documentRead, parsedRuntime } from './support/parsed-document.tsx'

const owned: Awaited<ReturnType<typeof parsedRuntime>>[] = []
afterEach(async () => {
  cleanup()
  for (const runtime of owned.splice(0)) await runtime.dispose()
})

it('renders translation choices through the content control with an accessible description', async () => {
  const runtime = await parsedRuntime(documentRead('# Paper\n\nSource text.'))
  owned.push(runtime)
  const session = {
    removed: false,
    subagent: null,
    running: false,
    openState: 'open',
    blank: false,
  }
  const readerSnapshot = {
    status: 'ready' as const,
    value: {
      defaultTranslationTarget: 'en',
      translationEngine: 'model',
      translationProvider: 'test',
      translationModel: 'test',
    } as ResolvedReaderConfig,
  }
  const readerConfig = {
    subscribe: () => () => {},
    getSnapshot: () => readerSnapshot,
  }
  const defaults = runtime.props({ actions: composer() })
  const props = {
    ...defaults,
    readerConfig,
    translate: async ({ text }: { text: string }) => text,
    useRemoteAccess: () => true,
    useSession: (select: (snapshot: typeof session) => unknown) => select(session),
  } as typeof defaults
  render(<ParsedDocumentTab {...props} />)
  await screen.findByText('Source text.')

  fireEvent.click(screen.getByRole('button', { name: mockT('parsedTranslateDocument') }))
  const option = await screen.findByRole('button', {
    name: new RegExp(mockT('parsedTranslationModel')),
  })
  const descriptionId = option.getAttribute('aria-describedby')
  expect(option.className).toContain('translationOption')
  expect(document.getElementById(descriptionId!)?.textContent).toContain(
    mockT('parsedTranslationModelDescription'),
  )
  fireEvent.click(screen.getByRole('button', { name: mockT('cancel') }))
  expect(
    screen.queryByRole('button', { name: new RegExp(mockT('parsedTranslationModel')) }),
  ).toBeNull()
  expect(screen.getByText('Source text.')).toBeTruthy()
})
