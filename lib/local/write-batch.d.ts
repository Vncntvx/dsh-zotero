/**
 * Batched item create, tag/membership update, and Trash operations against the Local API.
 */
import type { ZoteroBatchItemsRequest, ZoteroBatchItemsResult } from '../types.js';
import type { WriteDomainDeps } from './write-deps.js';
export declare function previewMetadataBatch(deps: WriteDomainDeps, request: ZoteroBatchItemsRequest, signal?: AbortSignal): Promise<{
    kind: 'metadata';
    approval: import("../types.js").ZoteroMetadataApproval;
    plan: string;
}>;
export declare function batchItems(deps: WriteDomainDeps, request: ZoteroBatchItemsRequest, signal?: AbortSignal): Promise<ZoteroBatchItemsResult>;
//# sourceMappingURL=write-batch.d.ts.map