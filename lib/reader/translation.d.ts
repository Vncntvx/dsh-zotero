import type { Context } from '@deepseek-ai/cordis';
import type { ZoteroReaderTranslateRequest } from '../contract.js';
import type { ReaderTranslationRoute } from './config.js';
declare module '@deepseek-ai/dsh-llm/types' {
    interface LlmRequestPurposeMap {
        'zotero-reader-translation': true;
    }
}
export declare function translateExcerpt(ctx: Context, { sessionId: id, text, target, format, context }: ZoteroReaderTranslateRequest, signal: AbortSignal, route?: ReaderTranslationRoute): Promise<string>;
//# sourceMappingURL=translation.d.ts.map