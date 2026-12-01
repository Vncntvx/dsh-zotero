// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { ReaderTab, type ReaderTabFace } from '../../../src/client/reader/ReaderTab.tsx'
import { readerAddress } from '../../../src/client/reader/address.ts'
import { readerZh } from '../../../src/client/reader/locales.ts'
import type { PdfSelection } from '../../../src/client/reader/pdf-runtime.ts'
import { itemRef, NOTE_KEY } from '../../helpers/server/keys.ts'
import { createFakeContextMenus, type FakeContextMenuSink } from '../helpers/fake-context-menus.ts'
import { inputActionsStub } from '../helpers/zotero-client.ts'
import { pdfRuntime, propsOf, SESSION } from './support/reader-tab.ts'

afterEach(cleanup)

const selection = {
  text: 'The observed effect was reproducible.',
  nearBottom: false,
  canAnnotate: true,
  pages: [
    {
      pageIndex: 0,
      pageLabel: 'iv',
      rects: [{ x: 12, y: 34, width: 56, height: 8 }],
      text: 'The observed effect was reproducible.',
      top: 34,
      textOffset: 10,
    },
  ],
} satisfies PdfSelection

function menuService() {
  const sink: FakeContextMenuSink = {
    contextMenuRegistrations: [],
    notifications: [],
    contextMenuDisposes: 0,
  }
  const open = vi.fn<NonNullable<ReaderTabFace['contextMenus']>['open']>()
  const contextMenus = {
    ...createFakeContextMenus(sink),
    open,
  } as unknown as ReaderTabFace['contextMenus']
  return { sink, open, contextMenus }
}

it('opens the shared selection menu from a right-click inside the PDF shadow root', async () => {
  const { sink, open, contextMenus } = menuService()
  const runtime = pdfRuntime(selection)
  const inputActions = inputActionsStub()
  const props = propsOf({
    load: async () => runtime,
    contextMenus,
    openParsedPassage: vi.fn(async () => true),
  })
  await act(async () => {
    render(<ReaderTab {...props} inputActions={inputActions} />)
  })
  expect(screen.queryByRole('button', { name: readerZh.copy })).toBeNull()

  const shadow = runtime.page()!.attachShadow({ mode: 'open' })
  const text = document.createElement('span')
  text.textContent = selection.text
  shadow.append(text)
  const event = new MouseEvent('contextmenu', {
    bubbles: true,
    composed: true,
    cancelable: true,
    button: 2,
    clientX: 40,
    clientY: 60,
  })
  expect(fireEvent(text, event)).toBe(false)
  expect(open).toHaveBeenCalledExactlyOnceWith(
    { kind: 'zoteroSelection', value: { owner: expect.any(String), text: selection.text } },
    { x: 40, y: 60 },
  )

  const registration = sink.contextMenuRegistrations.find(
    (entry) => entry.target === 'zoteroSelection',
  )!
  const [target] = open.mock.calls[0]!
  const actions = registration.resolve(target.value, new AbortController().signal)
  expect(actions.map((action: { label: string }) => action.label)).toEqual([
    readerZh.copy,
    readerZh.quote,
    readerZh.ask,
    readerZh.locateInParsed,
    readerZh.translate,
  ])

  await act(async () => {
    actions.find((action: { id: string }) => action.id === 'quote').run()
  })
  expect(inputActions.insertQuote).toHaveBeenCalledOnce()
  expect(inputActions.persistDraft).toHaveBeenCalledOnce()
})

it('keeps the native menu when the page has no selection', async () => {
  const { open, contextMenus } = menuService()
  const runtime = pdfRuntime()
  const props = propsOf({ load: async () => runtime, contextMenus })
  await act(async () => {
    render(<ReaderTab {...props} />)
  })

  expect(fireEvent.contextMenu(runtime.page()!, { clientX: 40, clientY: 60 })).toBe(true)
  expect(open).not.toHaveBeenCalled()
})

it('opens the shared selection menu for the current note range', async () => {
  const { sink, open, contextMenus } = menuService()
  const ref = `${itemRef(NOTE_KEY)}?server=reader-instance`
  const title = 'Zotero note'
  const props = propsOf(
    {
      contextMenus,
      readNote: vi.fn().mockResolvedValue({
        ref,
        title,
        html: '<p>Research <em>notes</em></p>',
        text: 'Research notes',
        truncated: false,
      }),
    },
    readerAddress(SESSION, ref, 'note'),
  )
  await act(async () => {
    render(<ReaderTab {...props} />)
  })
  const text = screen.getByRole('article', { name: title }).querySelector('em')!
  const range = document.createRange()
  range.selectNodeContents(text.firstChild!)
  const selection = document.getSelection()!
  selection.removeAllRanges()
  selection.addRange(range)
  fireEvent(document, new Event('selectionchange'))

  expect(fireEvent.contextMenu(text, { clientX: 40, clientY: 60 })).toBe(false)
  expect(open).toHaveBeenCalledExactlyOnceWith(
    { kind: 'zoteroSelection', value: { owner: expect.any(String), text: 'notes' } },
    { x: 40, y: 60 },
  )
  const [target] = open.mock.calls[0]!
  const registration = sink.contextMenuRegistrations.find(
    (entry) => entry.target === 'zoteroSelection',
  )!
  expect(registration.resolve(target.value, new AbortController().signal)).toEqual([
    expect.objectContaining({ id: 'copy', label: readerZh.copy }),
    expect.objectContaining({ id: 'capture', label: readerZh.documentCapture }),
    expect.objectContaining({ id: 'translate', label: readerZh.translation }),
  ])

  selection.removeAllRanges()
  fireEvent(document, new Event('selectionchange'))
  open.mockClear()
  expect(fireEvent.contextMenu(text, { clientX: 40, clientY: 60 })).toBe(true)
  expect(open).not.toHaveBeenCalled()
})
