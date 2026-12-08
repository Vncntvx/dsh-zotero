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
import type { Context } from '@deepseek-ai/cordis';
import type { ZoteroLocatePassageRequestView, ZoteroLocatePassageResultView } from './contract.js';
/**
 * Locate the library passages behind one selected text in an authorized
 * Session.
 * @param ctx - the host context.
 * @param input - the session, selected text, and display limit.
 * @param signal - caller cancellation.
 * @returns bounded passage candidates.
 */
export declare function readLocatePassage(ctx: Context, input: ZoteroLocatePassageRequestView, signal: AbortSignal): Promise<ZoteroLocatePassageResultView>;
//# sourceMappingURL=locate-passage.d.ts.map