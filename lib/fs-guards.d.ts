/**
 * Canonical-directory guards shared by the enrichment and search stores.
 *
 * A store that accepts a root must reject a symlink or non-directory there and
 * verify that its real path equals the configured path, so a planted link
 * cannot redirect a read, delete, or lock outside the owner's directory.
 */
/** Whether `real` is the same canonical directory spelling as `path`. */
export declare function isSameCanonicalPath(path: string, real: string): boolean;
/** Why a configured root was refused as a directory target. */
export type CanonicalDirectoryRefusal = 'not-directory' | 'not-canonical';
/**
 * Refuse a directory path that is a symlink, not a directory, or reached
 * through a non-canonical spelling. Missing paths throw ENOENT; other stat
 * errors propagate.
 */
export declare function assertCanonicalDirectory(path: string, refuse: (reason: CanonicalDirectoryRefusal) => never): Promise<void>;
//# sourceMappingURL=fs-guards.d.ts.map