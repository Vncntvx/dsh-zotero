import { ZoteroError } from '../errors.js';
import type { ZoteroFulltextSource } from '../types.js';
import type { FulltextPublicationCheck } from './fulltext-enhancer.js';
import type { FulltextDocument } from './retrieve-fulltext.js';
export interface FulltextSnapshotAccess {
    readonly registry: FulltextSnapshots;
    readonly sessionId: string;
    readonly current: () => boolean;
}
export declare function snapshotExpired(): ZoteroError;
export declare class FulltextSnapshots {
    private generation;
    private readonly entries;
    capture(): () => boolean;
    clear(): void;
    open(access: FulltextSnapshotAccess, source: ZoteroFulltextSource, input: FulltextDocument, valid: FulltextPublicationCheck): string;
    read(access: FulltextSnapshotAccess, source: ZoteroFulltextSource, token: string, signal?: AbortSignal): Promise<FulltextDocument>;
}
//# sourceMappingURL=fulltext-snapshots.d.ts.map