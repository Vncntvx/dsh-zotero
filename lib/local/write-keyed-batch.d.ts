import { ZoteroError } from '../errors.js';
import type { WriteDomainDeps } from './write-deps.js';
import { type MetadataChange } from './write-metadata.js';
export interface KeyedItemUpdate {
    readonly metadata?: MetadataChange;
    readonly key: string;
    readonly version: number;
    readonly fields: Readonly<Record<string, unknown>>;
}
type KeyedItemVerdict = {
    readonly kind: 'applied';
    readonly key: string;
    readonly version: number;
    readonly unchanged: boolean;
} | {
    readonly kind: 'failed';
    readonly error: ZoteroError;
} | {
    readonly kind: 'unverified';
    readonly version?: number;
};
export declare function writeKeyedItems(deps: WriteDomainDeps, entries: readonly KeyedItemUpdate[], serverId: string, signal?: AbortSignal, revision?: number): Promise<{
    libraryVersion: number;
    verdicts: KeyedItemVerdict[];
}>;
export declare function throwKeyedVerdict(verdict: KeyedItemVerdict): asserts verdict is Extract<KeyedItemVerdict, {
    kind: 'applied';
}>;
export {};
//# sourceMappingURL=write-keyed-batch.d.ts.map