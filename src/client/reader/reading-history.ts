import type { ReaderPanelLayout, ReadingState, ResolvedReaderConfig } from '../../contract.ts'
import { createSnapshotStore, type SnapshotStore } from '@deepseek-ai/dsh-client-store'
import { refFieldsOf } from '../../ref-grammar.ts'
import { READER_PANEL_MAX_WIDTH, READER_PANEL_MIN_WIDTH } from './layout.ts'

export const READING_HISTORY_KEY = 'dsh-zotero:reader:history:v1'
const MAX_READING_HISTORY_CHARS = 1_000_000
export const READING_POSITION_SAVE_MS = 2_000

/** How the published reading-history snapshot relates to browser storage. */
export type ReadingHistoryPersistence = 'empty' | 'stored' | 'memory' | 'unavailable' | 'corrupt'

/**
 * The locale keys for the inline persisted-state notice. The reader and the
 * library panel each render one in their own namespace, so the key travels and
 * each surface translates it.
 */
export type ReadingHistoryNoticeKey =
  'historyMemoryNotice' | 'historyUnavailableNotice' | 'historyCorruptNotice'

/** The locale key of the inline persisted-state notice a reading surface shows, if any. */
export function readingHistoryNoticeKey(
  persistence: ReadingHistoryPersistence,
): ReadingHistoryNoticeKey | undefined {
  switch (persistence) {
    case 'memory':
      return 'historyMemoryNotice'
    case 'unavailable':
      return 'historyUnavailableNotice'
    case 'corrupt':
      return 'historyCorruptNotice'
    default:
      return undefined
  }
}

export interface HistoryEntry extends ReadingState {
  readonly fingerprint: string
  /** Scroll progress for a continuous document. */
  readonly textPosition?: number
  /** The format the visit was read in. */
  readonly format: 'pdf' | 'html' | 'markdown' | 'text'
  readonly itemRef?: string
  readonly title?: string
  /** The parent item's title; `title` may be the attachment filename. */
  readonly itemTitle?: string
}

export type ReadingVisits = Pick<
  SnapshotStore<readonly HistoryEntry[]>,
  'getSnapshot' | 'subscribe'
> & {
  /** Backfill a parent item's title on its stored visit without reordering it. */
  readonly rememberTitles?: (titles: ReadonlyMap<string, string>) => void
  /** Forget a persisted history this client cannot read, after the user asks. */
  readonly reset?: () => void
  /** The persistence state that produced this snapshot. */
  readonly persistenceOf: (snapshot: readonly HistoryEntry[]) => ReadingHistoryPersistence
}
const noVisits: readonly HistoryEntry[] = []
export const emptyVisits: ReadingVisits = {
  getSnapshot: () => noVisits,
  subscribe: () => () => {},
  rememberTitles: () => {},
  reset: () => {},
  persistenceOf: (snapshot) => (snapshot.length === 0 ? 'empty' : 'stored'),
}

const READING_FORMATS = {
  pdf: { contentType: 'application/pdf', badge: 'PDF' },
  html: { contentType: 'text/html', badge: 'HTML' },
  markdown: { contentType: 'text/markdown', badge: 'MD' },
  text: { contentType: 'text/plain', badge: 'TXT' },
} as const

/** Whether a stored record names a format this client can render. */
function hasReadingFormat(entry: unknown): boolean {
  if (typeof entry !== 'object' || entry === null || !('format' in entry)) return false
  const { format } = entry as { format?: unknown }
  return typeof format === 'string' && Object.hasOwn(READING_FORMATS, format)
}

/** A record that claims to be a visit but cannot name how it was read. */
function hasUnsupportedFormat(entry: unknown): boolean {
  return (
    typeof entry === 'object' &&
    entry !== null &&
    'attachmentRef' in entry &&
    !hasReadingFormat(entry)
  )
}

/** Format, content type, and badge for a recent-reading surface. */
export function readingFormatOf(entry: HistoryEntry) {
  return READING_FORMATS[entry.format]
}

export function sameReadingLibrary(left: string, right: string): boolean {
  const a = refFieldsOf(left)
  const b = refFieldsOf(right)
  return (
    a !== undefined &&
    b !== undefined &&
    a.serverId !== undefined &&
    a.serverId === b.serverId &&
    a.libraryType === b.libraryType &&
    a.libraryId === b.libraryId
  )
}

function isPanelLayout(layout: unknown): boolean {
  if (layout === undefined) return true
  if (layout === null || typeof layout !== 'object') return false
  const { pinned, width, x, y } = layout as ReaderPanelLayout
  return (
    (pinned === undefined || typeof pinned === 'boolean') &&
    (width === undefined ||
      (Number.isFinite(width) &&
        width >= READER_PANEL_MIN_WIDTH &&
        width <= READER_PANEL_MAX_WIDTH)) &&
    [x, y].every(
      (offset) => offset === undefined || (Number.isFinite(offset) && offset >= 0 && offset <= 1),
    )
  )
}

function isHistoryEntry(entry: unknown): entry is HistoryEntry {
  if (typeof entry !== 'object' || entry === null) return false
  const value = entry as Partial<HistoryEntry>
  return (
    typeof value.attachmentRef === 'string' &&
    refFieldsOf(value.attachmentRef)?.kind === 'attachment' &&
    refFieldsOf(value.attachmentRef)?.serverId !== undefined &&
    (value.itemRef === undefined ||
      (typeof value.itemRef === 'string' &&
        refFieldsOf(value.itemRef)?.kind === 'item' &&
        sameReadingLibrary(value.attachmentRef, value.itemRef))) &&
    (value.title === undefined || (typeof value.title === 'string' && value.title.length <= 500)) &&
    (value.itemTitle === undefined ||
      (typeof value.itemTitle === 'string' && value.itemTitle.length <= 500)) &&
    typeof value.fingerprint === 'string' &&
    value.fingerprint.length <= 128 &&
    (value.textPosition === undefined ||
      (typeof value.textPosition === 'number' &&
        value.textPosition >= 0 &&
        value.textPosition <= 1)) &&
    (value.format === 'pdf' ||
      value.format === 'html' ||
      value.format === 'markdown' ||
      value.format === 'text') &&
    typeof value.pageIndex === 'number' &&
    Number.isSafeInteger(value.pageIndex) &&
    value.pageIndex >= 0 &&
    typeof value.pageOffset === 'number' &&
    value.pageOffset >= 0 &&
    value.pageOffset <= 1 &&
    typeof value.zoom === 'number' &&
    Number.isFinite(value.zoom) &&
    value.zoom > 0 &&
    value.zoom <= 10 &&
    (value.fitMode === 'free' || value.fitMode === 'width' || value.fitMode === 'page') &&
    (value.rotation === 0 ||
      value.rotation === 90 ||
      value.rotation === 180 ||
      value.rotation === 270) &&
    typeof value.panels?.outline === 'boolean' &&
    typeof value.panels.info === 'boolean' &&
    isPanelLayout(value.panels.outlineLayout) &&
    isPanelLayout(value.panels.infoLayout) &&
    (value.panels.infoTab === undefined ||
      value.panels.infoTab === 'annotations' ||
      value.panels.infoTab === 'details' ||
      value.panels.infoTab === 'recent') &&
    typeof value.readingSeconds === 'number' &&
    Number.isFinite(value.readingSeconds) &&
    value.readingSeconds >= 0 &&
    typeof value.lastVisitedAt === 'number' &&
    Number.isFinite(value.lastVisitedAt) &&
    value.lastVisitedAt >= 0 &&
    value.lastVisitedAt <= 8.64e15
  )
}

export function createReadingHistory(
  config: () => Pick<ResolvedReaderConfig, 'historyLimit' | 'persistReadingState'>,
  visits = createSnapshotStore<readonly HistoryEntry[]>([]),
) {
  const persistenceOfSnapshot = new WeakMap<readonly HistoryEntry[], ReadingHistoryPersistence>()
  let stored:
    { entries: readonly HistoryEntry[]; persistence: ReadingHistoryPersistence } | undefined
  let memory: readonly HistoryEntry[] | undefined
  function serialize(entries: readonly HistoryEntry[]) {
    const bounded: HistoryEntry[] = []
    const records: string[] = []
    let length = 2
    for (const entry of entries) {
      const point = {
        ...entry,
        sectionPath: entry.sectionPath?.slice(0, 32).map((part) => part.slice(0, 500)),
      }
      const record = JSON.stringify(point)
      length += record.length + Number(records.length > 0)
      if (length > MAX_READING_HISTORY_CHARS) break
      bounded.push(point)
      records.push(record)
    }
    return { entries: bounded, value: `[${records.join(',')}]` }
  }
  function read(): { entries: readonly HistoryEntry[]; persistence: ReadingHistoryPersistence } {
    let raw: string | null
    try {
      raw = globalThis.localStorage.getItem(READING_HISTORY_KEY)
    } catch {
      // Private browsing and restricted profiles keep state in this client session.
      return { entries: [], persistence: 'unavailable' }
    }
    if (raw === null) return { entries: [], persistence: 'empty' }
    if (raw.length > MAX_READING_HISTORY_CHARS) return { entries: [], persistence: 'corrupt' }
    let parsed: unknown
    try {
      parsed = JSON.parse(raw)
    } catch {
      return { entries: [], persistence: 'corrupt' }
    }
    if (!Array.isArray(parsed)) return { entries: [], persistence: 'corrupt' }
    // Records from before `format` was required cannot be rendered safely, so
    // the stored history is reported as corrupt.
    if (parsed.some(hasUnsupportedFormat)) return { entries: [], persistence: 'corrupt' }
    const entries = parsed.filter(isHistoryEntry)
    if (entries.length === 0 && parsed.length > 0) return { entries: [], persistence: 'corrupt' }
    return { entries, persistence: entries.length === 0 ? 'empty' : 'stored' }
  }
  function storedSnapshot() {
    return (stored ??= read())
  }
  function recent() {
    const { persistReadingState, historyLimit } = config()
    if (!persistReadingState) return []
    const entries = new Map<string, HistoryEntry>()
    for (const point of [...(memory ?? []), ...storedSnapshot().entries]) {
      const previous = entries.get(point.attachmentRef)
      if (!previous || point.lastVisitedAt > previous.lastVisitedAt)
        entries.set(point.attachmentRef, point)
    }
    return [...entries.values()]
      .sort((left, right) => right.lastVisitedAt - left.lastVisitedAt)
      .slice(0, historyLimit)
  }
  function persistence() {
    if (!config().persistReadingState) return 'empty' as const
    const readState = storedSnapshot().persistence
    if (readState === 'unavailable' || readState === 'corrupt') return readState
    return memory === undefined ? readState : ('memory' as const)
  }
  function publish(entries: readonly HistoryEntry[], persistence: ReadingHistoryPersistence) {
    persistenceOfSnapshot.set(entries, persistence)
    visits.set(entries)
  }
  function persist(entries: readonly HistoryEntry[]) {
    const result = serialize(entries)
    // An unreadable stored record survives until reset; new visits stay in memory.
    if (storedSnapshot().persistence === 'corrupt') {
      memory = result.entries
      publish(result.entries, 'corrupt')
      return
    }
    let persistence: ReadingHistoryPersistence
    try {
      globalThis.localStorage.setItem(READING_HISTORY_KEY, result.value)
      stored = {
        entries: result.entries,
        persistence: result.entries.length === 0 ? 'empty' : 'stored',
      }
      memory = undefined
      persistence = stored.persistence
    } catch {
      memory = result.entries
      persistence = 'memory'
    }
    publish(result.entries, persistence)
  }
  const persistenceOf = (snapshot: readonly HistoryEntry[]) =>
    persistenceOfSnapshot.get(snapshot) ?? (snapshot.length === 0 ? 'empty' : 'stored')
  const ownedVisits: ReadingVisits = {
    getSnapshot: visits.getSnapshot,
    subscribe: visits.subscribe,
    persistenceOf,
  }
  return {
    visits: ownedVisits,
    persistenceOf,
    refresh() {
      stored = undefined
      const entries = recent()
      publish(entries, persistence())
    },
    reset() {
      if (!config().persistReadingState) {
        publish([], 'empty')
        return
      }
      try {
        globalThis.localStorage.removeItem(READING_HISTORY_KEY)
      } catch {
        // A denied removal leaves the unreadable record and the prompt intact.
      }
      stored = undefined
      persist(recent())
    },
    rememberTitles(titles: ReadonlyMap<string, string>) {
      if (titles.size === 0) return
      const entries = recent()
      let changed = false
      const next = entries.map((entry) => {
        const itemTitle = titles.get(entry.attachmentRef)
        if (itemTitle === undefined || itemTitle === entry.itemTitle) return entry
        changed = true
        return { ...entry, itemTitle: itemTitle.slice(0, 500) }
      })
      if (changed) persist(next)
    },
    restore(ref: string, fingerprint: string) {
      if (!config().persistReadingState || !fingerprint) return undefined
      return recent().find(
        (entry) => entry.attachmentRef === ref && entry.fingerprint === fingerprint,
      )
    },
    save(entry: HistoryEntry) {
      const { persistReadingState } = config()
      if (
        !persistReadingState ||
        !isHistoryEntry(entry) ||
        !entry.fingerprint ||
        refFieldsOf(entry.attachmentRef)?.serverId === undefined ||
        (entry.itemRef !== undefined && !sameReadingLibrary(entry.attachmentRef, entry.itemRef))
      )
        return
      memory = [entry, ...(memory ?? [])]
      persist(recent())
    },
  }
}
