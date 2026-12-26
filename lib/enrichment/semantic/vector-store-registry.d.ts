import type { PersistentVectorStore } from './persistent-vector-store.js';
export interface PersistentVectorStoreLease {
    readonly store: PersistentVectorStore;
    release(): void;
}
/** Owns stores for the active output root and drains retired roots after readers finish. */
export declare class PersistentVectorStoreRegistry {
    private readonly create;
    private readonly entries;
    private readonly retiredEntries;
    private currentRoot;
    private closed;
    constructor(create: (root: string) => PersistentVectorStore);
    acquire(root: string): Promise<PersistentVectorStoreLease>;
    private selectRoot;
    private retire;
    private entryFor;
    closeAll(): Promise<void>;
    private closeWhenIdle;
}
//# sourceMappingURL=vector-store-registry.d.ts.map