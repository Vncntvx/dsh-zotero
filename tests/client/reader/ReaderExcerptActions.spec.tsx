// @vitest-environment jsdom
import { createRef } from 'react'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { ZOTERO_READER_TRANSLATION_SOURCE_CHARS } from '../../../src/constants.ts'
import { ReaderExcerptActions } from '../../../src/client/reader/ReaderExcerptActions.tsx'
import { excerptRegion } from '../../../src/client/reader/excerpt-region.ts'
import { readerEn } from '../../../src/client/reader/locales.ts'
import { deferred } from '../../helpers/sync.ts'
import { makeTranslate } from '../helpers/mock-translate.ts'

const { writeClipboard } = vi.hoisted(() => ({
  writeClipboard: vi.fn<(text: string) => Promise<boolean>>(),
}))

vi.mock('@deepseek-ai/dsh-client-ui-primitives/client', async (importOriginal) => {
  const actual =
    await importOriginal<typeof import('@deepseek-ai/dsh-client-ui-primitives/client')>()
  return { ...actual, writeClipboard }
})

import { menuService } from './support/reader-tab.ts'

const t = makeTranslate(readerEn)

beforeEach(() => {
  writeClipboard.mockReset().mockResolvedValue(true)
})

afterEach(cleanup)

function open(text: string, onQuote = vi.fn(() => true)) {
  const body = createRef<HTMLDivElement>()
  const owner = new AbortController()
  const notify = vi.fn()
  const menu = menuService()
  const view = render(
    <>
      <div ref={body} tabIndex={0}>
        {text}
      </div>
      <ReaderExcerptActions
        t={t}
        body={body}
        title="Research note"
        tabSignal={owner.signal}
        onQuote={onQuote}
        notify={notify}
        contextMenus={menu.contextMenus}
      />
    </>,
  )
  return { body, onQuote, owner, view, menu, notify }
}

function select(node: Node, start = 0, end = node.textContent!.length) {
  const selection = document.getSelection()!
  selection.removeAllRanges()
  const range = document.createRange()
  range.setStart(node.firstChild!, start)
  range.setEnd(node.firstChild!, end)
  selection.addRange(range)
  fireEvent(document, new Event('selectionchange'))
}

it('copies and cites the selected UTF-16 range', async () => {
  const { onQuote, menu, notify } = open('A 𝒳 result')
  const source = screen.getByText('A 𝒳 result')
  select(source, 2, 4)

  await act(async () => {
    fireEvent.contextMenu(source, { clientX: 1, clientY: 1 })
    menu
      .actions()
      .find(({ id }) => id === 'copy')!
      .run?.()
    await new Promise((resolve) => setTimeout(resolve, 0))
  })
  await vi.waitFor(() => expect(notify).toHaveBeenLastCalledWith(readerEn.copied, 'success'))
  expect(writeClipboard).toHaveBeenCalledExactlyOnceWith('𝒳')

  fireEvent.contextMenu(source, { clientX: 1, clientY: 1 })
  menu
    .actions()
    .find(({ id }) => id === 'quote')!
    .run?.()
  expect(onQuote).toHaveBeenCalledExactlyOnceWith(
    { text: '𝒳', start: 2, truncated: false },
    undefined,
    undefined,
  )
  await vi.waitFor(() =>
    expect(notify).toHaveBeenLastCalledWith(readerEn.quoteBatchAdded, 'success'),
  )
})

it('ignores collapsed and out-of-document selections', () => {
  const { view, menu } = open('Document text')
  const source = screen.getByText('Document text')
  select(source, 0, 8)
  expect(menu.open).not.toHaveBeenCalled()

  const outside = document.createElement('span')
  outside.textContent = 'Outside'
  view.container.append(outside)
  select(outside)
  fireEvent.contextMenu(source)
  expect(menu.open).not.toHaveBeenCalled()

  const selection = document.getSelection()!
  const collapsed = document.createRange()
  collapsed.setStart(source.firstChild!, 0)
  collapsed.collapse(true)
  selection.removeAllRanges()
  selection.addRange(collapsed)
  fireEvent.contextMenu(source)
  fireEvent(document, new Event('selectionchange'))
  expect(menu.open).not.toHaveBeenCalled()
})

it('signals shortened excerpts and reports when Composer refuses a citation', async () => {
  const onQuote = vi.fn(() => false)
  const { menu, notify } = open('x'.repeat(ZOTERO_READER_TRANSLATION_SOURCE_CHARS + 10), onQuote)
  const source = screen.getByText('x'.repeat(ZOTERO_READER_TRANSLATION_SOURCE_CHARS + 10))
  select(source, 0, ZOTERO_READER_TRANSLATION_SOURCE_CHARS + 10)
  fireEvent.contextMenu(source)
  expect(menu.actions()).toContainEqual(
    expect.objectContaining({ label: readerEn.quoteBatchTruncated, disabled: true }),
  )
  menu
    .actions()
    .find(({ id }) => id === 'quote')!
    .run?.()
  expect(onQuote).toHaveBeenCalledExactlyOnceWith(
    {
      text: 'x'.repeat(ZOTERO_READER_TRANSLATION_SOURCE_CHARS),
      start: 0,
      truncated: true,
    },
    undefined,
    undefined,
  )
  await vi.waitFor(() =>
    expect(notify).toHaveBeenLastCalledWith(readerEn.quoteInsertFailed, undefined),
  )
})

it('captures the selected rendered layout and quotes it as a screenshot source', async () => {
  const png = new Blob(['rendered selection'], { type: 'image/png' })
  const drawImage = vi.fn()
  const fillRect = vi.fn()
  const context = {
    fillRect,
    drawImage,
    fillText: vi.fn(),
    measureText: (text: string) => ({ width: text.length * 8 }),
  }
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(
    context as unknown as CanvasRenderingContext2D,
  )
  vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation((callback) => callback(png))
  vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:selected-layout')
  vi.spyOn(Range.prototype, 'getBoundingClientRect').mockReturnValue(new DOMRect(24, 34, 96, 22))
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue(
    new DOMRect(0, 0, 400, 200),
  )
  vi.stubGlobal(
    'Image',
    class {
      src = ''
      decode() {
        return Promise.resolve()
      }
    },
  )
  const onQuote = vi.fn(() => true)
  const { body, menu, notify } = open('Selected layout', onQuote)
  const source = screen.getByText('Selected layout')
  select(source)
  expect(excerptRegion(body.current!, document.getSelection()!.getRangeAt(0))).toBeDefined()

  fireEvent.contextMenu(source, { clientX: 1, clientY: 1 })
  menu
    .actions()
    .find(({ id }) => id === 'capture')!
    .run?.()
  const preview = await screen.findByRole('img', { name: readerEn.documentCapturePreview })
  expect(preview.getAttribute('src')).toBe('blob:selected-layout')
  expect(drawImage).toHaveBeenCalledOnce()

  fireEvent.click(screen.getByRole('button', { name: readerEn.captureQuote }))
  expect(onQuote).toHaveBeenCalledExactlyOnceWith(
    { text: 'Selected layout', start: 0, truncated: false },
    undefined,
    true,
  )
  await vi.waitFor(() =>
    expect(notify).toHaveBeenLastCalledWith(readerEn.quoteBatchAdded, 'success'),
  )
})

it('discards clipboard feedback after the Reader tab is aborted', async () => {
  const pending = deferred<boolean>()
  writeClipboard.mockReturnValueOnce(pending.promise)
  const { owner, menu } = open('Selection')
  const source = screen.getByText('Selection')
  select(source, 0, 9)
  fireEvent.contextMenu(source, { clientX: 1, clientY: 1 })
  menu
    .actions()
    .find(({ id }) => id === 'copy')!
    .run?.()
  owner.abort()
  await act(async () => pending.resolve(true))
  expect(screen.queryByText(readerEn.copied)).toBeNull()
})

it('reports a refused clipboard write and ignores blank or aborted selections', async () => {
  writeClipboard.mockResolvedValueOnce(false)
  const { owner, menu, notify } = open('Selection')
  const source = screen.getByText('Selection')
  select(source, 0, 9)
  fireEvent.contextMenu(source, { clientX: 1, clientY: 1 })
  menu
    .actions()
    .find(({ id }) => id === 'copy')!
    .run?.()
  await vi.waitFor(() => expect(notify).toHaveBeenLastCalledWith(readerEn.copyFailed))

  menu.open.mockClear()
  const blank = screen.getByText('Selection').parentElement!
  const range = document.createRange()
  range.selectNodeContents(blank)
  document.getSelection()!.removeAllRanges()
  document.getSelection()!.addRange(range)
  fireEvent.contextMenu(source)
  fireEvent(document, new Event('selectionchange'))
  expect(menu.open).not.toHaveBeenCalled()

  owner.abort()
  select(source, 0, 9)
  fireEvent.contextMenu(source)
  expect(menu.open).not.toHaveBeenCalled()
})

it('opens the selection menu on Shift+F10, keeping the captured range for its actions', () => {
  const { menu, onQuote } = open('Keep this selection')
  const source = screen.getByText('Keep this selection')
  source.focus()
  select(source, 0, 4)
  expect(menu.open).not.toHaveBeenCalled()
  fireEvent.keyDown(source, { key: 'F10', shiftKey: true })
  select(source, 5, 9)
  menu
    .actions()
    .find(({ id }) => id === 'quote')!
    .run?.()
  expect(onQuote).toHaveBeenCalledWith(
    { text: 'Keep', start: 0, truncated: false },
    undefined,
    undefined,
  )
})

it('reports a rejected clipboard write', async () => {
  writeClipboard.mockRejectedValueOnce(new Error('denied'))
  const { menu, notify } = open('Rejected selection')
  const source = screen.getByText('Rejected selection')
  select(source, 0, 18)
  fireEvent.contextMenu(source, { clientX: 1, clientY: 1 })
  menu
    .actions()
    .find(({ id }) => id === 'copy')!
    .run?.()
  await vi.waitFor(() => expect(notify).toHaveBeenLastCalledWith(readerEn.copyFailed))
})
