// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { readerEn } from '../../../src/client/reader/locales.ts'
import { ReaderTextDocument } from '../../../src/client/reader/ReaderTextDocument.tsx'
import { makeTranslate } from '../helpers/mock-translate.ts'

const t = makeTranslate(readerEn)

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  Reflect.deleteProperty(Element.prototype, 'scrollIntoView')
})

it('renders only the visible outline rows for a long document', async () => {
  const scrollIntoView = vi.fn()
  Element.prototype.scrollIntoView = scrollIntoView
  vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockImplementation(function (
    this: HTMLElement,
  ) {
    return this.className.includes('readerPanelContent') ? 600 : 30
  })
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({
    width: 320,
    height: 30,
    top: 0,
    left: 0,
    bottom: 30,
    right: 320,
    x: 0,
    y: 0,
    toJSON: () => ({}),
  } as DOMRect)
  const text = Array.from({ length: 5_000 }, (_, index) => `# Heading ${index}`).join('\n\n')
  render(
    <ReaderTextDocument
      t={t}
      refString="zotero://user/0/item/ITEM/attachment/ATT"
      title="Long outline"
      sessionId={'session-outline' as never}
      tabSignal={new AbortController().signal}
      read={vi.fn().mockResolvedValue({
        data: new TextEncoder().encode(text),
        eof: true,
        path: '/tmp/outline.md',
        parentRef: 'zotero://user/0/item/ITEM',
        format: 'markdown',
      })}
    />,
  )
  fireEvent.click(
    await screen.findByRole('button', { name: readerEn.outline }, { timeout: 10_000 }),
  )
  const nav = await screen.findByRole('navigation', { name: readerEn.outline })
  await vi.waitFor(() => {
    expect(within(nav).getAllByRole('listitem').length).toBeGreaterThan(0)
  })
  const rows = within(nav).getAllByRole('listitem')
  expect(rows.length).toBeLessThan(100)
  expect(rows[0]?.getAttribute('aria-setsize')).toBe('5000')
  expect(rows[0]?.getAttribute('aria-posinset')).toBe('1')
  fireEvent.click(within(rows[0]!).getByRole('button'))
  expect(scrollIntoView).toHaveBeenCalled()
  const panel = nav.parentElement!
  panel.scrollTop = 149_400
  fireEvent.scroll(panel)
  await vi.waitFor(() => {
    expect(within(nav).getByRole('button', { name: 'Heading 4999' })).toBeTruthy()
  })
  expect(within(nav).getAllByRole('listitem').length).toBeLessThan(100)
}, 30_000)
