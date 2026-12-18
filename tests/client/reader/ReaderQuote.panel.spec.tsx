// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import type { RefObject } from 'react'
import { afterEach, expect, it, vi } from 'vitest'
import type { SessionId } from '@deepseek-ai/dsh-session/types'
import { ReaderQuote, type ReaderReviewSource } from '../../../src/client/reader/ReaderQuote.tsx'
import type { PdfExcerpt } from '../../../src/client/reader/pdf-excerpt.ts'
import type { PdfOutline } from '../../../src/client/reader/pdf-runtime.ts'
import { readerEn } from '../../../src/client/reader/locales.ts'
import type { PdfQuoteSource } from '../../../src/contract.ts'
import { makeTranslate } from '../helpers/mock-translate.ts'
import { reviewFixture, useReviews, type ReviewFixture } from './support/reader-hooks.ts'

const t = makeTranslate(readerEn)
const source: PdfQuoteSource = {
  attachmentRef: 'zotero://user/0/attachment/ABCD1234',
  libraryRef: 'zotero://user/0/',
  fingerprint: 'sha256:fixture',
  title: 'Fixture paper',
}
const view = { page: 1, count: 3, sectionId: 'intro', fingerprint: 'sha256:fixture' }
const outline: readonly PdfOutline[] = [
  { id: 'intro', title: 'Introduction', destination: null, pageIndex: 0, children: [] },
  { id: 'methods', title: 'Methods', destination: null, pageIndex: 2, children: [] },
]
const tabSignal = new AbortController().signal
const excerpt = (start: number, end: number): PdfExcerpt => ({
  text: `Pages ${start}-${end}`,
  pages: [{ pageIndex: start - 1, pageLabel: String(start), textRange: { start, end } }],
  emptyPages: 0,
  truncated: false,
})

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

function mountQuote(
  face: {
    read?: (start: number, end: number, signal: AbortSignal) => Promise<PdfExcerpt>
    anchor?: HTMLButtonElement
    boundary?: RefObject<HTMLElement | null>
    onClose?: () => void
    sessionId?: SessionId
    review?: ReviewFixture
    addReview?: (
      sessionId: SessionId,
      change: (entries: readonly ReaderReviewSource[]) => readonly ReaderReviewSource[],
    ) => void
    signal?: AbortSignal
  } = {},
) {
  const inputActions = { insertQuote: vi.fn(() => true), persistDraft: vi.fn() }
  const read = vi.fn(face.read ?? (async (start, end) => excerpt(start, end)))
  const onClose = face.onClose ?? vi.fn()
  const sessionId = face.sessionId ?? ('reader-quote-session' as SessionId)
  render(
    <QuotePanel
      t={t}
      sessionId={sessionId}
      source={source}
      anchor={face.anchor}
      boundary={face.boundary}
      view={view}
      outline={outline}
      tabSignal={face.signal ?? tabSignal}
      inputActions={inputActions}
      review={face.review}
      addReview={face.addReview}
      read={read}
      pageLabel={(pageIndex) => String(pageIndex + 1)}
      onClose={onClose}
    />,
  )
  return { read, inputActions, onClose }
}

/** The panel reads the review sources the way the slot root hands them down. */
function QuotePanel({
  review,
  ...props
}: { review?: ReviewFixture } & Parameters<typeof ReaderQuote>[0]) {
  const reviews = useReviews(review ?? reviewFixture(), props.sessionId)
  return <ReaderQuote {...props} reviews={reviews} />
}

function geometry() {
  const boundary = document.createElement('div')
  document.body.append(boundary)
  const anchor = document.createElement('button')
  anchor.textContent = 'Quote'
  boundary.append(anchor)
  vi.spyOn(boundary, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 800, 600))
  vi.spyOn(anchor, 'getBoundingClientRect').mockReturnValue(new DOMRect(100, 400, 40, 20))
  return { boundary, anchor, boundaryRef: { current: boundary } }
}

it('copies page, section, and character scopes into the citation draft', async () => {
  const mounted = mountQuote()
  const scope = screen.getByLabelText(t('quoteScope')) as HTMLSelectElement
  fireEvent.change(scope, { target: { value: 'pages' } })
  const first = screen.getByLabelText(t('quoteFirstPage')) as HTMLInputElement
  const last = screen.getByLabelText(t('quoteLastPage')) as HTMLInputElement
  fireEvent.change(first, { target: { value: '5' } })
  fireEvent.change(last, { target: { value: '2' } })
  expect(screen.getByText(t('quoteInvalidPages', { count: view.count }))).toBeTruthy()
  fireEvent.submit(first.closest('form')!)
  expect(mounted.read).not.toHaveBeenCalled()

  fireEvent.change(first, { target: { value: '1' } })
  fireEvent.change(last, { target: { value: '2' } })
  fireEvent.click(screen.getByRole('button', { name: t('quotePrepare') }))
  await waitFor(() => expect(screen.getAllByText('Pages 1-2').length).toBeGreaterThan(0))

  fireEvent.change(scope, { target: { value: 'sections' } })
  fireEvent.change(screen.getByLabelText(t('quoteFirstSection')), {
    target: { value: 'methods' },
  })
  fireEvent.change(screen.getByLabelText(t('quoteLastSection')), {
    target: { value: 'methods' },
  })
  fireEvent.click(screen.getByRole('button', { name: t('quotePrepare') }))
  await waitFor(() => expect(screen.getByText('Pages 3-3')).toBeTruthy())

  fireEvent.change(scope, { target: { value: 'characters' } })
  fireEvent.click(screen.getByRole('button', { name: t('quotePrepare') }))
  await waitFor(() => expect(screen.getAllByText('Pages 1-2').length).toBeGreaterThan(0))
  expect((screen.getByLabelText(t('quoteFirstCharacter')) as HTMLInputElement).value).toBe('1')
  expect((screen.getByLabelText(t('quoteLastCharacter')) as HTMLInputElement).value).toBe('9')
  const lastCharacter = screen.getByLabelText(t('quoteLastCharacter')) as HTMLInputElement
  fireEvent.change(lastCharacter, { target: { value: '4' } })
  const text = screen.getByLabelText(t('quoteExtractedText')) as HTMLTextAreaElement
  text.setSelectionRange(1, 3)
  fireEvent.select(text)
  expect((screen.getByLabelText(t('quoteFirstCharacter')) as HTMLInputElement).value).toBe('2')
  expect((screen.getByLabelText(t('quoteLastCharacter')) as HTMLInputElement).value).toBe('3')
  text.setSelectionRange(2, 2)
  fireEvent.select(text)
  expect((screen.getByLabelText(t('quoteFirstCharacter')) as HTMLInputElement).value).toBe('2')
  expect((screen.getByLabelText(t('quoteLastCharacter')) as HTMLInputElement).value).toBe('3')
})

it('closes the quote popover on an outside pointer press and on Escape', async () => {
  const geometryA = geometry()
  const outside = mountQuote({ anchor: geometryA.anchor, boundary: geometryA.boundaryRef })
  fireEvent.pointerDown(document.body)
  expect(outside.onClose).toHaveBeenCalledOnce()
  cleanup()

  const geometryB = geometry()
  const escape = mountQuote({ anchor: geometryB.anchor, boundary: geometryB.boundaryRef })
  const dialog = screen.getByRole('dialog')
  dialog.focus()
  fireEvent.keyDown(document, { key: 'Escape' })
  expect(escape.onClose).toHaveBeenCalledOnce()
})

it('positions the quote popover from its anchor and closes when the anchor leaves the page', async () => {
  const { boundary, anchor, boundaryRef } = geometry()
  const mounted = mountQuote({ anchor, boundary: boundaryRef })
  const dialog = screen.getByRole('dialog')
  Object.defineProperty(dialog, 'offsetWidth', { value: 240 })

  expect(dialog.style.getPropertyValue('--reader-popover-x')).toBe('140px')
  expect(dialog.dataset.side).toBe('above')
  expect(dialog.style.getPropertyValue('--reader-popover-height')).toBe('396px')
  expect(dialog.style.getPropertyValue('--reader-popover-end')).toBe('204px')

  anchor.remove()
  fireEvent.scroll(boundary)
  await waitFor(() => expect(mounted.onClose).toHaveBeenCalledOnce())
})

it('keeps the quote popover inside the band below the reader header', () => {
  const { boundary, anchor, boundaryRef } = geometry()
  const header = document.createElement('div')
  header.setAttribute('role', 'toolbar')
  boundary.prepend(header)
  vi.spyOn(header, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 800, 38))
  mountQuote({ anchor, boundary: boundaryRef })
  const dialog = screen.getByRole('dialog')
  expect(dialog.dataset.side).toBe('above')
  expect(dialog.style.getPropertyValue('--reader-popover-height')).toBe('354px')
  expect(dialog.style.getPropertyValue('--reader-popover-end')).toBe('204px')
  cleanup()

  // An anchor inside the header opens the form below it, never over it.
  const second = geometry()
  const headerB = document.createElement('div')
  headerB.setAttribute('role', 'toolbar')
  second.boundary.prepend(headerB)
  vi.spyOn(headerB, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 800, 38))
  vi.spyOn(second.anchor, 'getBoundingClientRect').mockReturnValue(new DOMRect(700, 10, 40, 20))
  mountQuote({ anchor: second.anchor, boundary: second.boundaryRef })
  const below = screen.getByRole('dialog')
  expect(below.dataset.side).toBe('below')
  expect(below.style.getPropertyValue('--reader-popover-y')).toBe('42px')
  expect(below.style.getPropertyValue('--reader-popover-height')).toBe('550px')
})

it('reuses one page read when the reader switches between page and character scopes', async () => {
  const mounted = mountQuote()
  const scope = screen.getByLabelText(t('quoteScope')) as HTMLSelectElement
  fireEvent.change(scope, { target: { value: 'pages' } })
  expect(screen.getByLabelText(t('quoteFirstPage'))).toBeTruthy()
  expect(screen.getByText(t('quotePageRangeHint'))).toBeTruthy()
  fireEvent.change(screen.getByLabelText(t('quoteFirstPage')), { target: { value: '1' } })
  fireEvent.change(screen.getByLabelText(t('quoteLastPage')), { target: { value: '2' } })
  fireEvent.click(screen.getByRole('button', { name: t('quotePrepare') }))
  await waitFor(() => expect(screen.getByText('Pages 1-2')).toBeTruthy())
  expect(mounted.read).toHaveBeenCalledOnce()

  // The character scope reads the same page window: the page fields say so
  // and the extract stays loaded, so the character picker appears at once.
  fireEvent.change(scope, { target: { value: 'characters' } })
  expect(screen.getByLabelText(t('quoteReadFirstPage'))).toBeTruthy()
  expect(screen.getByText(t('quoteCharacterRangeHint'))).toBeTruthy()
  expect(screen.getByLabelText(t('quoteExtractedText'))).toBeTruthy()
  expect(screen.getByLabelText(t('quoteFirstCharacter'))).toBeTruthy()
  expect(mounted.read).toHaveBeenCalledOnce()

  fireEvent.change(scope, { target: { value: 'full' } })
  expect(screen.queryByLabelText(t('quoteExtractedText'))).toBeNull()
  expect(screen.getByRole('button', { name: t('quotePrepare') })).toBeTruthy()
  expect(mounted.read).toHaveBeenCalledOnce()
})

it('ignores pointer and key activity inside the quote popover', () => {
  const { anchor, boundaryRef } = geometry()
  const mounted = mountQuote({ anchor, boundary: boundaryRef })
  const dialog = screen.getByRole('dialog')

  fireEvent.pointerDown(dialog)
  expect(mounted.onClose).not.toHaveBeenCalled()
  fireEvent.keyDown(dialog, { key: 'Enter' })
  expect(mounted.onClose).not.toHaveBeenCalled()

  dialog.focus()
  fireEvent.keyDown(dialog, { key: 'Escape' })
  expect(mounted.onClose).toHaveBeenCalledOnce()
})

it('caps review storage at sixteen sessions and ignores a late review click', async () => {
  const controller = new AbortController()
  const entries: [SessionId, readonly unknown[]][] = Array.from({ length: 16 }, (_, index) => [
    `session-${index}` as SessionId,
    [],
  ])
  entries.push([
    'current' as SessionId,
    [
      {
        provenance: { ...source, attachmentRef: 'zotero://user/0/attachment/EFGH5678' },
        label: 'Existing source',
        excerpt: 'Existing excerpt',
      },
    ],
  ])
  const reviews = reviewFixture(
    new Map(entries) as unknown as ReadonlyMap<SessionId, readonly ReaderReviewSource[]>,
  )
  const mounted = mountQuote({
    sessionId: 'current' as SessionId,
    review: reviews,
    addReview: reviews.addReview,
    signal: controller.signal,
  })
  const scope = screen.getByLabelText(t('quoteScope')) as HTMLSelectElement
  fireEvent.change(scope, { target: { value: 'pages' } })
  fireEvent.click(screen.getByRole('button', { name: t('quotePrepare') }))
  await waitFor(() => expect(screen.getAllByText('Pages 1-1').length).toBeGreaterThan(0))

  fireEvent.click(screen.getByRole('button', { name: t('quoteReviewSelect') }))
  expect(reviews.store.getSnapshot().size).toBe(16)
  expect(reviews.store.getSnapshot().get('current' as SessionId)).toHaveLength(2)

  controller.abort()
  fireEvent.click(screen.getByRole('button', { name: t('quoteReviewSelect') }))
  expect(reviews.store.getSnapshot().get('current' as SessionId)).toHaveLength(2)
  fireEvent.click(screen.getByRole('button', { name: t('quoteReviewDraft') }))
  expect(mounted.inputActions.insertQuote).not.toHaveBeenCalled()
  expect(mounted.read).toHaveBeenCalled()
})
