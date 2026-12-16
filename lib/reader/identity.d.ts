/** Stable identity shared by Reader state, evidence, and future caches. */
export type ReaderDocumentType = 'pdf' | 'html' | 'markdown' | 'text' | 'note';
export interface ReaderDocumentRef {
    readonly instanceId: string;
    readonly libraryRef: string;
    readonly itemRef: string;
    readonly attachmentRef: string;
    readonly documentType: ReaderDocumentType;
    readonly contentFingerprint?: string;
}
export declare function documentIdentityKey(ref: ReaderDocumentRef): string;
export declare function sameDocument(left: ReaderDocumentRef, right: ReaderDocumentRef): boolean;
//# sourceMappingURL=identity.d.ts.map