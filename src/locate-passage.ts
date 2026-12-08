/**
 * Session-authorized, read-only passage location for the conversation's
 * answer-to-source action.
 *
 * The endpoint validates its own wire request because the same seam accepts
 * in-process callers; it checks the session grant before every read and
 * delegates to the core service, which owns the optional parsed-index locator
 * and the Zotero-fulltext fallback. It never writes, uploads, or contacts an
 * external service.
 * @module dsh-zotero/locate-passage
 */

import type { Context } from '@deepseek-ai/cordis'
import { SessionId } from '@deepseek-ai/dsh-session'
// Type-only: installs the harness' `remote-access/denied` error details.
import type {} from '@deepseek-ai/dsh-api-remote-access'
import { RemoteError } from '@deepseek-ai/dsh-typert-protocol'
import type { ZoteroLocatePassageRequestView, ZoteroLocatePassageResultView } from './contract.js'
import { ZoteroError, ZOTERO_NOT_FOUND, invalid } from './errors.js'
import { requireZoteroService } from './service.js'
import { zoteroLocatePassageRequestSchema } from './wire-schemas.js'

/**
 * Locate the library passages behind one selected text in an authorized
 * Session.
 * @param ctx - the host context.
 * @param input - the session, selected text, and display limit.
 * @param signal - caller cancellation.
 * @returns bounded passage candidates.
 */
export async function readLocatePassage(
  ctx: Context,
  input: ZoteroLocatePassageRequestView,
  signal: AbortSignal,
): Promise<ZoteroLocatePassageResultView> {
  signal.throwIfAborted()
  const parsed = zoteroLocatePassageRequestSchema.safeParse(input)
  if (!parsed.success) invalid('Invalid passage locate request.')
  const request = parsed.data
  const sessionId = SessionId(request.sessionId)
  const authorize = (): void => {
    const access = ctx.get('remoteAccess')
    if (
      access?.allows({ kind: 'session', id: sessionId }) === true &&
      (request.scope === 'session' || access.allows({ kind: 'global' }))
    )
      return
    throw new RemoteError(
      'remote-access/denied',
      'Passage location is not authorized for this scope.',
      {
        action: 'zotero/locatePassage',
        reason: 'no-allow',
      },
    )
  }
  authorize()
  const session = ctx.get('sessions')?.get(sessionId)
  if (session === undefined)
    throw new ZoteroError('The requested session is not open.', ZOTERO_NOT_FOUND)
  const result = await requireZoteroService(ctx, signal).locatePassage(request, signal, session)
  signal.throwIfAborted()
  authorize()
  if (ctx.get('sessions')?.get(sessionId) !== session)
    throw new ZoteroError('The requested session is no longer open.', ZOTERO_NOT_FOUND)
  return result
}
