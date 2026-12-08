/**
 * Match a selected conversation text against the session's proved evidence.
 *
 * The host matches the complete source ledger for the authorized session.
 * @module dsh-zotero/sources/evidence-locate
 */
import type { ZoteroLocatePassageCandidateView } from '../contract.js';
import { type EvidenceSource } from '../evidence-item.js';
import type { SourceWorkspace } from './model.js';
/** The minimum selected/passage length that can identify a source. */
export declare const EVIDENCE_LOCATE_MIN_CHARS = 12;
/** The most candidates one action shows. */
export declare const EVIDENCE_LOCATE_MAX_CANDIDATES = 5;
export type EvidenceLocateCandidate = ZoteroLocatePassageCandidateView;
type PassageEvidence = Pick<ZoteroLocatePassageCandidateView, 'sourceRef' | 'attachmentRef' | 'noteVersion' | 'start' | 'end' | 'pageLabel' | 'position'> & {
    readonly source: EvidenceSource;
    readonly artifact?: {
        readonly artifactId: string;
        readonly fingerprint: string;
    };
};
export declare function evidenceLocation(evidence: PassageEvidence, matchedField: 'text' | 'comment', excerpt: ReturnType<typeof passageExcerpt>): {
    readonly source: 'parsed';
    readonly attachmentRef: string | undefined;
    readonly artifactId: string;
    readonly fingerprint: string;
    readonly start: number;
    readonly end: number;
    matchedField?: undefined;
    pageLabel?: undefined;
    position?: undefined;
} | {
    readonly artifactId?: undefined;
    readonly fingerprint?: undefined;
    source: "annotation";
    attachmentRef: string | undefined;
    matchedField: "comment" | "text";
    pageLabel: string | undefined;
    position: import("../reader/evidence.js").PdfPageRegion | undefined;
    start?: undefined;
    end?: undefined;
} | {
    readonly artifactId?: undefined;
    readonly fingerprint?: undefined;
    attachmentRef?: undefined;
    matchedField?: undefined;
    pageLabel?: undefined;
    position?: undefined;
    source: "note";
    noteVersion: number | undefined;
    start?: undefined;
    end?: undefined;
} | {
    readonly artifactId?: undefined;
    readonly fingerprint?: undefined;
    attachmentRef?: undefined;
    matchedField?: undefined;
    pageLabel?: undefined;
    position?: undefined;
    source: "note";
    noteVersion: number | undefined;
    start: number;
    end: number;
} | {
    readonly artifactId?: undefined;
    readonly fingerprint?: undefined;
    matchedField?: undefined;
    pageLabel?: undefined;
    position?: undefined;
    source: "fulltext";
    attachmentRef: string;
    start?: number | undefined;
    end?: number | undefined;
} | {
    readonly artifactId?: undefined;
    readonly fingerprint?: undefined;
    attachmentRef?: undefined;
    matchedField?: undefined;
    pageLabel?: undefined;
    position?: undefined;
    source: "abstract";
    start?: undefined;
    end?: undefined;
} | undefined;
export declare function passagePreview(text: string, query: string): {
    text: string;
    previewTruncated: boolean;
};
export declare function passageExcerpt(text: string, query: string): {
    offset: number;
    preview: {
        text: string;
        previewTruncated: boolean;
    };
};
/** Return the source-relative range of the preview shown for a note. */
export declare function notePassageRange(start: number | undefined, excerpt: ReturnType<typeof passageExcerpt>): {
    start?: undefined;
    end?: undefined;
} | {
    start: number;
    end: number;
};
export declare function passageKey(candidate: EvidenceLocateCandidate): string;
/**
 * Find projection evidence for one selected conversation text.
 * @param workspace - the session's `zoteroSources` view.
 * @param text - the selected text.
 * @param limit - maximum candidates to return.
 * @returns matching passages, the most specific first.
 */
export declare function locateProjectionEvidence(workspace: SourceWorkspace, text: string, limit?: number): EvidenceLocateCandidate[];
export {};
//# sourceMappingURL=evidence-locate.d.ts.map