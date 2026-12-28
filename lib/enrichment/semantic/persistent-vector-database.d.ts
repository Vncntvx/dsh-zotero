interface PersistentVectorDatabase {
    read(keys: readonly string[], cancelled: Int32Array): Promise<readonly (Float32Array | undefined)[]>;
    write(keys: readonly string[], vectors: readonly Float32Array[], cancelled: Int32Array): Promise<void>;
}
export declare function createPersistentVectorDatabase(root: string): PersistentVectorDatabase;
export {};
//# sourceMappingURL=persistent-vector-database.d.ts.map