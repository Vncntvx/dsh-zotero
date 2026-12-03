// @vitest-environment jsdom
import { cleanup, fireEvent, screen, within } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { readerEn } from '../../../src/client/reader/locales.ts'
import { itemRef, NOTE_KEY } from '../../helpers/server/keys.ts'
import { details, mount } from './support/reader-details.tsx'

afterEach(cleanup)

it('offers the editor only for a complete note row', async () => {
  const ref = itemRef(NOTE_KEY)
  mount({
    writeNote: vi.fn(),
    details: vi.fn().mockResolvedValue({
      ...details,
      noteWriteEnabled: true,
      notes: {
        offset: 0,
        limit: 1,
        returned: 1,
        total: 1,
        items: [{ ref, text: 'Truncated note', truncated: true }],
      },
    }),
  })

  expect(await screen.findByRole('button', { name: readerEn.noteCreate })).toBeTruthy()
  expect(screen.queryByRole('button', { name: readerEn.noteEdit })).toBeNull()
})

it('quotes a note row with normalized line endings', async () => {
  const ref = itemRef(NOTE_KEY)
  const insertQuote = vi.fn().mockReturnValue(true)
  mount({
    inputActions: { insertQuote, persistDraft: vi.fn() },
    details: vi.fn().mockResolvedValue({
      ...details,
      abstract: undefined,
      notes: {
        offset: 0,
        limit: 1,
        returned: 1,
        total: 1,
        items: [{ ref, text: 'First\r\nSecond\rThird', truncated: false }],
      },
    }),
  })

  fireEvent.click(await screen.findByRole('button', { name: readerEn.quote }))
  expect(insertQuote).toHaveBeenCalledExactlyOnceWith('First\nSecond\nThird')
})

it('renders a sparse details head and an empty note without row actions', async () => {
  const ref = itemRef(NOTE_KEY)
  const rememberTitles = vi.fn()
  mount({
    rememberTitles,
    details: vi.fn().mockResolvedValue({
      ...details,
      title: '',
      abstract: undefined,
      tags: [],
      collections: [],
      attachments: undefined,
      notes: {
        offset: 0,
        limit: 1,
        returned: 1,
        total: 1,
        items: [{ ref, text: '', truncated: false }],
      },
    }),
  })

  const preview = await screen.findByText(readerEn.noteEmpty)
  expect(within(preview.closest('li')!).queryByRole('button')).toBeNull()
  expect(screen.queryByRole('button', { name: readerEn.noteCreate })).toBeNull()
  expect(rememberTitles).not.toHaveBeenCalled()
})

it('renders every metadata arm including an unnamed collection', async () => {
  const doi = 'https://doi.org/10.0000/example'
  mount({
    details: vi.fn().mockResolvedValue({
      ...details,
      doi,
      url: 'https://example.com/article',
      extra: 'Funding: none',
      collections: [{ ref: 'collection', name: undefined }],
    }),
  })

  expect(await screen.findByText(doi)).toBeTruthy()
  expect(screen.getByText('https://example.com/article')).toBeTruthy()
  expect(screen.getByText('Funding: none')).toBeTruthy()
  expect(screen.getByText('collection')).toBeTruthy()
})
