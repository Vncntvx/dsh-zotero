/** The right rail's recent-reading list: parent item titles, page, and age. */
import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { relativeTime } from '@deepseek-ai/dsh-client-ui-primitives/client'
import type { PropsLocale } from '@deepseek-ai/dsh-client-ui-slots/client'
import { ContentButton } from '../components/ContentButton.tsx'
import type { ReaderTabFace } from './reader-face.ts'
import { sameReadingLibrary, type ReadingVisits } from './reading-history.ts'
import { useAttachmentSwitch, type AttachmentSwitchOptions } from './use-attachment-switch.ts'
import css from './reader.module.css'

const AGO_LABELS = {
  minutes: 'agoMinutes',
  hours: 'agoHours',
  days: 'agoDays',
  months: 'agoMonths',
  years: 'agoYears',
} as const
const TITLE_BATCH_SIZE = 8
const TITLE_BACKFILL_LIMIT = 32

interface ReaderRecentProps extends PropsLocale<'zoteroReader'>, AttachmentSwitchOptions {
  readonly sessionId: string
  readonly documentRef: string
  /** Optional resolver for parent titles; stored titles remain available without it. */
  readonly readTitle?: ReaderTabFace['readTitle']
  readonly visits: ReadingVisits
  readonly rememberTitles?: (titles: ReadonlyMap<string, string>) => void
}

export function ReaderRecent({
  t,
  sessionId,
  documentRef,
  tabSignal,
  readTitle,
  visits,
  rememberTitles,
  resolve,
  switchingDisabled,
  onSwitch,
}: ReaderRecentProps) {
  const recent = useSyncExternalStore(visits.subscribe, visits.getSnapshot).filter(
    (entry) =>
      entry.attachmentRef !== documentRef && sameReadingLibrary(entry.attachmentRef, documentRef),
  )
  const [recentTitles, setRecentTitles] = useState<ReadonlyMap<string, string>>(() => new Map())
  const { switching, switchError, switchTo } = useAttachmentSwitch({
    tabSignal,
    resolve,
    switchingDisabled,
    onSwitch,
  })

  const unresolved = readTitle
    ? recent
        .filter(
          (entry) =>
            entry.itemTitle === undefined && recentTitles.get(entry.attachmentRef) === undefined,
        )
        .slice(0, TITLE_BACKFILL_LIMIT)
    : []
  const unresolvedKey = unresolved
    .map(({ attachmentRef, itemRef }) => `${attachmentRef}\t${itemRef ?? ''}`)
    .slice(0, TITLE_BACKFILL_LIMIT)
    .join('\n')
  const unresolvedRef = useRef(unresolved)
  unresolvedRef.current = unresolved
  // Old visits only recorded the attachment filename (or a bare ref). Resolve
  // the parent item title once per item, and persist it so later renders and
  // later sessions do not refetch.
  useEffect(() => {
    if (!readTitle) return
    const pending = unresolvedRef.current.slice(0, TITLE_BACKFILL_LIMIT)
    if (pending.length === 0) return
    const groups = new Map<string, { ref: string; refs: string[] }>()
    for (const entry of pending) {
      const key = entry.itemRef ?? entry.attachmentRef
      const group = groups.get(key)
      if (group) group.refs.push(entry.attachmentRef)
      else if (groups.size < TITLE_BACKFILL_LIMIT)
        groups.set(key, { ref: entry.attachmentRef, refs: [entry.attachmentRef] })
    }
    const controller = new AbortController()
    const signal = AbortSignal.any([tabSignal, controller.signal])
    const loadTitles = async () => {
      const resolved = new Map<string, string>()
      const entries = [...groups.values()]
      for (let start = 0; start < entries.length && !signal.aborted; start += TITLE_BATCH_SIZE) {
        await Promise.allSettled(
          entries.slice(start, start + TITLE_BATCH_SIZE).map(async ({ ref, refs }) => {
            const title = await readTitle({ sessionId, ref }, signal)
            if (title !== '') for (const ref of refs) resolved.set(ref, title)
          }),
        )
      }
      if (signal.aborted || resolved.size === 0) return
      setRecentTitles((previous) => new Map([...previous, ...resolved]))
      rememberTitles?.(resolved)
    }
    void loadTitles()
    return () => controller.abort()
  }, [documentRef, unresolvedKey, readTitle, sessionId, tabSignal, rememberTitles])

  return (
    <aside aria-label={t('recentReading')}>
      {recent.length === 0 ? (
        <p className={css.empty}>{t('recentEmpty')}</p>
      ) : (
        <ul className={css.recentList}>
          {recent.map((entry) => {
            const label =
              entry.itemTitle ?? recentTitles.get(entry.attachmentRef) ?? t('recentUntitled')
            const age = relativeTime(entry.lastVisitedAt, Date.now())
            return (
              <li key={entry.attachmentRef} className={css.recentRow}>
                <ContentButton
                  variant="ghost"
                  className={css.recentRowButton}
                  disabled={switchingDisabled || switching}
                  onClick={() => void switchTo({ ref: entry.attachmentRef, title: label })}
                >
                  <span>{label}</span>
                  <span className={css.recentMeta}>
                    {entry.textPosition === undefined &&
                      `${t('recentPage', { page: entry.pageIndex + 1 })} · `}
                    <time
                      dateTime={new Date(entry.lastVisitedAt).toISOString()}
                      title={new Date(entry.lastVisitedAt).toLocaleString()}
                    >
                      {t(age.unit === 'now' ? 'agoNow' : AGO_LABELS[age.unit], { count: age.n })}
                    </time>
                  </span>
                </ContentButton>
              </li>
            )
          })}
        </ul>
      )}
      {switchError !== undefined && (
        <p role="alert">{t('attachmentSwitchFailed', { title: switchError })}</p>
      )}
    </aside>
  )
}
