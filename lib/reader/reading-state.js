import { documentIdentityKey } from './identity.js';
export function readingStateStorageKeyOf(ref) {
    return `dsh-zotero:reader:state:${documentIdentityKey(ref)}`;
}
export function normalizeReadingState(state) {
    return {
        ...state,
        pageIndex: Number.isInteger(state.pageIndex) && state.pageIndex >= 0 ? state.pageIndex : 0,
        pageOffset: Number.isFinite(state.pageOffset) && state.pageOffset >= 0 ? state.pageOffset : 0,
        zoom: Number.isFinite(state.zoom) && state.zoom > 0 ? Math.min(state.zoom, 8) : 1,
        readingSeconds: Number.isFinite(state.readingSeconds) && state.readingSeconds >= 0 ? state.readingSeconds : 0,
        lastVisitedAt: Number.isFinite(state.lastVisitedAt) && state.lastVisitedAt >= 0 ? state.lastVisitedAt : 0,
    };
}
//# sourceMappingURL=reading-state.js.map