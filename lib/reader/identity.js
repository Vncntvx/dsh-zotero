/** Stable identity shared by Reader state, evidence, and future caches. */
export function documentIdentityKey(ref) {
    return JSON.stringify([
        ref.instanceId,
        ref.libraryRef,
        ref.itemRef,
        ref.attachmentRef,
        ref.documentType,
        ref.contentFingerprint ?? '',
    ]);
}
export function sameDocument(left, right) {
    return documentIdentityKey(left) === documentIdentityKey(right);
}
//# sourceMappingURL=identity.js.map