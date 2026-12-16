import type { ZoteroBatchUpdateItemResult, ZoteroMetadataApproval, ZoteroScalarEdit, ZoteroUpdateItemRequest, ZoteroUpdateItemOutcome } from '../types.js';
import type { WriteDomainDeps } from './write-deps.js';
type Data = Record<string, unknown>;
export declare function metadataRows(deps: WriteDomainDeps, keys: string[], serverId: string, signal?: AbortSignal): Promise<import("./item-batch.js").ItemKeyBatchResult<{
    data: Record<string, unknown>;
    version: number;
    itemType: string;
}>>;
export interface MetadataChange {
    edit?: ZoteroScalarEdit;
    ref: string;
    before: Data;
    fields: Data;
    changed: string[];
    cleared: string[];
    membership?: ZoteroBatchUpdateItemResult;
    resolved?: string[];
}
export declare function checkVersion(ref: string, expected: number, actual: unknown): void;
export declare function assertRegularItem(ref: string, before: Data): void;
export declare function metadataChange(ref: string, before: Data, edit: ZoteroScalarEdit | undefined, valid: ReadonlySet<string>): MetadataChange;
export declare function checkExtra(change: MetadataChange, valid: ReadonlySet<string>): void;
export declare function approvalOf(serverId: string, changes: MetadataChange[]): ZoteroMetadataApproval;
export declare function verifyApproval(serverId: string, changes: MetadataChange[], approved?: ZoteroMetadataApproval): void;
export declare function metadataPlan(changes: MetadataChange[], batch: boolean): string;
/** A sparse echo may lack evidence. A contradiction must never be repaired by a later read. */
export declare function metadataProof(change: MetadataChange, data: Data): 'complete' | 'missing' | 'contradiction';
export declare function previewMetadata(deps: WriteDomainDeps, request: ZoteroUpdateItemRequest, signal?: AbortSignal): Promise<{
    kind: 'metadata';
    approval: ZoteroMetadataApproval;
    plan: string;
}>;
export declare function updateMetadata(deps: WriteDomainDeps, request: ZoteroUpdateItemRequest, signal?: AbortSignal): Promise<Exclude<ZoteroUpdateItemOutcome, {
    kind: 'declined';
}>>;
export {};
//# sourceMappingURL=write-metadata.d.ts.map