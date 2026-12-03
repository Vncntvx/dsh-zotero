// @vitest-environment jsdom
import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { ReaderDetails } from '../../../src/client/reader/ReaderDetails.tsx'
import { readerEn } from '../../../src/client/reader/locales.ts'
import { en } from '../../../src/client/locales.ts'
import { attachmentRef, itemRef, NOTE_KEY } from '../../helpers/server/keys.ts'
import { deferred } from '../../helpers/sync.ts'
import { makeTranslate } from '../helpers/mock-translate.ts'

import { current, details, mount, translated } from './support/reader-details.tsx'

afterEach(cleanup)

it('shows the bibliographic details and keeps previously loaded attachments during pagination', async () => {
  const read = vi.fn<Parameters<typeof ReaderDetails>[0]['details']>()
  read.mockResolvedValueOnce(details).mockResolvedValueOnce({
    ...details,
    attachments: { offset: 1, limit: 1, total: 2, returned: 1, items: [translated] },
  })
  mount({ details: read })
  const panel = within(screen.getByRole('complementary', { name: readerEn.details }))
  expect(await panel.findByText(details.abstract)).toBeTruthy()
  expect(panel.getByText('Ada Ng')).toBeTruthy()
  fireEvent.click(panel.getByRole('button', { name: readerEn.more }))
  await panel.findByRole('button', { name: translated.title })
  expect(panel.getByText(current.title).getAttribute('aria-current')).toBe('true')
  expect(read.mock.calls.map(([request]) => request.offset)).toEqual([0, 1])
})

it('labels sibling text and office attachments with short format badges', async () => {
  const attachments = [
    { title: 'Readme.md', contentType: 'text/plain' },
    { title: 'Snapshot', contentType: 'text/html; charset=utf-8' },
    { title: 'Raw notes.txt', contentType: 'application/octet-stream' },
    { title: 'Archive.book', contentType: 'application/epub+zip' },
    {
      title: 'Article supplement',
      contentType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    },
    { title: 'Structured file.custom', contentType: 'application/vnd.example.extension' },
    { title: 'Legacy Word supplement', contentType: 'application/msword' },
    { title: 'Unclassified.xyz', contentType: '__proto__' },
  ].map((file, index) => ({ ...file, ref: attachmentRef(`DOC0000${index}`) }))
  mount({
    details: vi.fn().mockResolvedValue({
      ...details,
      attachments: { offset: 0, limit: 8, total: 8, returned: 8, items: attachments },
    }),
  })
  for (const badge of ['MD', 'HTML', 'TXT', 'EPUB', 'DOCX', 'CUSTOM', 'DOC', 'XYZ'])
    expect(await screen.findByText(badge, { exact: true })).toBeTruthy()
})

it('quotes the Zotero item abstract with its ref and reported truncation', async () => {
  const inputActions = { insertQuote: vi.fn().mockReturnValue(true), persistDraft: vi.fn() }
  mount({
    inputActions,
    details: vi.fn().mockResolvedValue({ ...details, abstractTruncated: true }),
  })
  fireEvent.click(await screen.findByRole('button', { name: readerEn.quoteAbstract }))
  const body = `${details.abstract}\n\n${readerEn.abstractQuoteTruncated}`
  expect(inputActions.insertQuote).toHaveBeenCalledExactlyOnceWith(
    `Zotero item ${details.ref} · abstract\n\n${body}`,
    { label: readerEn.detailsAbstract, title: details.title, body },
  )
  expect(inputActions.persistDraft).toHaveBeenCalledOnce()
  expect(screen.getByText(readerEn.abstractQuoteAdded)).toBeTruthy()
})

it('reports a details read failure and retries the same request', async () => {
  const read = vi
    .fn<Parameters<typeof ReaderDetails>[0]['details']>()
    .mockRejectedValueOnce(new Error('details unavailable'))
    .mockResolvedValueOnce(details)
  mount({ details: read })

  expect((await screen.findByRole('alert')).textContent).toContain('details unavailable')
  fireEvent.click(screen.getByRole('button', { name: readerEn.retry }))
  expect(await screen.findByText(details.abstract)).toBeTruthy()
  expect(read).toHaveBeenCalledTimes(2)
})

it('keeps a prepared abstract citation visible when Composer refuses it', async () => {
  const inputActions = { insertQuote: vi.fn().mockReturnValue(false), persistDraft: vi.fn() }
  mount({ inputActions })

  fireEvent.click(await screen.findByRole('button', { name: readerEn.quoteAbstract }))
  expect(screen.getByText(readerEn.quoteInsertFailed)).toBeTruthy()
  expect(inputActions.persistDraft).not.toHaveBeenCalled()
})

it('copies the parent item citation through the Library export permission', async () => {
  const citation = { ref: details.ref, text: '(Ng, 2026)' }
  const writeText = vi.fn(async () => undefined)
  vi.stubGlobal('navigator', Object.create(navigator, { clipboard: { value: { writeText } } }))
  try {
    const read = vi
      .fn()
      .mockResolvedValue({ ok: true, value: { format: 'citation', citations: [citation] } })
    const { rerender, ...props } = mount({
      citationCopy: { read, translate: makeTranslate(en) },
      canExport: true,
    })
    fireEvent.click(await screen.findByRole('button', { name: en.libraryCopyCitation }))
    await screen.findByRole('button', { name: en.libraryCopyCitationDone })
    const signal = read.mock.calls[0]?.[1] as AbortSignal
    expect(read).toHaveBeenCalledExactlyOnceWith(
      { refs: [details.ref], format: 'citation' },
      signal,
    )
    expect(writeText).toHaveBeenCalledExactlyOnceWith(citation.text)
    rerender(<ReaderDetails {...props} canExport={false} />)
    expect(signal.aborted).toBe(true)
    expect(
      screen.getByRole<HTMLButtonElement>('button', { name: en.libraryCopyCitation }).disabled,
    ).toBe(true)
  } finally {
    vi.unstubAllGlobals()
  }
})

it('quotes selected note excerpts across pages and reports a shortened source', async () => {
  const items = [
    { ref: itemRef(NOTE_KEY), text: 'First note', truncated: true },
    { ref: itemRef('NOTE0002'), text: 'Second note', truncated: false },
  ]
  const inputActions = {
    insertQuote: vi.fn<
      NonNullable<Parameters<typeof ReaderDetails>[0]['inputActions']>['insertQuote']
    >(() => true),
    persistDraft: vi.fn(),
  }
  const read = vi.fn<Parameters<typeof ReaderDetails>[0]['details']>()
  read
    .mockResolvedValueOnce({
      ...details,
      notes: { items: [items[0]!], offset: 0, limit: 1, total: 2, returned: 1, nextOffset: 1 },
    })
    .mockResolvedValueOnce({
      ...details,
      notes: { items: [items[1]!], offset: 1, limit: 1, total: 2, returned: 1 },
    })
  mount({ inputActions, details: read })
  fireEvent.click(await screen.findByText(readerEn.quoteNoteBatch))
  fireEvent.click(screen.getByRole('checkbox', { name: items[0]!.text }))
  fireEvent.click(screen.getByRole('button', { name: readerEn.moreNotes }))
  fireEvent.click(await screen.findByRole('checkbox', { name: items[1]!.text }))
  expect(screen.getByText(current.title).getAttribute('aria-current')).toBe('true')
  expect(screen.queryByRole('button', { name: readerEn.moreNotes })).toBeNull()
  expect(read.mock.calls.map(([request]) => request.notesOffset)).toEqual([undefined, 1])
  fireEvent.click(screen.getByRole('button', { name: readerEn.quoteAddDraft }))
  const [draft, quote] = inputActions.insertQuote.mock.calls[0]!
  expect(quote?.body).toContain(readerEn.quoteBatchTruncated)
  expect(JSON.parse(draft.split('\n\n').at(-1)!)).toMatchObject([
    { sourceType: 'note', itemRef: details.ref, noteRef: items[0]!.ref, excerptTruncated: true },
    { sourceType: 'note', itemRef: details.ref, noteRef: items[1]!.ref },
  ])
  expect(inputActions.persistDraft).toHaveBeenCalledOnce()
})

it('refreshes the note list from the start after deleting a later-page note', async () => {
  const first = { ref: itemRef(NOTE_KEY), text: 'First note', truncated: false }
  const later = { ref: itemRef('NOTE0002'), text: 'Later note', truncated: false }
  const initial = {
    ...details,
    noteWriteEnabled: true,
    notes: { items: [first], offset: 0, limit: 1, total: 2, returned: 1, nextOffset: 1 },
  }
  const read = vi.fn<Parameters<typeof ReaderDetails>[0]['details']>()
  read
    .mockResolvedValueOnce(initial)
    .mockResolvedValueOnce({
      ...initial,
      notes: { items: [later], offset: 1, limit: 1, total: 2, returned: 1 },
    })
    .mockResolvedValueOnce({
      ...initial,
      notes: { items: [first], offset: 0, limit: 1, total: 1, returned: 1 },
    })
  const readNote = vi.fn().mockResolvedValue({ ...later, title: later.text, version: 9 })
  const writeNote = vi.fn().mockResolvedValue({ kind: 'applied', message: 'Deleted in Zotero' })
  mount({ details: read, readNote, writeNote })

  fireEvent.click(await screen.findByRole('button', { name: readerEn.moreNotes }))
  fireEvent.click(
    await screen.findByRole('button', { name: readerEn.noteOpen, description: later.text }),
  )
  fireEvent.click(await screen.findByRole('button', { name: readerEn.annotationDeleteConfirm }))
  expect(writeNote).not.toHaveBeenCalled()
  const confirmation = screen.getByRole('form', { name: readerEn.noteDelete })
  fireEvent.click(
    within(confirmation).getByRole('button', { name: readerEn.annotationDeleteConfirm }),
  )

  await screen.findByText('Deleted in Zotero')
  expect(writeNote).toHaveBeenCalledExactlyOnceWith(
    { operation: 'delete', ref: later.ref, sessionId: 'reader-session', expectedVersion: 9 },
    expect.any(AbortSignal),
  )
  expect(read.mock.calls.map(([request]) => request.notesOffset)).toEqual([undefined, 1, undefined])
  expect(await screen.findByText(first.text)).toBeTruthy()
  await waitFor(() => expect(screen.queryByText(later.text)).toBeNull())
})

it('restores focus to the note row after returning from note reading', async () => {
  const note = { ref: itemRef(NOTE_KEY), text: 'Methods note', truncated: false }
  mount({
    readNote: vi.fn().mockResolvedValue({ ...note, title: note.text, version: 9 }),
    details: vi.fn().mockResolvedValue({
      ...details,
      notes: { items: [note], offset: 0, limit: 1, total: 1, returned: 1 },
    }),
  })
  const noteRow = () =>
    screen.getByRole('button', { name: readerEn.noteOpen, description: note.text })
  fireEvent.click(
    await screen.findByRole('button', { name: readerEn.noteOpen, description: note.text }),
  )
  const article = await screen.findByRole('article', { name: note.text })
  fireEvent.click(within(article).getByRole('button', { name: readerEn.noteBack }))
  await waitFor(() => expect(document.activeElement).toBe(noteRow()))
})

it('switches only after the new PDF resolves', async () => {
  const result = deferred<{ path: string; ref: string; contentType: string }>()
  const read = vi.fn<Parameters<typeof ReaderDetails>[0]['details']>().mockResolvedValue({
    ...details,
    attachments: { offset: 0, limit: 2, total: 2, returned: 2, items: [current, translated] },
  })
  const { onSwitch, resolve } = mount({ details: read, resolve: vi.fn(() => result.promise) })
  const button = await screen.findByRole('button', { name: translated.title })
  fireEvent.click(button)
  fireEvent.click(button)
  expect(resolve).toHaveBeenCalledTimes(1)
  expect(resolve).toHaveBeenCalledWith(translated.ref, expect.any(AbortSignal))
  expect(onSwitch).not.toHaveBeenCalled()
  await act(async () =>
    result.resolve({
      path: 'fixtures/translated.pdf',
      ref: translated.ref,
      contentType: 'application/pdf',
    }),
  )
  expect(onSwitch).toHaveBeenCalledExactlyOnceWith(translated)
})

it('opens a readable text attachment from the details list', async () => {
  const html = {
    ref: attachmentRef('HTML0001'),
    title: 'Integration snapshot',
    contentType: 'text/html',
  }
  const read = vi.fn<Parameters<typeof ReaderDetails>[0]['details']>().mockResolvedValue({
    ...details,
    attachments: { offset: 0, limit: 2, total: 2, returned: 2, items: [current, html] },
  })
  const { onSwitch, resolve } = mount({
    details: read,
    resolve: vi
      .fn()
      .mockResolvedValue({ path: 'fixtures/paper.html', ref: html.ref, contentType: 'text/html' }),
  })
  const section = await screen.findByRole('region', {
    name: readerEn.detailsAttachments.replace('{count}', '2'),
  })
  expect(within(section).getByText('HTML')).toBeTruthy()
  fireEvent.click(within(section).getByRole('button', { name: html.title }))
  await waitFor(() => expect(onSwitch).toHaveBeenCalledWith(html))
  expect(resolve).toHaveBeenCalledWith(html.ref, expect.any(AbortSignal))
})

it('keeps the attachment row to its title and trailing state', async () => {
  mount({
    details: vi.fn().mockResolvedValue({
      ...details,
      attachments: { offset: 0, limit: 2, total: 2, returned: 2, items: [current, translated] },
    }),
  })
  const section = await screen.findByRole('region', {
    name: readerEn.detailsAttachments.replace('{count}', '2'),
  })
  expect(within(section).getAllByRole('button')).toHaveLength(1)
  expect(within(section).getByRole('button', { name: translated.title })).toBeTruthy()
})
