// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { createSnapshotStore } from '@deepseek-ai/dsh-client-store'
import { ReaderTab, type ReaderTabFace } from '../../../src/client/reader/ReaderTab.tsx'
import { readerZh } from '../../../src/client/reader/locales.ts'
import type { PdfSelection } from '../../../src/client/reader/pdf-runtime.ts'
import { deferred } from '../../helpers/sync.ts'
import { citationsFromDraft } from '../helpers/reader-citations.ts'
import {
  menuService,
  openSelectionMenu,
  runSelectionAction,
  selectionActions,
} from './support/reader-menu.ts'
import {
  openReaderIssues,
  pdfRuntime,
  propsOf,
  REF,
  selection,
  SESSION,
  t,
  writableAnnotations,
} from './support/reader-tab.ts'

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

async function openSelection(excerpt: PdfSelection = selection, face: Partial<ReaderTabFace> = {}) {
  const runtime = pdfRuntime(excerpt)
  const menu = menuService()
  const notify = vi.fn<(text: string, tone?: 'success') => void>()
  const inputActions = {
    insertQuote: vi.fn<(draft: string, quote: { body: string }) => boolean>(() => true),
    persistDraft: vi.fn(),
    submit: vi.fn(),
  }
  const props = propsOf({
    notify,
    load: async () => runtime,
    contextMenus: menu.contextMenus,
    ...face,
  })
  await act(async () => {
    render(<ReaderTab {...({ ...props, inputActions } as typeof props)} />)
  })
  return { menu, inputActions, runtime, notify }
}

it('leaves no selection controls on the page until the menu is opened', async () => {
  const { menu, runtime } = await openSelection()
  expect(within(runtime.page()!).queryByRole('button')).toBeNull()
  openSelectionMenu(runtime)
  expect(selectionActions(menu).map(({ id }) => id)).toEqual(['copy', 'quote', 'ask', 'translate'])
})

it('stages a selection question with physical page, folio, and precise location after Composer accepts it', async () => {
  const { menu, runtime, inputActions, notify } = await openSelection()
  inputActions.insertQuote.mockReturnValueOnce(false)
  await act(async () => {
    runSelectionAction(menu, runtime, 'ask')
  })
  expect(notify).toHaveBeenLastCalledWith(readerZh.quoteFailed)
  expect(inputActions.persistDraft).not.toHaveBeenCalled()
  await act(async () => {
    runSelectionAction(menu, runtime, 'ask')
  })
  const [draft, quote] = inputActions.insertQuote.mock.lastCall!
  expect(draft).toContain(readerZh.askPrompt)
  expect(quote.body).toBe(selection.text)
  expect(JSON.parse(draft.split('\n\n').at(-1)!)).toMatchObject({
    attachmentRef: REF,
    sourceType: 'selection',
    precision: 'region',
    pages: [{ pageIndex: 0, pageLabel: 'iv', rects: selection.pages[0]!.rects }],
  })
  expect(citationsFromDraft(draft)).toEqual([
    {
      attachmentRef: REF,
      fingerprint: 'fingerprint',
      title: 'Paper',
      position: { pageIndex: 0, rects: selection.pages[0]!.rects },
    },
  ])
  expect(inputActions.persistDraft).toHaveBeenCalledOnce()
  expect(inputActions.submit).not.toHaveBeenCalled()
  expect(notify).toHaveBeenLastCalledWith(readerZh.quoteBatchAdded, 'success')
})

it('adds the original and translated passages to a draft and preserves the truncation warning', async () => {
  const translated = '观察到的效应可重复。'
  const translate = vi.fn().mockResolvedValue(translated)
  const { menu, runtime, inputActions } = await openSelection(
    { ...selection, textTruncated: true },
    { translate },
  )
  openSelectionMenu(runtime)
  const actions = selectionActions(menu)
  expect(actions.map(({ id }) => id)).toEqual(['truncated', 'copy', 'quote', 'ask', 'translate'])
  expect(actions[0]!.disabled).toBe(true)
  expect(actions[0]!.label).toBe(readerZh.selectionTextTruncated)
  await act(async () => {
    runSelectionAction(menu, runtime, 'translate')
  })
  const panel = within(screen.getByRole('region', { name: readerZh.translation }))
  fireEvent.change(panel.getByRole('combobox', { name: readerZh.translationTarget }), {
    target: { value: 'zh' },
  })
  fireEvent.click(panel.getByRole('button', { name: readerZh.translationModel }))
  await panel.findByText(translated)
  expect(translate).toHaveBeenCalledExactlyOnceWith(
    { sessionId: SESSION, text: selection.text, target: 'zh' },
    expect.any(AbortSignal),
  )
  fireEvent.click(panel.getByRole('button', { name: readerZh.translationQuote }))
  const [draft, quote] = inputActions.insertQuote.mock.lastCall!
  expect(quote.body).toContain(selection.text)
  expect(quote.body).toContain(translated)
  expect(draft).toContain(readerZh.selectionTextTruncated)
  expect(JSON.parse(draft.split('\n\n').at(-1)!)).toMatchObject({
    textTruncated: true,
    translation: { target: 'zh', engine: 'model' },
    pages: [{ pageIndex: 0, rects: selection.pages[0]!.rects }],
  })
  expect(inputActions.persistDraft).toHaveBeenCalledOnce()
  expect(inputActions.submit).not.toHaveBeenCalled()
})

it('keeps a pinned model route available when the session is not open', async () => {
  const translated = 'Übersetzung'
  const translate = vi.fn().mockResolvedValue(translated)
  const runtime = pdfRuntime(selection)
  const menu = menuService()
  const snapshot = {
    target: 'auto' as const,
    engine: 'model' as const,
    route: { provider: 'pinned', model: 'pinned-model' },
  }
  const preferences = createSnapshotStore(snapshot)
  const props = propsOf({
    load: async () => runtime,
    translate,
    hooks: { translationPreferences: preferences },
    contextMenus: menu.contextMenus,
  })
  const closed = {
    removed: false,
    running: false,
    subagent: null,
    openState: 'cold' as const,
    blank: false,
  }
  await act(async () => {
    render(
      <ReaderTab
        {...({
          ...props,
          useSession: (select: (snapshot: typeof closed) => unknown) => select(closed),
        } as typeof props)}
      />,
    )
  })
  await act(async () => {
    runSelectionAction(menu, runtime, 'translate')
  })
  const panel = within(screen.getByRole('region', { name: readerZh.translation }))
  fireEvent.click(panel.getByRole('button', { name: readerZh.translationModelPinned }))
  await panel.findByText(translated)
  expect(translate).toHaveBeenCalledExactlyOnceWith(
    { sessionId: SESSION, text: selection.text, target: expect.any(String) },
    expect.any(AbortSignal),
  )
})

it('shows the missing or failed cache response while leaving the original PDF selection usable', async () => {
  const region = { pageIndex: 0, box: [100, 200, 300, 400] } as const
  const openParsedPassage = vi.fn().mockResolvedValueOnce(false).mockRejectedValueOnce(new Error())
  const { menu, runtime, inputActions, notify } = await openSelection(selection, {
    openParsedPassage,
  })
  runtime.controls.artifactSelection.mockResolvedValue(region)
  await act(async () => {
    runSelectionAction(menu, runtime, 'locate')
  })
  await waitFor(() => expect(notify).toHaveBeenLastCalledWith(readerZh.parsedMissing))
  expect(openParsedPassage).toHaveBeenCalledExactlyOnceWith(
    SESSION,
    expect.objectContaining({ attachmentRef: REF }),
    { quote: selection.text, region },
    expect.any(AbortSignal),
  )
  await act(async () => {
    runSelectionAction(menu, runtime, 'locate')
  })
  await waitFor(() => expect(notify).toHaveBeenLastCalledWith(readerZh.parsedOpenFailed))
  await act(async () => {
    runSelectionAction(menu, runtime, 'quote')
  })
  expect(inputActions.persistDraft).toHaveBeenCalledOnce()
})

it('keeps a parsed lookup for the same selection and cancels it at a different occurrence', async () => {
  const original = deferred<boolean>()
  const openParsedPassage = vi
    .fn<NonNullable<ReaderTabFace['openParsedPassage']>>()
    .mockReturnValueOnce(original.promise)
    .mockResolvedValueOnce(true)
  const { menu, runtime, notify } = await openSelection(selection, { openParsedPassage })
  await act(async () => {
    runSelectionAction(menu, runtime, 'locate')
  })
  // A lookup already runs for this selection, so the menu offers it disabled.
  openSelectionMenu(runtime)
  const locate = selectionActions(menu).find(({ id }) => id === 'locate')!
  expect(locate.disabled).toBe(true)
  const signal = openParsedPassage.mock.calls[0]![3]
  expect(openParsedPassage).toHaveBeenCalledOnce()
  expect(signal.aborted).toBe(false)

  const onSelection = runtime.mountPdf.mock.calls[0]?.[5]?.onSelection
  act(() => onSelection?.({ ...selection, nearBottom: false }))
  expect(signal.aborted).toBe(false)
  openSelectionMenu(runtime)
  expect(selectionActions(menu).find(({ id }) => id === 'locate')!.disabled).toBe(true)

  const next = { ...selection, pages: [{ ...selection.pages[0]!, textOffset: 100 }] }
  const nextRegion = { pageIndex: 0, box: [500, 600, 700, 800] } as const
  runtime.controls.artifactSelection.mockResolvedValue(nextRegion)
  act(() => onSelection?.(next))
  expect(signal.aborted).toBe(true)
  openSelectionMenu(runtime)
  expect(selectionActions(menu).find(({ id }) => id === 'locate')!.disabled).toBe(false)
  await act(async () => original.resolve(false))
  expect(notify).not.toHaveBeenCalled()
  await act(async () => {
    runSelectionAction(menu, runtime, 'locate')
  })
  expect(openParsedPassage).toHaveBeenLastCalledWith(
    SESSION,
    expect.objectContaining({ attachmentRef: REF }),
    { quote: next.text, region: nextRegion },
    expect.any(AbortSignal),
  )
})

it('keeps the selected passage available to quote after clipboard denial', async () => {
  const writeText = vi
    .fn<(text: string) => Promise<void>>()
    .mockRejectedValueOnce(new DOMException('Denied', 'NotAllowedError'))
    .mockResolvedValueOnce(undefined)
  vi.stubGlobal('navigator', Object.create(navigator, { clipboard: { value: { writeText } } }))
  const { menu, runtime, inputActions, notify } = await openSelection()
  await act(async () => {
    runSelectionAction(menu, runtime, 'copy')
  })
  await waitFor(() => expect(notify).toHaveBeenLastCalledWith(readerZh.copyFailed))
  await act(async () => {
    runSelectionAction(menu, runtime, 'quote')
  })
  expect(inputActions.insertQuote.mock.lastCall?.[1].body).toBe(selection.text)

  await act(async () => {
    runSelectionAction(menu, runtime, 'copy')
  })
  await waitFor(() => expect(notify).toHaveBeenLastCalledWith(readerZh.copied, 'success'))
  expect(writeText.mock.calls).toEqual([[selection.text], [selection.text]])
})

it('preserves native selection while opening and canceling a highlight draft', async () => {
  const annotations = vi.fn<ReaderTabFace['annotations']>().mockResolvedValue(writableAnnotations)
  const createAnnotations = vi.fn<ReaderTabFace['createAnnotations']>()
  const { menu, runtime } = await openSelection(selection, { annotations, createAnnotations })
  await act(async () => {})
  await act(async () => runSelectionAction(menu, runtime, 'highlight'))
  const form = within(screen.getByRole('form', { name: readerZh.addHighlight }))
  fireEvent.change(form.getByLabelText(readerZh.annotationComment), { target: { value: 'Draft' } })
  fireEvent.click(form.getByRole('button', { name: readerZh.cancel }))

  expect(screen.queryByRole('form', { name: readerZh.addHighlight })).toBeNull()
  openSelectionMenu(runtime)
  expect(selectionActions(menu).find(({ id }) => id === 'highlight')!.disabled).toBe(false)
  expect(createAnnotations).not.toHaveBeenCalled()
})

it('marks an open annotation draft form inert while region capture is open', async () => {
  const annotations = vi.fn<ReaderTabFace['annotations']>().mockResolvedValue(writableAnnotations)
  const createAnnotations = vi.fn<ReaderTabFace['createAnnotations']>()
  const { menu, runtime } = await openSelection(selection, { annotations, createAnnotations })
  await act(async () => {})
  await act(async () => runSelectionAction(menu, runtime, 'highlight'))
  const form = screen.getByRole('form', { name: readerZh.addHighlight })
  expect(form.hasAttribute('inert')).toBe(false)

  fireEvent.click(screen.getByRole('button', { name: readerZh.capture }))
  const dialog = screen.getByRole('dialog', { name: readerZh.capture })
  expect(form.hasAttribute('inert')).toBe(true)
  fireEvent.click(within(dialog).getByRole('button', { name: readerZh.closeCapture }))
  await waitFor(() => expect(screen.queryByRole('dialog', { name: readerZh.capture })).toBeNull())
  expect(form.hasAttribute('inert')).toBe(false)
  expect(screen.getByRole('form', { name: readerZh.addHighlight })).toBe(form)
})

it('reports a declined highlight without trying to verify or resubmit the write', async () => {
  const annotations = vi.fn<ReaderTabFace['annotations']>().mockResolvedValue(writableAnnotations)
  const createAnnotations = vi.fn<ReaderTabFace['createAnnotations']>().mockResolvedValue({
    kind: 'declined',
  })
  const opened = await openSelection(selection, { annotations, createAnnotations })
  await act(async () => {})
  await act(async () => {
    runSelectionAction(opened.menu, opened.runtime, 'highlight')
  })
  fireEvent.submit(screen.getByRole('form', { name: readerZh.addHighlight }))

  await waitFor(() => expect(opened.notify).toHaveBeenCalledWith(readerZh.annotationsDeclined))
  expect(createAnnotations).toHaveBeenCalledExactlyOnceWith(
    expect.objectContaining({
      type: 'highlight',
      pages: selection.pages,
      file: {
        path: '/papers/paper.pdf',
        absolutePath: '/library/papers/paper.pdf',
        version: 'v1',
        length: 128,
        fingerprint: 'fingerprint',
      },
    }),
    expect.any(AbortSignal),
  )
  expect(annotations).toHaveBeenCalledOnce()
  expect(screen.queryByRole('form', { name: readerZh.addHighlight })).toBeNull()
})
it('refuses to save a selection after the mounted PDF identity changes', async () => {
  const createAnnotations = vi.fn<ReaderTabFace['createAnnotations']>()
  const { menu, runtime, notify } = await openSelection(selection, {
    annotations: vi.fn<ReaderTabFace['annotations']>().mockResolvedValue(writableAnnotations),
    createAnnotations,
  })
  runtime.controls.sourceIdentity = {
    absolutePath: '/library/other.pdf',
    version: 'v2',
    length: 256,
  }

  await act(async () => {
    runSelectionAction(menu, runtime, 'highlight')
  })
  fireEvent.submit(screen.getByRole('form', { name: readerZh.addHighlight }))
  await act(async () => {})

  expect(createAnnotations).not.toHaveBeenCalled()
  expect(notify).toHaveBeenCalledWith(expect.stringContaining(readerZh.quoteAttachmentChanged))
  expect(screen.queryByRole('form', { name: readerZh.addHighlight })).toBeNull()
})
it('shows the exact ref for a highlight committed without a verified readback', async () => {
  const annotations = vi.fn<ReaderTabFace['annotations']>().mockResolvedValue(writableAnnotations)
  const ref = 'zotero://user/0/annotation/ANNO0001?server=fixture'
  const createAnnotations = vi.fn<ReaderTabFace['createAnnotations']>().mockResolvedValue({
    kind: 'settled',
    operation: 'createAnnotations',
    attachmentRef: `${REF}?server=fixture`,
    serverId: 'fixture',
    pages: [{ pageIndex: 0, status: 'committed-unverified', ref }],
  })
  const { menu, runtime } = await openSelection(selection, { annotations, createAnnotations })
  await act(async () => {})
  await act(async () => {
    runSelectionAction(menu, runtime, 'highlight')
  })
  fireEvent.submit(screen.getByRole('form', { name: readerZh.addHighlight }))

  const expectedRef = t('annotationUnverifiedRef', { ref })
  await screen.findByText(expectedRef, { exact: false })
  const issues = within(await openReaderIssues())
  expect(issues.getByText(expectedRef, { exact: false })).toBeTruthy()
  expect(annotations).toHaveBeenCalledTimes(2)
  expect(createAnnotations).toHaveBeenCalledOnce()
})
