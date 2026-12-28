import type { ZoteroLibraryChangeView } from './contract.js';
import type { ZoteroBatchItemsResult, ZoteroCreateAnnotationsResult, ZoteroCreateNoteResult, ZoteroRestoreItemsResult, ZoteroWriteCommittedUnverified, ZoteroWriteDeclined } from './types.js';
type Source = Extract<ZoteroLibraryChangeView, {
    source: string;
}>['source'];
type WithoutSequence<T> = T extends {
    sequence: number;
} ? Omit<T, 'sequence'> : never;
type Change = WithoutSequence<Exclude<ZoteroLibraryChangeView, {
    kind: 'baseline' | 'resync';
}>>;
type WriteEffect = ZoteroWriteDeclined | ZoteroBatchItemsResult | ZoteroRestoreItemsResult | ZoteroCreateAnnotationsResult | ZoteroCreateNoteResult | ZoteroWriteCommittedUnverified | {
    readonly kind: 'applied' | 'deleted';
    readonly ref?: string;
    readonly serverId?: string;
    readonly unchanged?: boolean;
    readonly parentItem?: string;
    readonly parentRef?: string;
    readonly previousParentRef?: string;
};
/** Read effects from typed receipts. Unknown descendant relationships invalidate the library. */
export declare function writeEffects(result: WriteEffect, source: Source, relatedRef?: string): Change[];
export declare function uncertainWrite(source: Source, refs: readonly string[]): Change;
export declare class LibraryChanges {
    private sequence;
    get revision(): number;
    private readonly changes;
    private readonly subscribers;
    private readonly lifetime;
    publish(change: Change): void;
    resync(): void;
    private remember;
    /** An unrelated write does not invalidate a previously verified parent. */
    changedSince(ref: string, revision: number): boolean;
    close(): void;
    follow(signal: AbortSignal): AsyncGenerator<ZoteroLibraryChangeView>;
}
export {};
//# sourceMappingURL=library-changes.d.ts.map