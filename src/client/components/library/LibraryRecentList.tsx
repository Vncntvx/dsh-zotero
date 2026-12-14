/**
 * The library panel's recent scope: the browser's reading history for the
 * current library, newest first. Selecting a row passes its parent item (or a
 * standalone attachment) to the inspector. The rows come from the local
 * snapshot; the panel issues no wire listing for this scope.
 */

import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import clsx from 'clsx'
import type { TranslateNS } from '@deepseek-ai/dsh-client-ui-slots/client'
import { Button, relativeTime } from '@deepseek-ai/dsh-client-ui-primitives/client'
import type { SupportedLocalLibrary } from '../../../contract.ts'
import { refFieldsOf } from '../../../ref-grammar.ts'
import { useLibraryPreferences, useLibraryScroll } from '../../library-preferences.tsx'
import preferenceCss from '../../library-settings.module.css'
import { ContentButton } from '../ContentButton.tsx'
import noticeCss from '../notice.module.css'
import {
  emptyVisits,
  readingFormatOf,
  readingHistoryNoticeKey,
  readingHistoryPersistenceOf,
  type HistoryEntry,
  type ReadingVisits,
} from '../../reader/reading-history.ts'
import css from './library.module.css'
import inspector from '../inspector/inspector.module.css'

const AGO_KEYS = {
  minutes: 'parsedManagerAgoMinutes',
  hours: 'parsedManagerAgoHours',
  days: 'parsedManagerAgoDays',
  months: 'parsedManagerAgoMonths',
  years: 'parsedManagerAgoYears',
} as const

/** The title backfill limit and its batch size. */
const TITLE_BACKFILL_LIMIT = 24
const TITLE_BATCH_SIZE = 8

/**
 * Whether a stored visit belongs to the instance and library the panel lists.
 */
function inLibrary(
  entry: HistoryEntry,
  library: SupportedLocalLibrary,
  serverId: string | undefined,
): boolean {
  const fields = refFieldsOf(entry.attachmentRef)
  return (
    fields !== undefined &&
    fields.libraryType === library.type &&
    Number(fields.libraryId) === library.id &&
    (serverId === undefined || fields.serverId === serverId)
  )
}

interface LibraryRecentListProps {
  readonly t: TranslateNS<'zotero'>
  readonly visits?: ReadingVisits
  readonly library: SupportedLocalLibrary
  /** The confirmed instance; visits from other instances stay out of the list. */
  readonly serverId: string | undefined
  /** The toolbar query; it filters the rows by title. */
  readonly query?: string
  readonly selectedRef: string | undefined
  readonly selectItem: (ref: string | undefined) => void
  /** Resolve a visit's parent item title when the snapshot lacks it. */
  readonly readTitle?: (ref: string, signal: AbortSignal) => Promise<string | undefined>
}

export function LibraryRecentList({
  t,
  visits = emptyVisits,
  library,
  serverId,
  query = '',
  selectedRef,
  selectItem,
  readTitle,
}: LibraryRecentListProps) {
  const entries = useSyncExternalStore(visits.subscribe, visits.getSnapshot)
  const persistence = readingHistoryPersistenceOf(entries)
  const persistenceNoticeKey = readingHistoryNoticeKey(persistence)
  const { preferences } = useLibraryPreferences()
  const compact = preferences?.listDensity === 'compact'
  const [titles, setTitles] = useState<ReadonlyMap<string, string>>(() => new Map())
  // One paper read in several formats is several visits of the same item, so a
  // row's selection identity is the visit: picking one must not light up its
  // siblings. The inspector still receives the parent item ref.
  const [picked, setPicked] = useState<string>()
  const rows = useMemo(() => {
    const needle = query.trim().toLocaleLowerCase()
    return entries
      .filter((entry) => inLibrary(entry, library, serverId))
      .map((entry) => ({
        entry,
        ref: entry.itemRef ?? entry.attachmentRef,
        title:
          entry.itemTitle ?? titles.get(entry.attachmentRef) ?? entry.title ?? entry.attachmentRef,
      }))
      .filter(({ title }) => needle === '' || title.toLocaleLowerCase().includes(needle))
  }, [entries, library, serverId, query, titles])
  const unresolved = readTitle
    ? rows.filter(
        ({ entry }) =>
          entry.itemTitle === undefined &&
          titles.get(entry.attachmentRef) === undefined &&
          // Ask for the parent when the row knows one; for a standalone
          // attachment, ask only when the row would show a bare ref.
          (entry.itemRef !== undefined || entry.title === undefined),
      )
    : []
  const unresolvedKey = unresolved.map(({ entry }) => entry.attachmentRef).join('\n')
  const unresolvedRef = useRef(unresolved)
  unresolvedRef.current = unresolved
  // Resolve each legacy visit's parent once and keep it for this mount.
  useEffect(() => {
    if (readTitle === undefined) return
    const pending = unresolvedRef.current.slice(0, TITLE_BACKFILL_LIMIT)
    if (pending.length === 0) return
    const entriesByLookupRef = new Map<string, HistoryEntry[]>()
    for (const { entry } of pending) {
      const ref = entry.itemRef ?? entry.attachmentRef
      entriesByLookupRef.set(ref, [...(entriesByLookupRef.get(ref) ?? []), entry])
    }
    const controller = new AbortController()
    const load = async () => {
      const resolved = new Map<string, string>()
      const lookupRefs = [...entriesByLookupRef.keys()]
      for (let start = 0; start < lookupRefs.length; start += TITLE_BATCH_SIZE) {
        await Promise.allSettled(
          lookupRefs.slice(start, start + TITLE_BATCH_SIZE).map(async (ref) => {
            const title = await readTitle(ref, controller.signal)
            if (title !== undefined && title !== '')
              for (const entry of entriesByLookupRef.get(ref)!)
                resolved.set(entry.attachmentRef, title)
          }),
        )
        if (controller.signal.aborted) return
      }
      if (resolved.size === 0) return
      setTitles((previous) => new Map([...previous, ...resolved]))
      visits.rememberTitles?.(resolved)
    }
    void load()
    return () => controller.abort()
  }, [readTitle, unresolvedKey, visits])
  const scroll = useLibraryScroll('recent', true)
  // A restored detail payload names the item, not the visit: highlight its
  // newest visit until the reader picks a different one.
  const selectedKey = picked ?? rows.find(({ ref }) => ref === selectedRef)?.entry.attachmentRef

  return (
    <section className={css.list} aria-label={t('libraryRecentRead')}>
      <header className={css.listHeader}>
        <h2 className={css.listTitle}>{t('libraryRecentRead')}</h2>
        {rows.length > 0 && (
          <div className={css.listHeaderMeta}>
            <span className={css.listCount}>
              {t('libraryRangeOfTotal', { start: 1, end: rows.length, total: rows.length })}
            </span>
          </div>
        )}
      </header>
      <div className={css.listScrollArea} {...scroll}>
        {persistenceNoticeKey !== undefined && (
          <div
            className={noticeCss.noticeRow}
            role={persistence === 'corrupt' ? 'alert' : 'status'}
          >
            <p
              className={`${noticeCss.notice} ${
                persistence === 'corrupt' ? noticeCss.noticeError : ''
              }`.trim()}
            >
              {t(persistenceNoticeKey)}
            </p>
            {persistence === 'corrupt' && visits.reset !== undefined && (
              <Button size="sm" variant="outline" onClick={visits.reset}>
                {t('libraryRecentReset')}
              </Button>
            )}
          </div>
        )}
        {rows.length === 0 ? (
          (persistence === 'empty' || persistence === 'stored') && (
            <p className={inspector.listNote}>{t('libraryEmptyList')}</p>
          )
        ) : (
          <ul className={css.listRows}>
            {rows.map(({ entry, ref, title }) => {
              const isSelected = selectedKey === entry.attachmentRef
              const format = readingFormatOf(entry)
              const page = format.badge === 'PDF' ? entry.pageIndex + 1 : undefined
              const age = relativeTime(entry.lastVisitedAt, Date.now())
              return (
                <li
                  key={entry.attachmentRef}
                  className={clsx(css.itemSeat, isSelected && css.itemSeatSelected)}
                >
                  <ContentButton
                    size={compact ? 'sm' : 'md'}
                    variant="ghost"
                    className={css.itemRow}
                    aria-current={isSelected || undefined}
                    onClick={() => {
                      setPicked(isSelected ? undefined : entry.attachmentRef)
                      selectItem(isSelected ? undefined : ref)
                    }}
                  >
                    <span
                      className={clsx(css.itemRowContent, compact && css.itemRowContentCompact)}
                    >
                      <span
                        className={clsx(
                          preferenceCss.rowTitle,
                          preferences?.titleLines === 1
                            ? preferenceCss.oneLine
                            : preferenceCss.twoLines,
                        )}
                        title={title}
                      >
                        {title}
                      </span>
                      <span className={css.itemMeta}>
                        <span className={css.itemType}>{format.badge}</span>
                        {page !== undefined && (
                          <span className={css.recentPage}>{t('libraryRecentPage', { page })}</span>
                        )}
                        <time
                          className={css.recentTime}
                          dateTime={new Date(entry.lastVisitedAt).toISOString()}
                          title={new Date(entry.lastVisitedAt).toLocaleString()}
                        >
                          {t(age.unit === 'now' ? 'parsedManagerAgoNow' : AGO_KEYS[age.unit], {
                            count: age.n,
                          })}
                        </time>
                      </span>
                    </span>
                  </ContentButton>
                </li>
              )
            })}
          </ul>
        )}
      </div>
    </section>
  )
}
