// @vitest-environment jsdom
import { createSnapshotStore } from '@deepseek-ai/dsh-client-store'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { LibraryPreferencesContext } from '../../../src/client/library-preferences.tsx'
import { LibraryRecentList } from '../../../src/client/components/library/LibraryRecentList.tsx'
import { LIBRARY_DEFAULTS } from '../../../src/library-preferences.ts'
import type { HistoryEntry } from '../../../src/client/reader/reading-history.ts'
import { en } from '../../../src/client/locales.ts'
import { makeTranslate } from '../helpers/mock-translate.ts'

afterEach(cleanup)

const attachmentRef = 'zotero://user/0/attachment/ATTACH01?server=server-1'
const itemRef = 'zotero://user/0/item/ITEM00001?server=server-1'
const entry: HistoryEntry = {
  attachmentRef,
  itemRef,
  fingerprint: 'fingerprint-1',
  pageIndex: 2,
  pageOffset: 0.25,
  zoom: 1,
  fitMode: 'width',
  rotation: 0,
  panels: { outline: true, info: false },
  readingSeconds: 60,
  lastVisitedAt: Date.now(),
  format: 'pdf',
}

function mount(
  options: {
    readonly entries?: readonly HistoryEntry[]
    readonly readTitle?: (ref: string, signal: AbortSignal) => Promise<string | undefined>
    readonly query?: string
    readonly selectedRef?: string
  } = {},
) {
  const visits = {
    ...createSnapshotStore(options.entries ?? [entry]),
    rememberTitles: vi.fn(),
  }
  const selectItem = vi.fn()
  const view = render(
    <LibraryPreferencesContext.Provider value={{ preferences: LIBRARY_DEFAULTS }}>
      <LibraryRecentList
        t={makeTranslate(en)}
        visits={visits}
        library={{ type: 'user', id: 0 }}
        serverId="server-1"
        query={options.query}
        selectedRef={options.selectedRef}
        selectItem={selectItem}
        readTitle={options.readTitle}
      />
    </LibraryPreferencesContext.Provider>,
  )
  return { ...view, selectItem, visits }
}

it('filters visits by library, instance, and query, then toggles selection by visit identity', () => {
  const { selectItem } = mount({
    entries: [
      { ...entry, title: 'A paper PDF' },
      {
        ...entry,
        attachmentRef: 'zotero://user/0/attachment/OTHER001?server=server-2',
        title: 'A paper on another instance',
      },
      {
        ...entry,
        attachmentRef: 'zotero://user/0/attachment/GROUP001?server=server-1',
        title: 'A group paper',
      },
    ],
    query: 'paper pdf',
  })

  const row = screen.getByRole('button', { name: /A paper PDF/ })
  expect(row.textContent).toContain('PDF')
  expect(row.textContent).toContain('3')
  expect(screen.queryByText('A paper on another instance')).toBeNull()
  expect(screen.queryByText('A group paper')).toBeNull()
  fireEvent.click(row)
  expect(selectItem).toHaveBeenNthCalledWith(1, itemRef)
  fireEvent.click(row)
  expect(selectItem).toHaveBeenNthCalledWith(2, undefined)
})

it('backfills a legacy visit title and remembers the resolved parent title', async () => {
  const readTitle = vi.fn(async () => 'Resolved paper title')
  const { visits } = mount({
    entries: [{ ...entry, itemTitle: undefined, title: undefined }],
    readTitle,
  })

  expect(await screen.findByText('Resolved paper title')).toBeTruthy()
  expect(readTitle).toHaveBeenCalledExactlyOnceWith(itemRef, expect.any(AbortSignal))
  expect(visits.rememberTitles).toHaveBeenCalledExactlyOnceWith(
    new Map([[attachmentRef, 'Resolved paper title']]),
  )
})

it('falls back to the reference when a title backfill fails and hides rows excluded by the query', async () => {
  const readTitle = vi.fn(async () => {
    throw new Error('Title lookup unavailable.')
  })
  mount({
    entries: [{ ...entry, itemTitle: undefined, title: undefined }],
    readTitle,
    query: 'missing',
  })

  expect(screen.getByText(en.libraryEmptyList)).toBeTruthy()
  await act(async () => {})
  expect(readTitle).not.toHaveBeenCalled()
})

it('keeps a standalone attachment reference when title lookup has no result', async () => {
  const readTitle = vi.fn(async () => undefined)
  mount({
    entries: [{ ...entry, itemRef: undefined, itemTitle: undefined, title: undefined }],
    readTitle,
  })

  expect(await screen.findByText(attachmentRef)).toBeTruthy()
  expect(readTitle).toHaveBeenCalledExactlyOnceWith(attachmentRef, expect.any(AbortSignal))
})
