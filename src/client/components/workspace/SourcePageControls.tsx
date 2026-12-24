/**
 * The control that appends the next page of a bounded literature-trail list.
 */

import { Button, FailureNotice, useRetryNotice } from '@deepseek-ai/dsh-client-ui-primitives/client'
import type { TranslateNS } from '@deepseek-ai/dsh-client-ui-slots/client'
import type { SourcePager } from './useSourcePage.ts'
import css from './workspace.module.css'
import noticeCss from '../notice.module.css'
import { laneTextOf } from '../library/library-errors.ts'

interface SourcePageControlsProps {
  readonly pager: SourcePager
  /** The accessible name of the group the control belongs to. */
  readonly label: string
  readonly t: TranslateNS<'zotero'>
}

/** The "show more" control of one bounded list. */
export function SourcePageControls({ pager, label, t }: SourcePageControlsProps) {
  const retry = useRetryNotice(
    pager.error === undefined ? undefined : laneTextOf(pager.error, t),
    pager.loading,
    pager.retry,
  )
  if (!pager.hasMore && retry.message === undefined && !pager.loading) return null
  return (
    <div role="group" aria-label={label} className={css.actionRow}>
      {pager.loading && retry.message === undefined && (
        <span role="status" className={`${noticeCss.notice} ${noticeCss.noticeStatus}`}>
          {t('libraryLoading')}
        </span>
      )}
      {retry.message !== undefined && (
        <FailureNotice
          message={retry.message}
          retryLabel={t('sourcePageRetry')}
          retryBusy={retry.retryBusy}
          retryFailed={retry.retryFailed}
          onRetry={retry.onRetry}
        />
      )}
      {pager.hasMore && (
        <Button variant="outline" size="sm" disabled={pager.loading} onClick={pager.loadMore}>
          {t('sourcePageMore')}
        </Button>
      )}
    </div>
  )
}
