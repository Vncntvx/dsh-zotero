// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import type { SessionId } from '@deepseek-ai/dsh-session/types'
import { afterEach, expect, it, vi } from 'vitest'
import { ReaderQuote } from '../../../src/client/reader/ReaderQuote.tsx'
import type { PdfQuoteSource } from '../../../src/contract.ts'
import { readerEn } from '../../../src/client/reader/locales.ts'
import { makeTranslate } from '../helpers/mock-translate.ts'
import { reviewFixture, useReviews, type ReviewFixture } from './support/reader-hooks.ts'

const sessionId = 'reader-review-session' as SessionId
const t = makeTranslate(readerEn)
const view = { page: 1, count: 1, fingerprint: 'review-fixture' }
const outline: [] = []
const tabSignal = new AbortController().signal
const readExcerpt = vi.fn(async () => ({ text: '', pages: [], emptyPages: 0, truncated: false }))

afterEach(cleanup)

function source(index: number): PdfQuoteSource {
  return {
    attachmentRef: `zotero://user/0/items/ATTACH${String(index).padStart(4, '0')}`,
    libraryRef: 'zotero://user/0/',
    fingerprint: 'review-fixture',
    title: `Article ${index}`,
  }
}

function open(current: PdfQuoteSource, insertQuote = vi.fn(() => true)) {
  const review = reviewFixture()
  const inputActions = { insertQuote, persistDraft: vi.fn() }
  const onClose = vi.fn()
  const props = {
    t,
    sessionId,
    source: current,
    view,
    outline,
    tabSignal,
    inputActions,
    addReview: review.addReview,
    read: readExcerpt,
    pageLabel: (pageIndex: number) => String(pageIndex + 1),
    onClose,
  }
  const rendered = render(<QuotePanel review={review} {...props} />)
  return { ...rendered, review, store: review.store, inputActions, onClose, props }
}

/** The panel reads the review sources the way the slot root hands them down. */
function QuotePanel({
  review,
  ...props
}: { review: ReviewFixture } & Parameters<typeof ReaderQuote>[0]) {
  const reviews = useReviews(review, props.sessionId)
  return <ReaderQuote {...props} reviews={reviews} />
}

it('keeps the eight-source review limit without dropping accepted citations', async () => {
  const rendered = open(source(1))
  fireEvent.click(screen.getByRole('button', { name: readerEn.quoteReviewSelect }))

  for (let index = 2; index <= 8; index++) {
    rendered.rerender(
      <QuotePanel review={rendered.review} {...rendered.props} source={source(index)} />,
    )
    fireEvent.click(screen.getByRole('button', { name: readerEn.quoteReviewSelect }))
  }

  expect(rendered.store.getSnapshot().get(sessionId)).toHaveLength(8)
  rendered.rerender(<QuotePanel review={rendered.review} {...rendered.props} source={source(9)} />)
  fireEvent.click(screen.getByRole('button', { name: readerEn.quoteReviewSelect }))

  expect((await screen.findByRole('alert')).textContent).toContain('Choose up to 8 sources')
  expect(
    rendered.store
      .getSnapshot()
      .get(sessionId)
      ?.map(({ provenance }) => provenance.attachmentRef),
  ).toEqual(Array.from({ length: 8 }, (_, index) => source(index + 1).attachmentRef))
})

it('removes a review source and preserves the remaining draft after Composer refusal', async () => {
  const insertQuote = vi.fn(() => false)
  const rendered = open(source(1), insertQuote)
  fireEvent.click(screen.getByRole('button', { name: readerEn.quoteReviewSelect }))

  rendered.rerender(<QuotePanel review={rendered.review} {...rendered.props} source={source(2)} />)
  fireEvent.click(screen.getByRole('button', { name: readerEn.quoteReviewSelect }))
  fireEvent.click(
    screen.getByRole('button', {
      name: readerEn.quoteReviewRemove.replace('{title}', 'Article 1'),
    }),
  )
  expect(
    rendered.store
      .getSnapshot()
      .get(sessionId)
      ?.map(({ label }) => label),
  ).toEqual(['Article 2'])

  rendered.rerender(<QuotePanel review={rendered.review} {...rendered.props} source={source(3)} />)
  fireEvent.click(screen.getByRole('button', { name: readerEn.quoteReviewSelect }))
  fireEvent.click(screen.getByRole('button', { name: readerEn.quoteReviewDraft }))
  expect(screen.getByRole('alert').textContent).toBe(readerEn.quoteInsertFailed)
  expect(rendered.store.getSnapshot().get(sessionId)).toHaveLength(2)
  expect(rendered.inputActions.persistDraft).not.toHaveBeenCalled()
  expect(rendered.onClose).not.toHaveBeenCalled()
})
