/** Runs session writes through the registered tools and approval seam. */
import type { Context } from '@deepseek-ai/cordis';
import type { ZoteroLibraryWriteResultView } from './contract.js';
import { ZOTERO_WRITE_TOOL_NAMES } from './constants.js';
export declare function requireZoteroWriteSession(ctx: Context, session: string, action: 'zotero/readerUpdateAnnotation' | 'zotero/readerCreateAnnotations' | 'zotero/readerDeleteAnnotation' | 'zotero/readerWriteNote', signal: AbortSignal): Promise<{
    service: import("./service.js").ZoteroService;
    agent: import("@deepseek-ai/dsh-agent").Agent;
}>;
export declare function executeZoteroSessionWrite(ctx: Context, session: string, action: 'zotero/readerUpdateAnnotation', name: (typeof ZOTERO_WRITE_TOOL_NAMES)[number], args: object, signal: AbortSignal): Promise<ZoteroLibraryWriteResultView>;
//# sourceMappingURL=library-write.d.ts.map