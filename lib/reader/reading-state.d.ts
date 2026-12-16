/** Attachment-scoped Reader position and view preferences. */
import type { ReaderDocumentRef } from './identity.js';
import type { ReadingState } from '../contract.js';
export type { ReaderFitMode, ReaderPanelLayout, ReaderPanelState, ReadingState, } from '../contract.js';
export declare function readingStateStorageKeyOf(ref: ReaderDocumentRef): string;
export declare function normalizeReadingState(state: ReadingState): ReadingState;
//# sourceMappingURL=reading-state.d.ts.map