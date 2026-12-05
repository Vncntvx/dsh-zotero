import type { ResolvedReaderConfig } from '../../reader/config.ts'
import { createSnapshotStore, type SnapshotStore } from '@deepseek-ai/dsh-client-store'
import type { ReaderPanelLayout, ReadingState } from '../../reader/reading-state.ts'
import { refFieldsOf } from '../../ref-grammar.ts'
import { READER_PANEL_MAX_WIDTH, READER_PANEL_MIN_WIDTH } from './layout.ts'

export const READING_HISTORY_KEY = 'dsh-zotero:reader:history:v1'
const MAX_READING_HISTORY_CHARS = 1_000_000
export const READING_POSITION_SAVE_MS = 2_000

export interface HistoryEntry extends ReadingState {
  readonly fingerprint: string
  /** Scroll progress for a continuous document. */
  readonly textPosition?: number
  /** The format the visit was read in; absent on visits stored before it was kept. */
  readonly format?: 'pdf' | 'html' | 'markdown' | 'text'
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
}
const noVisits: readonly HistoryEntry[] = []
export const emptyVisits: ReadingVisits = {
  getSnapshot: () => noVisits,
  subscribe: () => () => {},
  rememberTitles: () => {},
}

const READING_FORMATS = {
  pdf: { contentType: 'application/pdf', badge: 'PDF' },
  html: { contentType: 'text/html', badge: 'HTML' },
  markdown: { contentType: 'text/markdown', badge: 'MD' },
  text: { contentType: 'text/plain', badge: 'TXT' },
} as const

/**
 * Format, content type, and badge for a recent-reading surface. Visits stored
 * before `format` existed infer PDF from an absent text position; a present
 * text position leaves the format unknown.
 */
export function readingFormatOf(entry: HistoryEntry) {
  const format = entry.format ?? (entry.textPosition === undefined ? 'pdf' : undefined)
  return format === undefined ? undefined : READING_FORMATS[format]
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
    (value.format === undefined ||
      value.format === 'pdf' ||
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
  let stored: readonly HistoryEntry[] | undefined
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
  function read() {
    try {
      const raw = globalThis.localStorage.getItem(READING_HISTORY_KEY) ?? '[]'
      if (raw.length > MAX_READING_HISTORY_CHARS) return []
      const stored: unknown = JSON.parse(raw)
      if (Array.isArray(stored)) return stored.filter(isHistoryEntry)
    } catch {
      // Private browsing and restricted profiles can keep state in this client session.
    }
    return []
  }
  function storedSnapshot() {
    return (stored ??= read())
  }
  function recent() {
    const { persistReadingState, historyLimit } = config()
    if (!persistReadingState) return []
    const entries = new Map<string, HistoryEntry>()
    for (const point of [...(memory ?? []), ...storedSnapshot()]) {
      const previous = entries.get(point.attachmentRef)
      if (!previous || point.lastVisitedAt > previous.lastVisitedAt)
        entries.set(point.attachmentRef, point)
    }
    return [...entries.values()]
      .sort((left, right) => right.lastVisitedAt - left.lastVisitedAt)
      .slice(0, historyLimit)
  }
  function persist(entries: readonly HistoryEntry[]) {
    const result = serialize(entries)
    try {
      globalThis.localStorage.setItem(READING_HISTORY_KEY, result.value)
      stored = result.entries
      memory = undefined
    } catch {
      memory = result.entries
    }
    visits.set(result.entries)
  }
  return {
    visits,
    refresh() {
      stored = undefined
      visits.set(recent())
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
