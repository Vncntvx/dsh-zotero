/** Fingerprint PDF ranges through the same Gateway invocation as the viewer. */
import type { Context } from '@deepseek-ai/cordis';
import type { ZoteroReaderPdfDigestRequest } from '../contract.js';
export declare function readerPdfDigest(ctx: Context, request: ZoteroReaderPdfDigestRequest, signal: AbortSignal): Promise<string>;
//# sourceMappingURL=pdf-digest.d.ts.map