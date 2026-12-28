export interface VectorArtifact {
    readonly artifactId: string;
    readonly generation: string;
    readonly chunkIndex: number;
}
export interface PersistentVectorStore {
    read(keys: readonly string[], signal?: AbortSignal): Promise<readonly (Float32Array | undefined)[]>;
    write(keys: readonly string[], vectors: readonly Float32Array[], signal?: AbortSignal): Promise<void>;
    close(): Promise<void>;
}
export declare function createPersistentVectorStore(root: string): PersistentVectorStore;
//# sourceMappingURL=persistent-vector-store.d.ts.map