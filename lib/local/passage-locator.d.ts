/**
 * The optional cross-document passage locator seam.
 *
 * The core serves `locatePassage` for the browser's answer-to-source action.
 * It works without this slot by searching the Zotero fulltext index and
 * ranking each candidate item's evidence; the enrichment row installs a
 * locator over its committed MinerU Markdown index so parsed-only documents
 * are found too. The slot is read per request and withdrawn on unmount.
 * @module dsh-zotero/local/passage-locator
 */
import type { ZoteroLocatePassageCandidateView } from '../contract.js';
export type PassageLocateCandidate = ZoteroLocatePassageCandidateView;
/** One bounded locate request. */
export interface PassageLocateInput {
    readonly query: string;
    /** Maximum candidates the caller will display. */
    readonly limit: number;
    readonly signal?: AbortSignal;
}
/**
 * Find passages for one selected text across the library.
 *
 * Implementations are read-only, bounded by `limit`, and must stop on
 * `signal` abort. They never upload, write, or contact a network service.
 */
export interface PassageLocator {
    locate(input: PassageLocateInput): Promise<readonly PassageLocateCandidate[]>;
}
//# sourceMappingURL=passage-locator.d.ts.map