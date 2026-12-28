// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { readerEn } from '../../../src/client/reader/locales.ts'
import { ReaderTextDocument } from '../../../src/client/reader/ReaderTextDocument.tsx'
import * as textDocument from '../../../src/client/reader/text-document.ts'
import { makeTranslate } from '../helpers/mock-translate.ts'
import { propsOf } from './support/reader-tab.ts'

const t = makeTranslate(readerEn)

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

const refString = 'zotero://user/0/item/ITEM/attachment/ATT'

function documentRead() {
  return vi.fn().mockResolvedValue({
    data: new TextEncoder().encode('Methods text'),
    eof: true,
    path: '/tests/methods.md',
    parentRef: 'zotero://user/0/item/ITEM',
    format: 'markdown',
  })
}

it('disposes a running text search when the tab lifetime ends before React unmounts', async () => {
  const dispose = vi.fn()
  const search = vi.fn(() => new Promise<never>(() => {}))
  vi.spyOn(textDocument, 'createTextSearch').mockReturnValue({ search, dispose })
  const controller = new AbortController()
  const view = render(
    <ReaderTextDocument
      t={t}
      refString={refString}
      title="Methods attachment"
      sessionId={propsOf().sessionId}
      tabSignal={controller.signal}
      read={documentRead()}
    />,
  )
  await screen.findByText('Methods text')
  fireEvent.click(screen.getByRole('button', { name: readerEn.documentFind }))
  fireEvent.change(screen.getByRole('searchbox', { name: readerEn.documentFind }), {
    target: { value: 'Methods' },
  })
  await vi.waitFor(() => expect(search).toHaveBeenCalledOnce())
  act(() => controller.abort())
  expect(dispose).toHaveBeenCalledOnce()
  expect(screen.getByText('Methods text')).toBeTruthy()
  view.unmount()
  expect(dispose).toHaveBeenCalledOnce()
})

it('reports a failed search and allows a new query through the same Reader controls', async () => {
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  )
  const notify = vi.fn()
  const search = vi
    .fn()
    .mockRejectedValueOnce(new Error('Search failed'))
    .mockResolvedValue({
      count: 1,
      offsets: new Uint32Array([8]),
    })
  vi.spyOn(textDocument, 'createTextSearch').mockReturnValue({
    search,
    dispose: vi.fn(),
  })
  render(
    <ReaderTextDocument
      t={t}
      refString={refString}
      title="Methods attachment"
      sessionId={propsOf().sessionId}
      tabSignal={new AbortController().signal}
      read={documentRead()}
      notify={notify}
    />,
  )
  await screen.findByText('Methods text')
  fireEvent.click(screen.getByRole('button', { name: readerEn.documentFind }))
  const input = screen.getByRole('searchbox', { name: readerEn.documentFind })
  fireEvent.change(input, { target: { value: 'Methods' } })
  await vi.waitFor(() => expect(notify).toHaveBeenLastCalledWith(readerEn.documentFindFailed))
  fireEvent.change(input, { target: { value: 'text' } })
  await screen.findByText(t('findResults', { current: 1, total: 1 }))
  expect(search).toHaveBeenCalledTimes(2)
  expect(search).toHaveBeenLastCalledWith('text', expect.any(AbortSignal))
  expect(notify).toHaveBeenCalledExactlyOnceWith(readerEn.documentFindFailed)
  fireEvent.keyDown(input, { key: 'Escape' })
  expect(screen.queryByRole('searchbox')).toBeNull()
})
