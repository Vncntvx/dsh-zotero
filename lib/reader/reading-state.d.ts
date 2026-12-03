/** Attachment-scoped Reader position and view preferences. */
import type { ReaderDocumentRef } from './identity.js';
export type ReaderFitMode = 'free' | 'width' | 'page';
export interface ReaderPanelLayout {
    readonly pinned?: boolean;
    readonly width?: number;
    readonly x?: number;
    readonly y?: number;
}
export interface ReaderPanelState {
    readonly outline: boolean;
    readonly info: boolean;
    readonly infoTab?: 'annotations' | 'details' | 'recent';
    readonly outlineLayout?: ReaderPanelLayout;
    readonly infoLayout?: ReaderPanelLayout;
}
export interface ReadingState {
    readonly pageIndex: number;
    readonly pageOffset: number;
    readonly zoom: number;
    readonly fitMode: ReaderFitMode;
    readonly rotation: 0 | 90 | 180 | 270;
    readonly attachmentRef: string;
    readonly sectionPath?: readonly string[];
    readonly panels: ReaderPanelState;
    readonly readingSeconds: number;
    readonly lastVisitedAt: number;
}
export declare function readingStateStorageKeyOf(ref: ReaderDocumentRef): string;
export declare function normalizeReadingState(state: ReadingState): ReadingState;
//# sourceMappingURL=reading-state.d.ts.map