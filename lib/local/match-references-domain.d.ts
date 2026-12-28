/** Local-only reference reconciliation for BibTeX-like inputs. */
import type { ZoteroHttpClient } from '../http-client.js';
import type { LocalApiLimits } from './limits.js';
import type { ZoteroMatchReferenceInput, ZoteroMatchReferenceCandidate, ZoteroMatchReferenceResult, ZoteroMatchReferencesRequest, ZoteroMatchReferencesResult, ZoteroSearchRequest, ZoteroSearchResult, ZoteroSearchItem } from '../types.js';
export declare const MATCH_REFERENCES_MAX = 50;
export declare function referenceCandidateOf(detail: ZoteroSearchItem, method: ZoteroMatchReferenceCandidate['matchMethod'], confidence: 'high' | 'medium' | 'low'): ZoteroMatchReferenceCandidate;
export declare function referenceFieldDiffOf(input: ZoteroMatchReferenceInput, candidate: ZoteroMatchReferenceCandidate): ZoteroMatchReferenceResult['fieldDiff'];
export declare function validateReferenceInputs(references: readonly ZoteroMatchReferenceInput[]): void;
export declare function matchReferences(deps: {
    search: (request: ZoteroSearchRequest, signal?: AbortSignal) => Promise<ZoteroSearchResult>;
    client: ZoteroHttpClient;
    limits: LocalApiLimits;
}, request: ZoteroMatchReferencesRequest, signal?: AbortSignal, complete?: boolean): Promise<ZoteroMatchReferencesResult>;
//# sourceMappingURL=match-references-domain.d.ts.map