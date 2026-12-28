export interface IndexedDocument {
    readonly artifactId: string;
    readonly sourceId: string;
    readonly generation: string;
    readonly digest: string;
}
export interface IndexedPassage {
    readonly artifactId: string;
    readonly generation: string;
    readonly start: number;
    readonly end: number;
    readonly heading: string;
}
export type IndexOperation = {
    kind: 'known';
    partition: string;
} | {
    kind: 'inspect';
    partition: string;
} | {
    kind: 'rebuild-start';
    path: string;
} | {
    kind: 'rebuild-drop';
} | {
    kind: 'rebuild-stage';
    document: IndexedDocument;
    markdown: string;
} | {
    kind: 'rebuild-commit';
    partition: string;
    cancelled: Int32Array;
} | {
    kind: 'put';
    partition: string;
    document: IndexedDocument;
    markdown: string;
} | {
    kind: 'putMany';
    partition: string;
    documents: readonly {
        document: IndexedDocument;
        markdown: string;
    }[];
    stale?: readonly IndexedDocument[];
} | {
    kind: 'prune';
    partition: string;
    stale: readonly IndexedDocument[];
    cancelled?: Int32Array;
} | {
    kind: 'reconcile-start';
    path: string;
} | {
    kind: 'reconcile-drop';
} | {
    kind: 'reconcile-stage';
    documents: readonly {
        document: IndexedDocument;
        markdown: string;
    }[];
} | {
    kind: 'reconcile-commit';
    partition: string;
    stale: readonly IndexedDocument[];
    cancelled: Int32Array;
} | {
    kind: 'discard';
    root: string;
    artifactId: string;
    expected?: {
        generation: string;
        digest: string;
    };
} | {
    kind: 'match';
    partition: string;
    allowed: readonly IndexedDocument[];
    variants: readonly (readonly string[])[];
    limit: number;
    isolate: boolean;
    scopeKey?: string;
    cancelled?: Int32Array;
};
type WithoutCancellation<T> = T extends unknown ? Omit<T, 'cancelled'> : never;
export type IndexRequest = WithoutCancellation<IndexOperation>;
export type IndexWorkerReply = {
    id: number;
} & ({
    ok: true;
    value: unknown;
} | {
    ok: false;
    message: string;
});
/**
 * Exact token carried across the worker boundary for a retired or foreign
 * index schema; callers compare it for equality.
 */
export declare const PARSED_INDEX_SCHEMA_ERROR = "PARSED_INDEX_SCHEMA_UNSUPPORTED";
/** Human-facing catalog/diagnostic wording for the schema token. */
export declare const PARSED_INDEX_SCHEMA_ERROR_DETAIL = "The parsed index has an unsupported schema version; rebuild the parsed index to replace it.";
export declare function openParsedIndex(path: string): {
    execute: (operation: IndexOperation) => unknown;
    [Symbol.dispose]: () => void;
};
export {};
//# sourceMappingURL=parsed-index-worker.d.ts.map