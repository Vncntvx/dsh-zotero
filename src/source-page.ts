/**
 * Session-authorized, revision-fenced pages over the core's complete source
 * ledger.
 *
 * The projection's wire view is windowed (a long session must not grow the
 * emission), so the browser reaches the rows behind that window through this
 * module: the fold is read at one synchronous Session cut, the requested list
 * is cut into a bounded page, and the continuation is the next offset bound to
 * that session, list, instance and the revision the page was read at.
 * @module dsh-zotero/source-page
 */

import type { Context } from '@deepseek-ai/cordis'
import { SessionId } from '@deepseek-ai/dsh-session'
// Type-only: installs the harness' `remote-access/denied` error details.
import type {} from '@deepseek-ai/dsh-api-remote-access'
import { RemoteError } from '@deepseek-ai/dsh-typert-protocol'
import type { ZoteroSourcePageRequestView, ZoteroSourcePageResultView } from './contract.js'
import {
  ZOTERO_SOURCE_WORKSPACE_MAX_ITEM_ROWS,
  ZOTERO_SOURCE_WORKSPACE_MAX_SOURCES,
} from './constants.js'
import { ZoteroError, ZOTERO_NOT_FOUND, ZOTERO_SOURCE_PAGE_STALE, invalid } from './errors.js'
import { requireZoteroService } from './service.js'
import { zoteroSourcePageRequestSchema } from './wire-schemas.js'

/**
 * Read one bounded page of the authorized session's complete literature trail.
 *
 * The page is cut from the full fold, never from the projection's windowed
 * view, so a filtered list or a long source is not truncated at the window.
 * Authorization is checked before the fold and again after it, and the
 * continuation is bound to the session, target, instance, revision and page
 * size, so a cursor cannot be replayed against another list or a moved
 * revision.
 * @param ctx - the host context.
 * @param input - the requested page.
 * @param signal - caller cancellation.
 * @returns the bounded page with its exact totals.
 */
export async function readSourcePage(
  ctx: Context,
  input: ZoteroSourcePageRequestView,
  signal: AbortSignal,
): Promise<ZoteroSourcePageResultView> {
  signal.throwIfAborted()
  // This exported seam also accepts in-process callers, so it validates
  // independently of Gateway before opening any session projection.
  const parsed = zoteroSourcePageRequestSchema.safeParse(input)
  if (!parsed.success) invalid('Invalid literature-trail page request.')
  const request = parsed.data
  if (request.researchScope !== undefined && !request.target.kind.startsWith('research'))
    invalid('Research scope applies only to research artifact pages.')
  const sessionId = SessionId(request.sessionId)
  const authorize = (): void => {
    if (ctx.get('remoteAccess')?.allows({ kind: 'session', id: sessionId }) === true) return
    throw new RemoteError(
      'remote-access/denied',
      'Literature-trail access is not authorized for this session.',
      {
        action: 'zotero/sourcePage',
        reason: 'no-allow',
      },
    )
  }
  authorize()
  const session = ctx.get('sessions')?.get(sessionId)
  if (session === undefined)
    throw new ZoteroError('The requested session is not open.', ZOTERO_NOT_FOUND)
  const target = request.target
  const cap =
    target.kind === 'sources'
      ? ZOTERO_SOURCE_WORKSPACE_MAX_SOURCES
      : ZOTERO_SOURCE_WORKSPACE_MAX_ITEM_ROWS
  const limit = Math.min(request.limit ?? (target.kind.startsWith('research') ? 10 : cap), cap)
  const offset = request.offset ?? 0
  const { page, revision } = await requireZoteroService(ctx, signal).sourceWorkspacePage(
    session,
    signal,
    request,
    offset,
    limit,
  )
  signal.throwIfAborted()
  authorize()
  if (ctx.get('sessions')?.get(sessionId) !== session) {
    throw new ZoteroError('The requested session is no longer open.', ZOTERO_NOT_FOUND)
  }
  if (request.revision !== undefined && request.revision !== revision) {
    throw new ZoteroError(
      'The literature trail changed. Refresh before paging again.',
      ZOTERO_SOURCE_PAGE_STALE,
    )
  }
  if (page === undefined)
    throw new ZoteroError('The requested source is not in this session.', ZOTERO_NOT_FOUND)
  const { total, workspace } = page
  if (offset > 0 && offset >= total) invalid('The page offset is outside this list.')
  // The page owns the requested slice, not the whole fold: the browser
  // appends the workspace's rows to what it already shows, so a full list
  // here would repeat the head the projection view already served.
  return {
    sessionId,
    target,
    revision,
    offset,
    limit,
    total,
    workspace,
  }
}
