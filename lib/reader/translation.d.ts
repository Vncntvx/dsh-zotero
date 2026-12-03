import type { Context } from '@deepseek-ai/cordis';
import type { ZoteroReaderSuggestAnnotationRequest, ZoteroReaderTranslateRequest } from '../contract.js';
import type { ReaderTranslationRoute } from './config.js';
declare module '@deepseek-ai/dsh-llm' {
    interface LlmRequestPurposeMap {
        'zotero-reader-translation': true;
        'zotero-reader-annotation-suggestion': true;
    }
}
export declare function translateExcerpt(ctx: Context, { sessionId: id, text, target, format, context }: ZoteroReaderTranslateRequest, signal: AbortSignal, route?: ReaderTranslationRoute): Promise<string>;
export declare function suggestAnnotation(ctx: Context, { sessionId: id, text }: ZoteroReaderSuggestAnnotationRequest, signal: AbortSignal, route?: ReaderTranslationRoute): Promise<string>;
//# sourceMappingURL=translation.d.ts.map