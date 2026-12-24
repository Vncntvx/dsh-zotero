// @vitest-environment jsdom
import { createHash, webcrypto } from 'node:crypto'
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { readerEn } from '../../../src/client/reader/locales.ts'
import { ReaderTextDocument } from '../../../src/client/reader/ReaderTextDocument.tsx'
import { makeTranslate } from '../helpers/mock-translate.ts'
import { deferred } from '../../helpers/sync.ts'
import { details } from './support/reader-details.tsx'
import { menuService } from './support/reader-menu.ts'
import { propsOf } from './support/reader-tab.ts'

const t = makeTranslate(readerEn)

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

const refString = 'zotero://user/0/item/ITEM/attachment/ATT'

function documentRead(text: string, eof = true, format: 'markdown' | 'html' = 'markdown') {
  return vi.fn().mockResolvedValue({
    data: new TextEncoder().encode(text),
    eof,
    path: '/tmp/note.md',
    parentRef: 'zotero://user/0/item/ITEM',
    format,
  })
}

it('renders a markdown document, its outline, search results, and a partial-read note', async () => {
  Element.prototype.scrollIntoView = vi.fn()
  render(
    <ReaderTextDocument
      t={t}
      refString="zotero://user/0/item/ITEM/attachment/ATT"
      title="Reading note"
      sessionId={'session-1' as never}
      tabSignal={new AbortController().signal}
      read={documentRead('# Outline\n\nMethods text', false)}
    />,
  )
  expect(await screen.findByRole('region', { name: 'Reading note' })).toBeTruthy()
  expect(await screen.findByText(readerEn.documentPartial)).toBeTruthy()
  expect(screen.getByRole('heading', { name: 'Reading note' })).toBeTruthy()
  expect(screen.getAllByText('Outline').length).toBeGreaterThan(0)
  fireEvent.click(screen.getByRole('button', { name: readerEn.documentFind }))
  fireEvent.change(screen.getByRole('searchbox', { name: readerEn.documentFind }), {
    target: { value: 'Methods' },
  })
  await vi.waitFor(() => {
    expect(screen.getAllByRole('status').some((node) => node.textContent?.includes('1'))).toBe(true)
  })
  fireEvent.submit(screen.getByRole('search', { name: readerEn.documentFind }))
  fireEvent.click(screen.getByRole('button', { name: readerEn.findPrevious }))
  fireEvent.click(screen.getByRole('button', { name: readerEn.findNext }))
  fireEvent.click(screen.getByRole('button', { name: 'Outline' }))
})

it('reports a citation that cannot be verified without a fingerprint', async () => {
  render(
    <ReaderTextDocument
      t={t}
      refString="zotero://user/0/item/ITEM/attachment/ATT"
      title="Cited note"
      sessionId={'session-2' as never}
      tabSignal={new AbortController().signal}
      citation={{ documentType: 'markdown', textRange: { start: 0, end: 5 } }}
      read={documentRead('Methods text')}
    />,
  )
  expect(await screen.findByText(readerEn.documentCitationUnverified)).toBeTruthy()
})

it.each([
  ['workspace-file/too-large', 'documentTooLarge'],
  ['zotero/text-attachment-changed', 'quoteAttachmentChanged'],
  ['workspace-file/not-found', 'documentReadFailed'],
] as const)('reports %s and retries the attachment read', async (code, label) => {
  const read = documentRead('Attachment recovered')
  read.mockRejectedValueOnce(Object.assign(new Error('Fixture read failure'), { code }))
  const signal = new AbortController().signal
  const { sessionId } = propsOf()
  render(
    <ReaderTextDocument
      t={t}
      refString={refString}
      title="Paper attachment"
      sessionId={sessionId}
      tabSignal={signal}
      read={read}
    />,
  )
  expect((await screen.findByRole('alert')).textContent).toBe(readerEn[label])
  fireEvent.click(screen.getByRole('button', { name: readerEn.retry }))
  await screen.findByText('Attachment recovered')
  expect(read).toHaveBeenNthCalledWith(2, sessionId, refString, expect.any(AbortSignal))
  expect(screen.queryByRole('alert')).toBeNull()
})

it('keeps the failed text-document notice while a retry is pending', async () => {
  const pending = deferred<Awaited<ReturnType<ReturnType<typeof documentRead>>>>()
  const read = vi
    .fn()
    .mockRejectedValueOnce(new Error('Fixture read failure'))
    .mockReturnValueOnce(pending.promise)
  render(
    <ReaderTextDocument
      t={t}
      refString={refString}
      title="Pending document"
      sessionId={'session-pending' as never}
      tabSignal={new AbortController().signal}
      read={read}
    />,
  )
  expect((await screen.findByRole('alert')).textContent).toBe(readerEn.documentReadFailed)
  fireEvent.click(screen.getByRole('button', { name: readerEn.retry }))
  await vi.waitFor(() => expect(read).toHaveBeenCalledTimes(2))
  expect(screen.getAllByRole('alert')).toHaveLength(1)
  const busy = screen.getByRole('button', { name: readerEn.retry }) as HTMLButtonElement
  expect([busy.disabled, busy.getAttribute('aria-busy')]).toEqual([true, 'true'])
  expect(screen.queryByText(readerEn.documentLoading)).toBeNull()
  await act(async () => {
    pending.resolve({
      data: new TextEncoder().encode('Recovered document'),
      eof: true,
      path: '/tmp/note.md',
      parentRef: 'zotero://user/0/item/ITEM',
      format: 'markdown',
    })
  })
  expect(await screen.findByText('Recovered document')).toBeTruthy()
  expect(screen.queryByRole('alert')).toBeNull()
})

it('inserts the selected attachment text with its exact fingerprint and UTF-16 offsets', async () => {
  vi.stubGlobal('crypto', webcrypto)
  const menu = menuService()
  const text = 'An 𝒳 result'
  const insertQuote = vi.fn<(draft: string) => boolean>().mockReturnValue(true)
  const persistDraft = vi.fn()
  const notify = vi.fn()
  render(
    <ReaderTextDocument
      t={t}
      refString={refString}
      title="Methods attachment"
      sessionId={propsOf().sessionId}
      tabSignal={new AbortController().signal}
      read={documentRead(text)}
      inputActions={{ insertQuote, persistDraft }}
      notify={notify}
      contextMenus={menu.contextMenus}
    />,
  )
  const passage = await screen.findByText(text)
  const range = document.createRange()
  range.setStart(passage.firstChild!, 3)
  range.setEnd(passage.firstChild!, 5)
  document.getSelection()!.removeAllRanges()
  document.getSelection()!.addRange(range)
  fireEvent.contextMenu(passage, { clientX: 1, clientY: 1 })
  menu
    .actions()
    .find(({ id }) => id === 'quote')!
    .run?.()
  const [draft] = insertQuote.mock.lastCall!
  expect(JSON.parse(draft.split('\n\n').at(-1)!)).toMatchObject({
    attachmentRef: refString,
    documentType: 'markdown',
    fingerprint: `sha256:${createHash('sha256').update(text).digest('hex')}`,
    textRange: { start: 3, end: 5 },
  })
  expect(persistDraft).toHaveBeenCalledOnce()
  expect(notify).toHaveBeenLastCalledWith(readerEn.quoteBatchAdded, 'success')
})

it('restores attachment scroll and pane state, preserving one drawer on resize', async () => {
  vi.stubGlobal('crypto', webcrypto)
  vi.spyOn(document, 'hidden', 'get').mockReturnValue(false)
  const clock = vi.spyOn(performance, 'now').mockReturnValue(1_000)
  let width = 1_100
  vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockImplementation(() => width)
  vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(400)
  vi.spyOn(HTMLElement.prototype, 'scrollHeight', 'get').mockReturnValue(1_400)
  const observers = new Set<() => void>()
  vi.stubGlobal(
    'ResizeObserver',
    class {
      private readonly targets = new Set<Element>()
      constructor(callback: (entries: { target: Element }[]) => void) {
        this.resize = () => callback([...this.targets].map((target) => ({ target })))
      }
      private readonly resize: () => void
      observe(target: Element) {
        this.targets.add(target)
        observers.add(this.resize)
      }
      unobserve(target: Element) {
        this.targets.delete(target)
        if (this.targets.size === 0) observers.delete(this.resize)
      }
      disconnect() {
        this.targets.clear()
        observers.delete(this.resize)
      }
    },
  )
  const text = '# Methods\n\nAn attachment with saved progress.'
  const fingerprint = `sha256:${createHash('sha256').update(text).digest('hex')}`
  const { history, resolve, sessionId } = propsOf()
  vi.mocked(history.restore).mockReturnValue({
    attachmentRef: refString,
    fingerprint,
    format: 'markdown',
    textPosition: 0.6,
    pageIndex: 0,
    pageOffset: 0,
    zoom: 1,
    fitMode: 'free',
    rotation: 0,
    panels: { outline: true, info: true, infoTab: 'details' },
    readingSeconds: 10,
    lastVisitedAt: 1,
  })
  const props = {
    t,
    refString,
    title: 'Methods attachment',
    sessionId,
    tabSignal: new AbortController().signal,
    read: documentRead(text),
    history,
    details: vi.fn(async () => details),
    resolve,
    onSwitch: vi.fn(),
  }
  const { rerender, unmount } = render(<ReaderTextDocument {...props} />)
  const outline = await screen.findByRole('button', { name: readerEn.outline })
  const info = screen.getByRole('button', { name: readerEn.details })
  const stage = screen.getByRole('article').parentElement!
  expect(history.restore).toHaveBeenCalledWith(refString, fingerprint)
  expect(stage.scrollTop).toBe(600)
  expect(outline.getAttribute('aria-expanded')).toBe('true')
  expect(info.getAttribute('aria-expanded')).toBe('true')

  width = 560
  act(() => [...observers].forEach((resize) => resize()))
  expect(outline.getAttribute('aria-expanded')).toBe('false')
  expect(info.getAttribute('aria-expanded')).toBe('true')
  expect(stage.hasAttribute('inert')).toBe(true)
  fireEvent.keyDown(screen.getByRole('region', { name: props.title }), { key: 'Escape' })
  expect(info.getAttribute('aria-expanded')).toBe('false')
  await vi.waitFor(() => expect(document.activeElement).toBe(info))
  fireEvent.click(info)
  fireEvent.click(outline)
  expect(outline.getAttribute('aria-expanded')).toBe('true')
  expect(info.getAttribute('aria-expanded')).toBe('false')
  fireEvent.keyDown(screen.getByRole('region', { name: props.title }), { key: 'Escape' })
  expect(stage.hasAttribute('inert')).toBe(false)
  await vi.waitFor(() => expect(document.activeElement).toBe(outline))

  fireEvent.click(outline)
  fireEvent.click(info)
  expect(outline.getAttribute('aria-expanded')).toBe('false')
  expect(info.getAttribute('aria-expanded')).toBe('true')
  fireEvent.keyDown(info, { key: 'Escape' })
  expect(info.getAttribute('aria-expanded')).toBe('false')
  await vi.waitFor(() => expect(document.activeElement).toBe(info))

  fireEvent.click(outline)
  const recent = screen.getByRole('button', { name: readerEn.recentReading })
  fireEvent.click(recent)
  expect(outline.getAttribute('aria-expanded')).toBe('false')
  expect(recent.getAttribute('aria-expanded')).toBe('true')
  fireEvent.click(recent)
  expect(recent.getAttribute('aria-expanded')).toBe('false')
  await vi.waitFor(() => expect(document.activeElement).toBe(recent))

  stage.scrollTop = 750
  fireEvent.scroll(stage)
  clock.mockReturnValue(3_000)
  rerender(
    <ReaderTextDocument
      {...props}
      title="Resolved attachment title"
      onSwitch={vi.fn()}
      visible={false}
    />,
  )
  expect(history.restore).toHaveBeenCalledOnce()
  expect(history.save).toHaveBeenLastCalledWith(
    expect.objectContaining({
      fingerprint,
      readingSeconds: 12,
      textPosition: 0.75,
      title: 'Resolved attachment title',
      format: 'markdown',
    }),
  )
  clock.mockReturnValue(10_000)
  fireEvent(window, new Event('pagehide'))
  expect(history.save).toHaveBeenLastCalledWith(expect.objectContaining({ readingSeconds: 12 }))
  unmount()
  expect(observers.size).toBe(0)
})

it.each([
  ['current range', 'sha256', 'Methods', 'documentCitationFound'],
  ['changed attachment', 'old fingerprint', 'Methods', 'quoteAttachmentChanged'],
  ['changed range', 'sha256', 'Different', 'documentCitationMissing'],
] as const)(
  'reports a historical citation against the %s',
  async (_, version, textPrefix, label) => {
    vi.stubGlobal('crypto', webcrypto)
    const text = 'Methods text'
    const fingerprint = `sha256:${createHash('sha256').update(text).digest('hex')}`
    const notify = vi.fn<(text: string, tone?: 'success') => void>()
    render(
      <ReaderTextDocument
        t={t}
        refString={refString}
        title="Cited note"
        sessionId={propsOf().sessionId}
        tabSignal={new AbortController().signal}
        notify={notify}
        citation={{
          documentType: 'markdown',
          textRange: { start: 0, end: 7 },
          fingerprint: version === 'sha256' ? fingerprint : version,
          textPrefix,
        }}
        read={documentRead(text)}
      />,
    )
    if (label === 'documentCitationFound') {
      await waitFor(() => expect(notify).toHaveBeenCalledWith(readerEn[label]))
    } else {
      expect(await screen.findByText(readerEn[label])).toBeTruthy()
    }
  },
)

it('keeps search highlights independent across simultaneously mounted documents', async () => {
  class TestHighlight {
    readonly ranges: Range[]
    constructor(...ranges: Range[]) {
      this.ranges = ranges
    }
  }
  const entries = new Map<string, TestHighlight>()
  vi.stubGlobal('Highlight', TestHighlight)
  vi.stubGlobal('CSS', {
    highlights: {
      set: (key: string, value: TestHighlight) => entries.set(key, value),
      get: (key: string) => entries.get(key),
      delete: (key: string) => entries.delete(key),
    },
  })
  const first = render(
    <ReaderTextDocument
      t={t}
      refString="zotero://user/0/item/ITEM/attachment/A"
      title="A"
      sessionId={'session-1' as never}
      tabSignal={new AbortController().signal}
      read={documentRead('Methods A')}
    />,
  )
  const second = render(
    <ReaderTextDocument
      t={t}
      refString="zotero://user/0/item/ITEM/attachment/B"
      title="B"
      sessionId={'session-1' as never}
      tabSignal={new AbortController().signal}
      read={documentRead('Methods B')}
    />,
  )
  for (const { container } of [first, second]) {
    await within(container).findByText(/Methods [AB]/)
    fireEvent.click(within(container).getAllByRole('button', { name: readerEn.documentFind })[0]!)
  }
  const inputs = await screen.findAllByRole('searchbox', { name: readerEn.documentFind })
  fireEvent.change(inputs[0]!, { target: { value: 'Methods' } })
  fireEvent.change(inputs[1]!, { target: { value: 'Methods' } })
  await vi.waitFor(() => {
    expect(
      [...entries.keys()].filter((key) => key.startsWith('zotero-reader-search-')),
    ).toHaveLength(2)
  })
  second.unmount()
  expect([...entries.keys()].filter((key) => key.startsWith('zotero-reader-search-'))).toHaveLength(
    1,
  )
  first.unmount()
})
