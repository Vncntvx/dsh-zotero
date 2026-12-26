import type { PdfCandidate } from '../ambiguity.js';
import { ConcurrencyGate } from '../concurrency.js';
import type { ZoteroHttpClient } from '../http-client.js';
import type { PathResolutionDeps } from './path-resolution.js';
import type { FulltextEnhancer } from './fulltext-enhancer.js';
export declare function pdfCandidates(deps: {
    client: ZoteroHttpClient;
    pathResolution: PathResolutionDeps;
    concurrency: number;
    enhancer?: FulltextEnhancer;
    /** Per-provider PDF probe slots; omitted callers get a call-local gate. */
    pdfReadGate?: ConcurrencyGate;
}, parent: string, signal: AbortSignal, selected?: string): Promise<PdfCandidate[]>;
//# sourceMappingURL=pdf-candidates.d.ts.map