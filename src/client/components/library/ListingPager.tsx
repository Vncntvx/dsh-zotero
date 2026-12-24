/**
 * The one rendering of a listing's recovery row: a loading note or an error
 * with its retry action, plus the numeric pager when the listing carries one.
 * The lane controls render the recovery row alone; the inspector's child
 * listings render it with their pager.
 */
import clsx from 'clsx'
import type { ReactNode } from 'react'
import type { TranslateNS } from '@deepseek-ai/dsh-client-ui-slots/client'
import { FailureNotice, useRetryNotice } from '@deepseek-ai/dsh-client-ui-primitives/client'
import type { ListingStatus } from './library-feed-types.ts'
import { LibraryPager } from './LibraryPager.tsx'
import css from './library.module.css'
import inspector from '../inspector/inspector.module.css'
import { laneTextOf } from './library-errors.ts'

/** The pager window one served page reports. */
interface ListingPage {
  readonly label: string
  readonly offset: number
  readonly limit: number
  readonly total: number
  readonly returned: number
  readonly nextOffset: number | undefined
}

export function ListingPager({
  t,
  status,
  retry,
  retryAriaLabel,
  errorVariant = 'inline',
  pager,
}: {
  readonly t: TranslateNS<'zotero'>
  readonly status: ListingStatus | undefined
  readonly retry: () => void
  /** The retry action's accessible name; the lane spells `label: retry`. */
  readonly retryAriaLabel?: string
  /** `lane` aligns the failure notice with the lane's horizontal inset. */
  readonly errorVariant?: 'lane' | 'inline'
  /** The served page and its paging action; omitted when the listing cannot page. */
  readonly pager?: { readonly page: ListingPage; readonly onPage: (offset: number) => void }
}): ReactNode {
  const page = pager?.page
  const paging = page !== undefined && (page.offset > 0 || page.nextOffset !== undefined)
  const retryNotice = useRetryNotice(
    status?.phase === 'error' ? laneTextOf(status.message, t) : undefined,
    status?.phase === 'loading',
    retry,
  )
  return (
    <>
      {status?.phase === 'loading' && retryNotice.message === undefined && (
        <span role="status" className={clsx(inspector.caption, css.treeNote)}>
          {t('libraryLoading')}
        </span>
      )}
      {retryNotice.message !== undefined && (
        <FailureNotice
          className={errorVariant === 'lane' ? css.laneError : undefined}
          message={retryNotice.message}
          retryLabel={t('libraryRetry')}
          retryAriaLabel={retryAriaLabel ?? t('libraryRetry')}
          retryBusy={retryNotice.retryBusy}
          retryFailed={retryNotice.retryFailed}
          onRetry={retryNotice.onRetry}
        />
      )}
      {paging && pager !== undefined && page !== undefined && (
        <LibraryPager
          t={t}
          label={page.label}
          offset={page.offset}
          limit={page.limit}
          total={page.total}
          returned={page.returned}
          nextOffset={page.nextOffset}
          busy={status?.phase === 'loading'}
          onPage={pager.onPage}
        />
      )}
    </>
  )
}
