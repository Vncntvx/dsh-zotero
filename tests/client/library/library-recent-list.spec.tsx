// @vitest-environment jsdom
import { createSnapshotStore } from '@deepseek-ai/dsh-client-store'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { deferred } from '../../helpers/sync.ts'
import { LibraryPreferencesContext } from '../../../src/client/library-preferences.tsx'
import { LibraryRecentList } from '../../../src/client/components/library/LibraryRecentList.tsx'
import { LIBRARY_DEFAULTS } from '../../../src/library-preferences.ts'
import {
  createReadingHistory,
  READING_HISTORY_KEY,
  type HistoryEntry,
  type ReadingVisits,
} from '../../../src/client/reader/reading-history.ts'
import { en } from '../../../src/client/locales.ts'
import { makeTranslate } from '../helpers/mock-translate.ts'

beforeEach(() => localStorage.clear())
afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

const attachmentRef = 'zotero://user/0/attachment/ATTACH01?server=server-1'
const itemRef = 'zotero://user/0/item/ITEM00001?server=server-1'
const historyVisits = (history: ReturnType<typeof createReadingHistory>) => ({
  ...history.visits,
  reset: () => history.reset(),
})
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
    readonly visits?: ReadingVisits
    readonly density?: 'compact' | 'comfortable'
    readonly titleLines?: 1 | 2
  } = {},
) {
  const visits = options.visits ?? {
    ...createSnapshotStore(options.entries ?? [entry]),
    rememberTitles: vi.fn(),
    persistenceOf: (snapshot: readonly HistoryEntry[]) =>
      snapshot.length === 0 ? ('empty' as const) : ('stored' as const),
  }
  const selectItem = vi.fn()
  const view = render(
    <LibraryPreferencesContext.Provider
      value={{
        preferences: {
          ...LIBRARY_DEFAULTS,
          ...(options.titleLines === undefined ? {} : { titleLines: options.titleLines }),
          ...(options.density === undefined ? {} : { listDensity: options.density }),
        },
      }}
    >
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

it('backfills a visit title and remembers the resolved parent title', async () => {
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

it('shows the empty list, not a notice, for a genuinely empty stored history', () => {
  const history = createReadingHistory(() => ({ historyLimit: 10, persistReadingState: true }))
  history.refresh()
  mount({ visits: history.visits })

  expect(screen.getByText(en.libraryEmptyList)).toBeTruthy()
  expect(screen.queryByRole('status')).toBeNull()
})

it('reports a corrupt stored history instead of an empty recent scope', () => {
  localStorage.setItem(READING_HISTORY_KEY, '{')
  const history = createReadingHistory(() => ({ historyLimit: 10, persistReadingState: true }))
  history.refresh()
  mount({ visits: history.visits })

  expect(screen.getByRole('alert').textContent).toContain(en.historyCorruptNotice)
  expect(screen.queryByText(en.libraryEmptyList)).toBeNull()
})

it('offers a reset for a stored visit with no format instead of showing a guessed PDF', () => {
  const { format: _format, ...legacy } = entry
  localStorage.setItem(READING_HISTORY_KEY, JSON.stringify([legacy]))
  const history = createReadingHistory(() => ({ historyLimit: 10, persistReadingState: true }))
  history.refresh()
  mount({ visits: historyVisits(history) })

  expect(screen.queryByText('PDF')).toBeNull()
  fireEvent.click(screen.getByRole('button', { name: en.libraryRecentReset }))
  expect(localStorage.getItem(READING_HISTORY_KEY)).toBe('[]')
  expect(screen.queryByRole('alert')).toBeNull()
  expect(screen.getByText(en.libraryEmptyList)).toBeTruthy()
})

it('reports unavailable storage instead of an empty recent scope', () => {
  vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
    throw new Error('Storage unavailable')
  })
  const history = createReadingHistory(() => ({ historyLimit: 10, persistReadingState: true }))
  history.refresh()
  mount({ visits: history.visits })

  expect(screen.getByRole('status').textContent).toBe(en.historyUnavailableNotice)
  expect(screen.queryByText(en.libraryEmptyList)).toBeNull()
})

it('reports memory-only history while still listing its visits', () => {
  vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
    throw new Error('Storage unavailable')
  })
  const history = createReadingHistory(() => ({ historyLimit: 10, persistReadingState: true }))
  history.save({ ...entry, itemRef: 'zotero://user/0/item/ITEM0001?server=server-1' })
  mount({ visits: history.visits })

  expect(screen.getByRole('status').textContent).toBe(en.historyMemoryNotice)
  expect(screen.getByText('PDF')).toBeTruthy()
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

it('renders compact single-line titles for a narrow recent scope', () => {
  const { container } = mount({ density: 'compact', titleLines: 1 })
  const title = container.querySelector('[title]')
  expect(title?.getAttribute('title')).toBeTruthy()
  expect(title?.className.split(' ').length).toBeGreaterThan(1)
})

it('drops a title lookup that settles after the list unmounts', async () => {
  const pending = deferred<string | undefined>()
  const visits = {
    ...createSnapshotStore([{ ...entry, itemTitle: undefined }]),
    rememberTitles: vi.fn(),
    persistenceOf: () => 'stored' as const,
  }
  const { unmount } = mount({ visits, readTitle: () => pending.promise })
  unmount()
  pending.resolve('Late title')
  await Promise.resolve()
  expect(visits.rememberTitles).not.toHaveBeenCalled()
})
