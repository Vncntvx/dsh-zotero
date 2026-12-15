/** Attachment-scoped Reader position and view preferences. */
import type { ReaderDocumentRef } from './identity.js'
import { documentIdentityKey } from './identity.js'
import type { ReadingState } from '../contract.js'

export type {
  ReaderFitMode,
  ReaderPanelLayout,
  ReaderPanelState,
  ReadingState,
} from '../contract.js'

export function readingStateStorageKeyOf(ref: ReaderDocumentRef): string {
  return `dsh-zotero:reader:state:${documentIdentityKey(ref)}`
}

export function normalizeReadingState(state: ReadingState): ReadingState {
  return {
    ...state,
    pageIndex: Number.isInteger(state.pageIndex) && state.pageIndex >= 0 ? state.pageIndex : 0,
    pageOffset: Number.isFinite(state.pageOffset) && state.pageOffset >= 0 ? state.pageOffset : 0,
    zoom: Number.isFinite(state.zoom) && state.zoom > 0 ? Math.min(state.zoom, 8) : 1,
    readingSeconds:
      Number.isFinite(state.readingSeconds) && state.readingSeconds >= 0 ? state.readingSeconds : 0,
    lastVisitedAt:
      Number.isFinite(state.lastVisitedAt) && state.lastVisitedAt >= 0 ? state.lastVisitedAt : 0,
  }
}
