// @vitest-environment jsdom
import { act, cleanup, fireEvent, screen, within } from '@testing-library/react'
import { createSnapshotStore } from '@deepseek-ai/dsh-client-store'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import {
  createReadingHistory,
  READING_HISTORY_KEY,
  type HistoryEntry,
} from '../../../src/client/reader/reading-history.ts'
import { zh } from '../../../src/client/locales.ts'
import {
  mountPanel as mountHarness,
  ITEM_DETAIL,
  searchPage,
} from '../helpers/library-panel-harness.tsx'
import type { ZoteroLibraryPanelProps } from '../../../src/client/components/library/ZoteroLibraryPanel.tsx'
import type { ReadingVisits } from '../../../src/client/reader/reading-history.ts'

function mountPanel(
  overrides: Parameters<typeof mountHarness>[0],
  sessions: Parameters<typeof mountHarness>[1],
  surface: Partial<Omit<ZoteroLibraryPanelProps, 'readingVisits'>> & {
    readingVisits?:
      | ReadingVisits
      | (Pick<
          import('@deepseek-ai/dsh-client-store').SnapshotStore<readonly HistoryEntry[]>,
          'getSnapshot' | 'subscribe'
        > & { rememberTitles?: ReadingVisits['rememberTitles']; reset?: ReadingVisits['reset'] })
  } = {},
) {
  const supplied = surface.readingVisits
  const readingVisits =
    supplied && !('persistenceOf' in supplied)
      ? {
          ...supplied,
          persistenceOf: (snapshot: readonly HistoryEntry[]) =>
            snapshot.length === 0 ? ('empty' as const) : ('stored' as const),
        }
      : supplied
  return mountHarness(overrides, sessions, { ...surface, readingVisits })
}

// Clear the harness session key so each mount starts with the item list.
beforeEach(() => localStorage.clear())
afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

const DAY_MS = 86_400_000
const ITEM_REF = 'zotero://user/0/item/ITEM0001?server=S1'

/** One PDF visit in the personal library of the confirmed instance. */
function visit(overrides: Partial<HistoryEntry> = {}): HistoryEntry {
  return {
    attachmentRef: 'zotero://user/0/attachment/ATTAC001?server=S1',
    itemRef: ITEM_REF,
    fingerprint: 'copy-1',
    pageIndex: 2,
    pageOffset: 0,
    zoom: 1,
    fitMode: 'width',
    rotation: 0,
    panels: { outline: false, info: false },
    readingSeconds: 5,
    lastVisitedAt: Date.now() - 3 * DAY_MS,
    format: 'pdf',
    itemTitle: 'FlashAttention-2',
    ...overrides,
  }
}

it('keeps the read age out of the item rows', async () => {
  const readingVisits = createSnapshotStore<readonly HistoryEntry[]>([])
  const page = { ...searchPage(), items: [{ ...searchPage().items[0]!, ref: ITEM_REF }] }
  mountPanel({ search: vi.fn().mockResolvedValue({ ok: true, value: page }) }, undefined, {
    readingVisits,
  })
  const row = (await screen.findByText('FlashAttention-2')).closest('li')!
  act(() => readingVisits.set([visit()]))
  expect(row.querySelector('time')).toBeNull()
})

it('lists a visit under the recent scope with its page and age', async () => {
  const readingVisits = createSnapshotStore<readonly HistoryEntry[]>([visit()])
  const { face } = mountPanel({}, undefined, { readingVisits })
  await screen.findByText('FlashAttention-2')
  const searchCount = face.search.mock.calls.length
  fireEvent.click(screen.getByRole('button', { name: zh.libraryRecentRead }))
  const list = await screen.findByRole('region', { name: zh.libraryRecentRead })
  expect(within(list).getByText('FlashAttention-2')).toBeTruthy()
  expect(within(list).getByText('第 3 页')).toBeTruthy()
  expect(within(list).getByText('3 天前')).toBeTruthy()
  // The recent scope reads the local snapshot, so no library scan follows.
  expect(face.search).toHaveBeenCalledTimes(searchCount)
})

it('reports a corrupt stored history instead of an empty recent scope', async () => {
  localStorage.setItem(READING_HISTORY_KEY, '{')
  const history = createReadingHistory(() => ({ historyLimit: 10, persistReadingState: true }))
  history.refresh()
  mountPanel({}, undefined, { readingVisits: history.visits })
  await screen.findByText('FlashAttention-2')
  fireEvent.click(screen.getByRole('button', { name: zh.libraryRecentRead }))
  const list = await screen.findByRole('region', { name: zh.libraryRecentRead })
  expect(within(list).getByRole('alert').textContent).toContain(zh.historyCorruptNotice)
  expect(within(list).queryByText(zh.libraryEmptyList)).toBeNull()
})

it('leaves visits from another instance out of the recent scope', async () => {
  const readingVisits = createSnapshotStore<readonly HistoryEntry[]>([
    visit({
      attachmentRef: 'zotero://user/0/attachment/ATTAC002?server=S2',
      itemRef: 'zotero://user/0/item/ITEM0002?server=S2',
      itemTitle: 'Foreign instance',
    }),
  ])
  mountPanel({}, undefined, { readingVisits })
  await screen.findByText('FlashAttention-2')
  fireEvent.click(screen.getByRole('button', { name: zh.libraryRecentRead }))
  const list = await screen.findByRole('region', { name: zh.libraryRecentRead })
  expect(within(list).getByText(zh.libraryEmptyList)).toBeTruthy()
  expect(within(list).queryByText('Foreign instance')).toBeNull()
})

it('names a text visit by format and leaves the page off', async () => {
  const readingVisits = createSnapshotStore<readonly HistoryEntry[]>([
    visit({ format: 'markdown', textPosition: 0.4, pageIndex: 0 }),
  ])
  mountPanel({}, undefined, { readingVisits })
  await screen.findByText('FlashAttention-2')
  fireEvent.click(screen.getByRole('button', { name: zh.libraryRecentRead }))
  const list = await screen.findByRole('region', { name: zh.libraryRecentRead })
  expect(within(list).getByText('MD')).toBeTruthy()
  expect(within(list).queryByText('第 1 页')).toBeNull()
})

it('resolves a visit to its parent item title', async () => {
  const legacy = visit({ title: 'legacy-scan.pdf' })
  delete (legacy as { itemTitle?: string }).itemTitle
  const readingVisits = createSnapshotStore<readonly HistoryEntry[]>([legacy])
  const item = vi.fn(async () => ({ ok: true, value: ITEM_DETAIL }))
  mountPanel({ item }, undefined, { readingVisits })
  await screen.findByText('FlashAttention-2')
  fireEvent.click(screen.getByRole('button', { name: zh.libraryRecentRead }))
  const list = await screen.findByRole('region', { name: zh.libraryRecentRead })
  // The row resolves the parent title and keeps the document's badge and page.
  expect(await within(list).findByText('FlashAttention-2')).toBeTruthy()
  expect(within(list).queryByText('legacy-scan.pdf')).toBeNull()
  expect(item).toHaveBeenCalledWith({ ref: ITEM_REF, include: [] }, expect.anything())
  expect(within(list).getByText('PDF')).toBeTruthy()
  expect(within(list).getByText('第 3 页')).toBeTruthy()
})

it('persists backfilled titles on the visit so remounts do not reread the item', async () => {
  const legacy = visit()
  delete (legacy as { itemTitle?: string }).itemTitle
  const store = createSnapshotStore<readonly HistoryEntry[]>([legacy])
  const rememberTitles = vi.fn((titles: ReadonlyMap<string, string>) => {
    store.set(
      store.getSnapshot().map((entry) => {
        const itemTitle = titles.get(entry.attachmentRef)
        return itemTitle === undefined ? entry : { ...entry, itemTitle }
      }),
    )
  })
  const readingVisits = {
    getSnapshot: store.getSnapshot,
    subscribe: store.subscribe,
    rememberTitles,
    persistenceOf: () => 'stored' as const,
  }
  const item = vi.fn(async () => ({ ok: true as const, value: ITEM_DETAIL }))
  mountPanel({ item }, undefined, { readingVisits })
  await screen.findByText('FlashAttention-2')
  fireEvent.click(screen.getByRole('button', { name: zh.libraryRecentRead }))
  const list = await screen.findByRole('region', { name: zh.libraryRecentRead })
  expect(await within(list).findByText('FlashAttention-2')).toBeTruthy()
  expect(item).toHaveBeenCalledTimes(1)
  expect(rememberTitles).toHaveBeenCalledWith(new Map([[legacy.attachmentRef, ITEM_DETAIL.title]]))

  cleanup()
  mountPanel({ item }, undefined, { readingVisits })
  await screen.findByText('FlashAttention-2')
  fireEvent.click(screen.getByRole('button', { name: zh.libraryRecentRead }))
  await screen.findByRole('region', { name: zh.libraryRecentRead })
  expect(item).toHaveBeenCalledTimes(1)
})

it('selects one recent visit at a time even when visits share a parent item', async () => {
  const readingVisits = createSnapshotStore<readonly HistoryEntry[]>([
    visit(),
    visit({ attachmentRef: 'zotero://user/0/attachment/ATTAC003?server=S1', format: 'html' }),
  ])
  mountPanel({}, undefined, { readingVisits })
  await screen.findByText('FlashAttention-2')
  fireEvent.click(screen.getByRole('button', { name: zh.libraryRecentRead }))
  const list = await screen.findByRole('region', { name: zh.libraryRecentRead })
  const rows = () => within(list).getAllByRole('button')
  const selectedRows = () => rows().filter((row) => row.getAttribute('aria-current') === 'true')
  fireEvent.click(rows()[0]!)
  expect(selectedRows()).toHaveLength(1)
  fireEvent.click(rows()[1]!)
  expect(selectedRows()).toHaveLength(1)
  expect(selectedRows()[0]!.textContent).toContain('HTML')
})

it('narrows the recent rows by the toolbar query', async () => {
  const readingVisits = createSnapshotStore<readonly HistoryEntry[]>([
    visit(),
    visit({
      attachmentRef: 'zotero://user/0/attachment/ATTAC003?server=S1',
      itemRef: 'zotero://user/0/item/ITEM0003?server=S1',
      itemTitle: 'Tree of Thoughts',
    }),
  ])
  mountPanel({}, undefined, { readingVisits })
  await screen.findByText('FlashAttention-2')
  fireEvent.click(screen.getByRole('button', { name: zh.libraryRecentRead }))
  const list = await screen.findByRole('region', { name: zh.libraryRecentRead })
  expect(within(list).getByText('Tree of Thoughts')).toBeTruthy()
  fireEvent.change(screen.getByLabelText(zh.librarySearchPlaceholder), {
    target: { value: 'flash' },
  })
  expect(within(list).getByText('FlashAttention-2')).toBeTruthy()
  expect(within(list).queryByText('Tree of Thoughts')).toBeNull()
})
