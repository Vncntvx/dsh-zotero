/**
 * The browser's literature-trail pager.
 *
 * The projection's wire view is windowed, so the rows behind that window are
 * fetched one page at a time and appended to what the view already shows.
 * A page belongs to one session, list, instance and revision: when any of
 * them changes, the accepted pages are retired rather than continued against
 * a different fold.
 */

import { useEffect, useState } from 'react'
import type { RemoteResult } from '@deepseek-ai/dsh-api-remotes/client'
import type {
  ZoteroSourcePageRequestView,
  ZoteroSourcePageResultView,
  ZoteroSourcePageTarget,
} from '../../../contract.ts'
import { LibraryFailure, laneFailureOf } from '../library/library-errors.ts'

export type SourcePageCall = (
  request: ZoteroSourcePageRequestView,
  signal?: AbortSignal,
) => Promise<RemoteResult<ZoteroSourcePageResultView>>

export interface SourcePager {
  /** The accepted pages, oldest first; their rows are appended to the view's. */
  readonly pages: readonly ZoteroSourcePageResultView[]
  readonly loading: boolean
  readonly error?: string
  /** The revision the host reported; the next request fences on it. */
  readonly revision?: number
  readonly hasMore: boolean
  /** How many rows the caller shows once the accepted pages are appended. */
  readonly shown: number
  readonly loadMore: () => void
  readonly retry: () => void
}

interface PagerState {
  readonly key: string
  readonly pages: readonly ZoteroSourcePageResultView[]
  readonly request?: ZoteroSourcePageRequestView
  readonly error?: string
  readonly stale?: true
}

export function useSourcePage(
  call: SourcePageCall | undefined,
  options: {
    readonly sessionId?: string
    readonly target: ZoteroSourcePageTarget
    readonly researchScope?: 'session' | 'workspace' | 'profile'
    readonly currentServerId?: string
    /** The rows the caller already shows; the host continues from there. */
    readonly offset: number
    readonly total: number
    readonly enabled?: boolean
    /** Load the first deferred body page when the user opens its workspace. */
    readonly eager?: boolean
    readonly revision?: number
  },
): SourcePager {
  const { sessionId, target, researchScope, currentServerId, offset, total } = options
  const enabled = call !== undefined && sessionId !== undefined && options.enabled !== false
  const eager = options.eager === true && offset === 0 && total > 0
  const research = target.kind.startsWith('research')
  // A new projection head invalidates continuations. A changed count alone does not.
  const key = JSON.stringify([
    sessionId,
    target,
    researchScope,
    currentServerId,
    offset,
    options.revision,
    enabled,
    eager,
  ])
  function requestAt(offset: number, revision?: number): ZoteroSourcePageRequestView | undefined {
    if (!enabled) return undefined
    return {
      sessionId,
      target,
      offset,
      ...(research && researchScope !== undefined ? { researchScope } : {}),
      ...(currentServerId === undefined ? {} : { currentServerId }),
      ...(revision === undefined ? {} : { revision }),
    }
  }
  const initial = (): PagerState => ({
    key,
    pages: [],
    request: eager ? requestAt(offset) : undefined,
  })
  const [state, setState] = useState(initial)
  if (state.key !== key) setState(initial())
  const { pages, request, error, stale } = state
  const last = pages.at(-1)
  const shown = last ? Math.max(offset, last.offset + last.limit) : offset
  const loadMore = () => {
    if (enabled && !request) setState({ key, pages, request: requestAt(shown, last?.revision) })
  }

  useEffect(() => {
    if (!request || !call) return
    const controller = new AbortController()
    void (async () => {
      try {
        const result = await call(request, controller.signal)
        if (controller.signal.aborted) return
        if (!result.ok) throw result.error
        if (result.value.sessionId !== request.sessionId) {
          throw new LibraryFailure('libraryErrorForeignSession')
        }
        setState({ key, pages: [...pages, result.value] })
      } catch (error) {
        if (controller.signal.aborted) return
        const stale =
          typeof error === 'object' &&
          error !== null &&
          'code' in error &&
          error.code === 'zotero/source-page-stale'
        setState({
          key,
          pages,
          error: laneFailureOf(error),
          ...(stale && { stale: true as const }),
        })
      }
    })()
    return () => controller.abort()
  }, [call, key, pages, request])

  return {
    pages,
    loading: request !== undefined,
    ...(error === undefined ? {} : { error }),
    ...(last && { revision: last.revision }),
    hasMore: enabled && shown < (research ? (last?.total ?? total) : total),
    shown,
    loadMore,
    retry: stale ? () => setState({ key, pages: [], request: requestAt(offset) }) : loadMore,
  }
}
