// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import {
  createReadingHistory,
  readingHistoryNoticeKey,
  readingHistoryPersistenceOf,
  READING_HISTORY_KEY,
  type HistoryEntry,
} from '../../../src/client/reader/reading-history.ts'

const REF = 'zotero://user/0/attachment/ABCD1234?server=instance-a'
const OTHER_REF = 'zotero://user/0/attachment/ABCD1234?server=instance-b'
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

it('restores the persisted page, scale, rotation and panels only for the same copy of a PDF', () => {
  const config = () => ({ historyLimit: 10, persistReadingState: true })
  createReadingHistory(config).save(entry)
  const reloaded = createReadingHistory(config)

  expect(reloaded.restore(REF, entry.fingerprint)).toEqual(entry)
  expect(reloaded.restore(REF, 'replacement')).toBeUndefined()
  expect(reloaded.restore(OTHER_REF, entry.fingerprint)).toBeUndefined()
  expect(reloaded.restore(REF, '')).toBeUndefined()
})

it('persists valid fit scales below ten percent and bounds section titles in stored history', () => {
  const config = () => ({ historyLimit: 10, persistReadingState: true })
  const history = createReadingHistory(config)
  const fitted = {
    ...entry,
    zoom: 0.025,
    fitMode: 'width' as const,
    sectionPath: ['x'.repeat(20_000)],
  }
  history.save(fitted)

  expect(createReadingHistory(config).restore(REF, fitted.fingerprint)).toMatchObject({
    zoom: 0.025,
    fitMode: 'width',
    sectionPath: ['x'.repeat(500)],
  })
  expect(localStorage.getItem(READING_HISTORY_KEY)!.length).toBeLessThan(1_000_000)
})

it('backfills a parent item title without reordering the stored visit', () => {
  const config = () => ({ historyLimit: 10, persistReadingState: true })
  const history = createReadingHistory(config)
  history.save({ ...entry, title: '2016_Liu et al.pdf' })

  history.rememberTitles(new Map([[REF, 'A bayesian risk assessment model']]))

  expect(history.visits.getSnapshot()).toEqual([
    { ...entry, title: '2016_Liu et al.pdf', itemTitle: 'A bayesian risk assessment model' },
  ])
  const reloaded = createReadingHistory(config)
  reloaded.refresh()
  expect(reloaded.visits.getSnapshot()[0]?.itemTitle).toBe('A bayesian risk assessment model')
})

it('publishes a single bounded snapshot to subscribers for saves and title backfills', () => {
  const history = createReadingHistory(() => ({ historyLimit: 1, persistReadingState: true }))
  const notify = vi.fn()
  history.visits.subscribe(notify)

  history.save({ ...entry, sectionPath: ['x'.repeat(20_000)] })
  expect(notify).toHaveBeenCalledOnce()
  expect(history.visits.getSnapshot()[0]?.sectionPath).toEqual(['x'.repeat(500)])
  notify.mockClear()
  history.rememberTitles(new Map([[REF, 'Title']]))
  expect(notify).toHaveBeenCalledOnce()
  expect(history.visits.getSnapshot()[0]?.itemTitle).toBe('Title')
})

it('keeps the newest attachment in the configured history window', () => {
  const config = () => ({ historyLimit: 1, persistReadingState: true })
  const history = createReadingHistory(config)
  history.save(entry)
  const newer = { ...entry, attachmentRef: OTHER_REF, lastVisitedAt: 1235 }
  history.save(newer)

  expect(createReadingHistory(config).restore(OTHER_REF, entry.fingerprint)).toEqual(newer)
  expect(history.restore(REF, entry.fingerprint)).toBeUndefined()
})

it('publishes recent visits in bounded order, preferring the latest save on timestamp ties', () => {
  const history = createReadingHistory(() => ({ historyLimit: 2, persistReadingState: true }))
  const other = { ...entry, attachmentRef: OTHER_REF }
  history.save(entry)
  history.save(other)
  const revisited = { ...entry, pageIndex: 5 }
  history.save(revisited)
  history.save({ ...entry, lastVisitedAt: 1233 })

  expect(history.visits.getSnapshot()).toEqual([revisited, other])
})

it('drops persisted visits when storage is cleared in another window', () => {
  const history = createReadingHistory(() => ({ historyLimit: 2, persistReadingState: true }))
  history.save(entry)
  localStorage.clear()
  history.refresh()

  expect(history.visits.getSnapshot()).toEqual([])
  expect(history.restore(REF, entry.fingerprint)).toBeUndefined()
})

it('keeps a session position in memory when browser storage is unavailable', () => {
  const unavailable = () => {
    throw new Error('Storage unavailable')
  }
  vi.spyOn(Storage.prototype, 'getItem').mockImplementation(unavailable)
  vi.spyOn(Storage.prototype, 'setItem').mockImplementation(unavailable)
  const history = createReadingHistory(() => ({ historyLimit: 2, persistReadingState: true }))

  history.save(entry)

  expect(history.restore(REF, entry.fingerprint)).toEqual(entry)
  expect(readingHistoryPersistenceOf(history.visits.getSnapshot())).toBe('memory')
  expect(readingHistoryNoticeKey('memory')).toBe('historyMemoryNotice')
})

it('ignores invalid persisted reading positions', () => {
  const invalid = { ...entry, pageOffset: 2 }
  vi.spyOn(Storage.prototype, 'getItem').mockReturnValue(JSON.stringify([invalid, null, entry]))
  const history = createReadingHistory(() => ({ historyLimit: 2, persistReadingState: true }))

  expect(history.restore(REF, entry.fingerprint)).toEqual(entry)
})

it('keeps a visit format only when it names a supported document format', () => {
  const history = createReadingHistory(() => ({ historyLimit: 2, persistReadingState: true }))

  history.save({ ...entry, format: 'markdown' })
  history.save({ ...entry, attachmentRef: OTHER_REF, format: 'docx' as never })

  expect(history.visits.getSnapshot()).toEqual([{ ...entry, format: 'markdown' }])
})

it.each([
  ['no format', undefined],
  ['an unsupported format', 'docx'],
])('reports a stored visit with %s as unsupported instead of guessing PDF', (_, format) => {
  const stored = { ...entry, format } as unknown as HistoryEntry
  localStorage.setItem(READING_HISTORY_KEY, JSON.stringify([stored]))
  const history = createReadingHistory(() => ({ historyLimit: 2, persistReadingState: true }))

  history.refresh()

  expect(history.visits.getSnapshot()).toEqual([])
  expect(readingHistoryPersistenceOf(history.visits.getSnapshot())).toBe('corrupt')
  expect(history.restore(REF, entry.fingerprint)).toBeUndefined()
})

it('keeps an unreadable stored record until the user resets it', () => {
  const { format: _format, ...legacy } = entry
  const raw = JSON.stringify([legacy])
  localStorage.setItem(READING_HISTORY_KEY, raw)
  const history = createReadingHistory(() => ({ historyLimit: 2, persistReadingState: true }))
  history.refresh()

  history.save({ ...entry, attachmentRef: OTHER_REF, format: 'markdown' })

  expect(localStorage.getItem(READING_HISTORY_KEY)).toBe(raw)
  expect(readingHistoryPersistenceOf(history.visits.getSnapshot())).toBe('corrupt')
  expect(history.visits.getSnapshot()).toMatchObject([{ attachmentRef: OTHER_REF }])

  history.reset()

  expect(readingHistoryPersistenceOf(history.visits.getSnapshot())).toBe('stored')
  expect(JSON.parse(localStorage.getItem(READING_HISTORY_KEY)!)).toMatchObject([
    { attachmentRef: OTHER_REF, format: 'markdown' },
  ])
})

it('reports corrupt without parsing a reading-history record above the storage size bound', () => {
  localStorage.setItem(READING_HISTORY_KEY, ' '.repeat(1_000_001))
  const parse = vi.spyOn(JSON, 'parse')
  const history = createReadingHistory(() => ({ historyLimit: 2, persistReadingState: true }))

  history.refresh()
  expect(history.visits.getSnapshot()).toEqual([])
  expect(readingHistoryPersistenceOf(history.visits.getSnapshot())).toBe('corrupt')
  expect(history.restore(REF, entry.fingerprint)).toBeUndefined()
  expect(parse).not.toHaveBeenCalled()
})

it('does not store an invalid history entry', () => {
  const persist = vi.spyOn(Storage.prototype, 'setItem')
  const history = createReadingHistory(() => ({ historyLimit: 2, persistReadingState: true }))

  history.save({ ...entry, title: 'x'.repeat(501) })

  expect(persist).not.toHaveBeenCalled()
  expect(history.visits.getSnapshot()).toEqual([])
})

it('restores independently saved panel positions, including the bounds of the Reader viewport', () => {
  const saved = {
    ...entry,
    itemRef: 'zotero://user/0/item/ABCD1234?server=instance-a',
    title: 'Study',
    fitMode: 'page',
    rotation: 270,
    panels: {
      outline: true,
      info: true,
      infoTab: 'details',
      outlineLayout: { pinned: false, width: 160, x: 0, y: 1 },
      infoLayout: { pinned: true, width: 560 },
    },
  } satisfies HistoryEntry
  const config = () => ({ historyLimit: 2, persistReadingState: true })
  createReadingHistory(config).save(saved)

  expect(createReadingHistory(config).restore(REF, entry.fingerprint)).toEqual(saved)
})

it.each([
  ['null layout', null],
  ['non-object layout', 'floating'],
  ['non-boolean pin', { pinned: 1 }],
  ['non-numeric width', { width: '300' }],
  ['too narrow', { width: 159 }],
  ['too wide', { width: 561 }],
  ['negative x', { x: -0.01 }],
  ['y outside the viewport', { y: 1.01 }],
  ['non-numeric offset', { y: '0.5' }],
])('ignores a saved entry with %s', (_, outlineLayout) => {
  localStorage.setItem(
    READING_HISTORY_KEY,
    JSON.stringify([{ ...entry, panels: { ...entry.panels, outlineLayout } }]),
  )
  const history = createReadingHistory(() => ({ historyLimit: 2, persistReadingState: true }))
  history.refresh()

  expect(history.visits.getSnapshot()).toEqual([])
})

it('ignores stored positions and makes no storage writes when persistence is disabled', () => {
  const persist = vi.spyOn(Storage.prototype, 'setItem')
  const history = createReadingHistory(() => ({ historyLimit: 2, persistReadingState: false }))

  history.save(entry)

  expect(history.restore(REF, entry.fingerprint)).toBeUndefined()
  expect(persist).not.toHaveBeenCalled()
})

it('does not persist or restore reading positions without a Zotero instance identity', () => {
  const persist = vi.spyOn(Storage.prototype, 'setItem')
  const history = createReadingHistory(() => ({ historyLimit: 2, persistReadingState: true }))
  const legacyRef = 'zotero://user/0/attachment/ABCD1234'

  history.save({ ...entry, attachmentRef: legacyRef })

  expect(persist).not.toHaveBeenCalled()
  expect(history.restore(legacyRef, entry.fingerprint)).toBeUndefined()
  localStorage.setItem(
    READING_HISTORY_KEY,
    JSON.stringify([{ ...entry, attachmentRef: legacyRef }]),
  )
  history.refresh()
  expect(history.visits.getSnapshot()).toEqual([])
})
