import type { SupportedLocalLibrary, ZoteroSavedSearchCondition } from './types.js';
export type NamedAmbiguityTarget = {
    kind: 'collection' | 'savedSearch';
    name: string;
    library: SupportedLocalLibrary;
};
export interface NamedCandidate {
    ref: string;
    name: string;
    path?: string[];
    ancestorKeys?: string[];
    conditions?: ZoteroSavedSearchCondition[];
    version?: number;
    reason?: string;
}
export interface PdfCandidate {
    ref: string;
    title: string;
    filename?: string;
    version?: number;
    bytes?: number;
    pages?: number;
    source: 'file' | 'url' | 'unavailable';
    index: 'indexed' | 'unindexed' | 'unknown';
    indexReason?: string;
    metadataReason?: string;
    fingerprint?: string;
    artifactId?: string;
    sourceRevision?: string;
}
//# sourceMappingURL=ambiguity.d.ts.map