/**
 * The library panel's shared numeric pager: prev/next around the localized
 * range line. The item list and the inspector's child listings step back by
 * the page size the host actually served (`limit`); navigation lanes load a
 * prefix instead and do not use it.
 * @module dsh-zotero/client/components/library/LibraryPager
 */

import type { ReactNode } from 'react'
import type { TranslateNS } from '@deepseek-ai/dsh-client-ui-slots/client'
import { Button } from '@deepseek-ai/dsh-client-ui-primitives/client'
import { previousPageOffsetOf } from './library-model.ts'
import css from './library.module.css'
import inspector from '../inspector/inspector.module.css'

export function LibraryPager({
  t,
  label,
  offset,
  limit,
  total,
  returned,
  nextOffset,
  busy = false,
  onPage,
  showRange = true,
}: {
  readonly t: TranslateNS<'zotero'>
  /** The accessible name of the listing this pager pages. */
  readonly label: string
  readonly offset: number
  /** The page size the host served; the previous page steps back by it. */
  readonly limit: number
  readonly total: number
  readonly returned: number
  readonly nextOffset: number | undefined
  readonly busy?: boolean
  readonly onPage: (offset: number) => void
  /**
   * The item list's header already renders the range line, so its footer
   * pager hides the duplicate; listings without a header count show it here.
   */
  readonly showRange?: boolean
}): ReactNode {
  const range =
    returned > 0
      ? { start: offset + 1, end: offset + returned, total }
      : { start: 0, end: 0, total }
  return (
    <div className={css.paginator} role="group" aria-label={label}>
      <Button
        variant="outline"
        size="sm"
        disabled={busy || offset === 0}
        onClick={() => onPage(previousPageOffsetOf(offset, limit))}
      >
        {t('libraryPagePrev')}
      </Button>
      {showRange && (
        <span className={inspector.caption} aria-live="polite">
          {t('libraryRangeOfTotal', {
            start: range.start,
            end: range.end,
            total: range.total,
          })}
        </span>
      )}
      <Button
        variant="outline"
        size="sm"
        disabled={busy || nextOffset === undefined}
        onClick={() => {
          if (nextOffset !== undefined) onPage(nextOffset)
        }}
      >
        {t('libraryPageNext')}
      </Button>
    </div>
  )
}
