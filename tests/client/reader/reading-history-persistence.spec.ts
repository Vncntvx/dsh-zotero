// @vitest-environment jsdom
/**
 * Reading-history persistence states: empty, stored, corrupt, unavailable,
 * memory-only, plus the inert store and reset semantics.
 */
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import {
  createReadingHistory,
  emptyVisits,
  readingHistoryNoticeKey,
  readingHistoryPersistenceOf,
  READING_HISTORY_KEY,
  type HistoryEntry,
} from '../../../src/client/reader/reading-history.ts'

const REF = 'zotero://user/0/attachment/ABCD1234?server=instance-a'
const entry = {
  fingerprint: 'document-a',
  attachmentRef: REF,
  format: 'pdf',
  pageIndex: 4,
  pageOffset: 0.3,
  zoom: 1.5,
  fitMode: 'free',
  rotation: 90,
  panels: { outline: true, info: false },
  readingSeconds: 18,
  lastVisitedAt: 1234,
} satisfies HistoryEntry

beforeEach(() => localStorage.clear())
afterEach(() => vi.restoreAllMocks())

it('reports a genuinely empty history as empty, not as a failure', () => {
  const history = createReadingHistory(() => ({ historyLimit: 2, persistReadingState: true }))

  history.refresh()

  expect(history.visits.getSnapshot()).toEqual([])
  expect(readingHistoryPersistenceOf(history.visits.getSnapshot())).toBe('empty')
  expect(readingHistoryNoticeKey('empty')).toBeUndefined()
})

it('reports stored history after a successful save', () => {
  const history = createReadingHistory(() => ({ historyLimit: 2, persistReadingState: true }))

  history.save(entry)

  expect(readingHistoryPersistenceOf(history.visits.getSnapshot())).toBe('stored')
  expect(readingHistoryNoticeKey('stored')).toBeUndefined()
})

it('reports a malformed record as corrupt instead of empty history', () => {
  localStorage.setItem(READING_HISTORY_KEY, '{')
  const history = createReadingHistory(() => ({ historyLimit: 2, persistReadingState: true }))

  history.refresh()

  expect(history.visits.getSnapshot()).toEqual([])
  expect(readingHistoryPersistenceOf(history.visits.getSnapshot())).toBe('corrupt')
  expect(readingHistoryNoticeKey('corrupt')).toBe('historyCorruptNotice')
})

it('reports a record with no valid visit as corrupt instead of empty history', () => {
  localStorage.setItem(READING_HISTORY_KEY, JSON.stringify([{ ...entry, pageOffset: 2 }]))
  const history = createReadingHistory(() => ({ historyLimit: 2, persistReadingState: true }))

  history.refresh()

  expect(history.visits.getSnapshot()).toEqual([])
  expect(readingHistoryPersistenceOf(history.visits.getSnapshot())).toBe('corrupt')
})

it('reports unavailable when storage denies reads', () => {
  vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
    throw new Error('Storage unavailable')
  })
  const history = createReadingHistory(() => ({ historyLimit: 2, persistReadingState: true }))

  history.refresh()

  expect(history.visits.getSnapshot()).toEqual([])
  expect(readingHistoryPersistenceOf(history.visits.getSnapshot())).toBe('unavailable')
  expect(readingHistoryNoticeKey('unavailable')).toBe('historyUnavailableNotice')
})

it('reports memory-only history while keeping the visit when a write fails', () => {
  vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
    throw new Error('Storage unavailable')
  })
  const history = createReadingHistory(() => ({ historyLimit: 2, persistReadingState: true }))

  history.save(entry)

  expect(history.visits.getSnapshot()).toEqual([entry])
  expect(history.restore(REF, entry.fingerprint)).toEqual(entry)
  expect(readingHistoryPersistenceOf(history.visits.getSnapshot())).toBe('memory')
  expect(readingHistoryNoticeKey('memory')).toBe('historyMemoryNotice')
})

it('reports empty rather than a storage failure when persistence is disabled', () => {
  const history = createReadingHistory(() => ({ historyLimit: 2, persistReadingState: false }))

  history.refresh()

  expect(history.visits.getSnapshot()).toEqual([])
  expect(readingHistoryPersistenceOf(history.visits.getSnapshot())).toBe('empty')
})

it.each([
  ['another instance', 'zotero://user/0/item/ABCD1234?server=instance-b'],
  ['another library', 'zotero://group/42/item/ABCD1234?server=instance-a'],
])('rejects a history entry whose parent ref belongs to %s', (_, foreignParent) => {
  const persist = vi.spyOn(Storage.prototype, 'setItem')
  localStorage.setItem(READING_HISTORY_KEY, JSON.stringify([{ ...entry, itemRef: foreignParent }]))
  const history = createReadingHistory(() => ({ historyLimit: 2, persistReadingState: true }))

  history.refresh()
  expect(history.visits.getSnapshot()).toEqual([])
  expect(history.restore(REF, entry.fingerprint)).toBeUndefined()
  persist.mockClear()
  history.save({ ...entry, itemRef: foreignParent })
  expect(persist).not.toHaveBeenCalled()
})

it('provides an inert store for surfaces mounted without reading history', () => {
  emptyVisits.rememberTitles?.(new Map([['zotero://user/0/attachment/ABCD1234', 'Paper']]))
  expect(() => emptyVisits.reset?.()).not.toThrow()
  expect(emptyVisits.getSnapshot()).toEqual([])
})

it('resets to an empty history when persistence is disabled', () => {
  const history = createReadingHistory(() => ({ historyLimit: 10, persistReadingState: false }))
  history.save(entry)
  history.reset()
  expect(history.visits.getSnapshot()).toEqual([])
  expect(readingHistoryPersistenceOf(history.visits.getSnapshot())).toBe('empty')
})

it('keeps the stored record when a reset removal is denied, so a retry can clear it', () => {
  localStorage.setItem(READING_HISTORY_KEY, '{not json')
  vi.spyOn(Storage.prototype, 'removeItem').mockImplementation(() => {
    throw new DOMException('Denied', 'SecurityError')
  })
  const history = createReadingHistory(() => ({ historyLimit: 10, persistReadingState: true }))
  history.refresh()
  expect(readingHistoryPersistenceOf(history.visits.getSnapshot())).toBe('corrupt')
  history.reset()
  expect(readingHistoryPersistenceOf(history.visits.getSnapshot())).toBe('corrupt')
})

it('ignores an empty title backfill', () => {
  const history = createReadingHistory(() => ({ historyLimit: 10, persistReadingState: true }))
  history.save(entry)
  const before = history.visits.getSnapshot()
  history.rememberTitles(new Map())
  expect(history.visits.getSnapshot()).toBe(before)
})
