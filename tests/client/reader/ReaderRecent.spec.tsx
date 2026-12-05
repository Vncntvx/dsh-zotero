// @vitest-environment jsdom
/**
 * Reader recent-reading rail: library filtering, title resolution, and
 * reopening a stored visit.
 * @module tests/client/reader/ReaderRecent
 */

import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { createSnapshotStore } from '@deepseek-ai/dsh-client-store'
import { ReaderRecent } from '../../../src/client/reader/ReaderRecent.tsx'
import { readerEn } from '../../../src/client/reader/locales.ts'
import type { HistoryEntry } from '../../../src/client/reader/reading-history.ts'
import { makeTranslate } from '../helpers/mock-translate.ts'
import { deferred } from '../../helpers/sync.js'

import { current, details, translated } from './support/reader-details.tsx'

afterEach(cleanup)

const t = makeTranslate(readerEn)
const documentRef = `${current.ref}?server=instance-a`
const ref = `${translated.ref}?server=instance-a`
const visit = {
  attachmentRef: ref,
  title: '2016_Liu et al.pdf',
  itemTitle: 'Recent paper',
  fingerprint: 'copy-1',
  pageIndex: 4,
  pageOffset: 0,
  fitMode: 'width',
  zoom: 1,
  rotation: 0,
  panels: { outline: false, info: true },
  readingSeconds: 12,
  lastVisitedAt: 1000,
} satisfies HistoryEntry

function mount(overrides: Partial<Parameters<typeof ReaderRecent>[0]> = {}) {
  const props = {
    t,
    sessionId: 'reader-session',
    documentRef,
    tabSignal: new AbortController().signal,
    readTitle: vi
      .fn<NonNullable<Parameters<typeof ReaderRecent>[0]['readTitle']>>()
      .mockResolvedValue(details.title),
    visits: createSnapshotStore<readonly HistoryEntry[]>([]),
    resolve: vi.fn<Parameters<typeof ReaderRecent>[0]['resolve']>(),
    switchingDisabled: false,
    onSwitch: vi.fn(),
    notify: vi.fn(),
    ...overrides,
  }
  const view = render(<ReaderRecent {...props} />)
  return { ...view, ...props }
}

it('reopens a recent PDF from the same qualified library after resolving it again', async () => {
  const visits = createSnapshotStore<readonly HistoryEntry[]>([
    { ...visit, attachmentRef: documentRef, itemTitle: 'Current paper' },
    { ...visit, attachmentRef: ref.replace('instance-a', 'instance-b'), itemTitle: 'Other server' },
    { ...visit, attachmentRef: ref.replace('user/0', 'group/123'), itemTitle: 'Other library' },
    visit,
  ])
  const { onSwitch } = mount({
    visits,
    resolve: vi.fn().mockResolvedValue({
      ref,
      path: 'fixtures/translated.pdf',
      contentType: 'application/pdf',
    }),
  })
  const button = screen.getByRole('button', { name: /Recent paper/ })
  expect(button.style.height).toBe('auto')
  expect(screen.queryByText(/Current paper|Other server|Other library/)).toBeNull()
  fireEvent.click(button)
  await act(async () => {})

  expect(onSwitch).toHaveBeenCalledExactlyOnceWith({
    ref,
    title: 'Recent paper',
    contentType: 'application/pdf',
  })
})

it('numbers each recent visit in display order without changing the row name', () => {
  const visits = createSnapshotStore<readonly HistoryEntry[]>([
    { ...visit, attachmentRef: ref, itemTitle: 'Newer paper' },
    { ...visit, attachmentRef: ref.replace('TRANSL01', 'TRANSL02'), itemTitle: 'Older paper' },
  ])
  mount({ visits })

  const rows = screen.getAllByRole('listitem')
  expect(rows.map((row) => row.querySelector('[aria-hidden="true"]')?.textContent)).toEqual([
    '#1',
    '#2',
  ])
  expect(screen.getByRole('button', { name: /^Newer paper/ })).toBeTruthy()
})

it('labels each recent visit with the format it was read in', () => {
  const visits = createSnapshotStore<readonly HistoryEntry[]>([
    { ...visit, attachmentRef: ref, itemTitle: 'Newer paper', format: 'pdf' },
    {
      ...visit,
      attachmentRef: ref.replace('TRANSL01', 'TRANSL02'),
      itemTitle: 'Older paper',
      textPosition: 0.5,
      format: 'markdown',
    },
  ])
  mount({ visits })

  const rows = screen.getAllByRole('listitem')
  expect(rows[0]?.textContent).toContain('PDF')
  expect(rows[1]?.textContent).toContain('MD')
})

it('reads a visit stored before formats were kept as a PDF when it has no text position', () => {
  const visits = createSnapshotStore<readonly HistoryEntry[]>([
    { ...visit, itemTitle: 'Legacy paper' },
  ])
  mount({ visits })

  expect(screen.getByRole('listitem').textContent).toContain('PDF')
})

it('resolves a recent filename to its parent item title', async () => {
  const visits = createSnapshotStore<readonly HistoryEntry[]>([{ ...visit, itemTitle: undefined }])
  const read = vi
    .fn<NonNullable<Parameters<typeof ReaderRecent>[0]['readTitle']>>()
    .mockResolvedValue('A bayesian risk assessment model')
  const rememberTitles = vi.fn()
  mount({ visits, readTitle: read, rememberTitles })

  await screen.findByRole('button', { name: /A bayesian risk assessment model/ })
  expect(read).toHaveBeenCalledWith({ sessionId: 'reader-session', ref }, expect.any(AbortSignal))
  expect(rememberTitles).toHaveBeenCalledWith(new Map([[ref, 'A bayesian risk assessment model']]))
})

it('bounds title requests and stops before the next batch when the reader closes', async () => {
  const visits = createSnapshotStore<readonly HistoryEntry[]>(
    Array.from({ length: 9 }, (_, i) => ({
      ...visit,
      attachmentRef: `zotero://user/0/attachment/ITEM000${i}?server=instance-a`,
      itemTitle: undefined,
    })),
  )
  const batch = deferred<string>()
  const read = vi.fn(() => batch.promise)
  const rememberTitles = vi.fn()
  const { unmount } = mount({ visits, readTitle: read, rememberTitles })
  expect(read).toHaveBeenCalledTimes(8)
  unmount()
  await act(async () => batch.resolve(details.title))
  expect(read).toHaveBeenCalledTimes(8)
  expect(rememberTitles).not.toHaveBeenCalled()
})

it('never falls back to a PDF filename or attachment ref for an unresolved title', () => {
  const visits = createSnapshotStore<readonly HistoryEntry[]>([{ ...visit, itemTitle: undefined }])
  mount({ visits, readTitle: undefined })

  expect(screen.getByText(readerEn.recentUntitled)).toBeTruthy()
  expect(screen.queryByText('2016_Liu et al.pdf')).toBeNull()
  expect(screen.queryByText(ref)).toBeNull()
})

it('shows the empty state when the library has no stored visits', () => {
  mount({ documentRef })
  expect(screen.getByText(readerEn.recentEmpty)).toBeTruthy()
})

it('reports a recent PDF that cannot be opened and keeps the current document', async () => {
  const visits = createSnapshotStore<readonly HistoryEntry[]>([visit])
  const { onSwitch, notify } = mount({ visits, resolve: vi.fn().mockRejectedValue(new Error()) })
  fireEvent.click(screen.getByRole('button', { name: /Recent paper/ }))
  await act(async () => {})
  expect(notify).toHaveBeenLastCalledWith(t('attachmentSwitchFailed', { title: 'Recent paper' }))
  expect(onSwitch).not.toHaveBeenCalled()
})
