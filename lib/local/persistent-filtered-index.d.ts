import type { FilteredIndex } from './search-index.js';
import type { ZoteroSearchRequest } from '../types.js';
interface ListingRevision {
    serverId: string;
    libraryVersion: number;
    fetchedAt: number;
}
/** Persist filtered index snapshots with the server id and library revision that produced them. */
export declare class FilteredSearchIndexStore {
    private readonly root;
    private readonly counts;
    constructor(root: string);
    private withDatabase;
    private prepareFile;
    private useDatabase;
    matchesKeys(key: string, expected: ListingRevision, keys: readonly string[]): Promise<boolean>;
    readPage(key: string, expected: ListingRevision, request: Pick<ZoteroSearchRequest, 'yearFrom' | 'yearTo' | 'hasAttachment' | 'limit' | 'offset'>): Promise<{
        keys: string[];
        total: number;
    } | undefined>;
    readRevision(key: string): Promise<ListingRevision | undefined>;
    write(key: string, value: FilteredIndex): Promise<void>;
    readSnapshot(kind: string, key: string): Promise<unknown>;
    deleteSnapshot(kind: string, key: string): Promise<void>;
    writeSnapshot(kind: string, key: string, value: unknown, revision?: {
        readonly serverId: string;
        readonly libraryVersion: number;
    }): Promise<void>;
}
export {};
//# sourceMappingURL=persistent-filtered-index.d.ts.map