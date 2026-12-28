import { type DiagnosticSink } from '../diagnostics.js';
import type { ZoteroService } from '../service.js';
import type { SupportedLocalLibrary } from '../types.js';
import { type ParsedArtifactStore, type SourceIndexRecord, type StoredArtifactMeta } from './artifact-store.js';
import { resolveSafeDirectory } from './safe-directory.js';
import type { ZoteroParsedIndexStatusView } from '../contract.js';
type ParsedArtifactMeta = StoredArtifactMeta['meta'];
export type ParsedScope = {
    kind: 'library';
    library: SupportedLocalLibrary;
} | {
    kind: 'collection';
    ref: string;
} | {
    kind: 'artifacts';
    artifactIds: readonly string[];
};
type ParsedProvider = ReturnType<ZoteroService['parsedSearchProvider']>;
type Provider = Omit<ParsedProvider, 'parsedSearchAttachments'> & Partial<Pick<ParsedProvider, 'parsedSearchAttachments'>>;
type SearchRequest = {
    query: string;
    variants?: readonly string[];
    scope: ParsedScope;
    limit: number;
};
type Coverage = {
    status: 'complete' | 'partial' | 'unavailable';
    discovered: number;
    searchable: number;
    stale: number;
    missing: number;
};
interface SearchDependencies {
    readonly store: ParsedArtifactStore;
    readonly sink?: DiagnosticSink | undefined;
    readonly provider: () => Provider;
    readonly probe: (ref: string, record: SourceIndexRecord, meta: ParsedArtifactMeta, signal: AbortSignal) => Promise<boolean>;
}
export declare const PARSED_INDEX_CLOSE_GRACE_MS = 1000;
export declare class ParsedIndex {
    private readonly resolveDirectory;
    private readonly databases;
    private inventories;
    private latestPath?;
    private readonly shutdown;
    private closing;
    private closePromise?;
    private activeSearch;
    private readonly queuedSearches;
    private readonly searchFlights;
    private rebuildProgress?;
    private rebuilding;
    constructor(resolveDirectory?: typeof resolveSafeDirectory);
    private path;
    private existingPath;
    private cleanupDirectory;
    private queueDiscard;
    private retryQueuedDiscards;
    private retireIdle;
    private useDatabase;
    close(): Promise<void>;
    status(store: ParsedArtifactStore, externalSignal: AbortSignal): Promise<ZoteroParsedIndexStatusView>;
    private coverage;
    /**
     * Move an unreadable index off the live path during an explicit rebuild.
     * The original bytes stay beside the index; the rebuild starts fresh.
     */
    private quarantineIndex;
    rebuild(store: ParsedArtifactStore, externalSignal: AbortSignal, authorize: () => void, report?: (done: number, total: number) => void): Promise<void>;
    discard(root: string, artifactId: string, expected?: {
        generation: string;
        digest: string;
    }): Promise<void>;
    private pumpSearches;
    private scheduleSearch;
    search(deps: SearchDependencies, request: SearchRequest, externalSignal: AbortSignal): Promise<{
        query: string;
        queryTerms: string[];
        coverage: Coverage;
        passages: {
            artifactId: string;
            sourceId: string;
            generation: string;
            mode: "free" | "pro";
            fingerprint: string;
            start: number;
            end: number;
            heading: string;
            text: string;
            attachmentRef?: string | undefined;
            itemRef?: string | undefined;
        }[];
    }>;
    publish(store: ParsedArtifactStore, artifactId: string): Promise<void>;
    private indexCurrent;
    private indexCurrentMany;
    private searchInventory;
    private searchActive;
    private libraryEntry;
}
export {};
//# sourceMappingURL=parsed-index.d.ts.map