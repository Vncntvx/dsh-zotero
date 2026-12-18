/**
 * Canonical-directory guards shared by the enrichment and search stores.
 *
 * A store that accepts a root must reject a symlink or non-directory there and
 * verify that its real path equals the configured path, so a planted link
 * cannot redirect a read, delete, or lock outside the owner's directory.
 */
import { lstat, realpath } from 'node:fs/promises';
import { resolve } from 'node:path';
/** Whether `real` is the same canonical directory spelling as `path`. */
export function isSameCanonicalPath(path, real) {
    return resolve(real) === resolve(path);
}
/**
 * Refuse a directory path that is a symlink, not a directory, or reached
 * through a non-canonical spelling. Missing paths throw ENOENT; other stat
 * errors propagate.
 */
export async function assertCanonicalDirectory(path, refuse) {
    const info = await lstat(path);
    if (info.isSymbolicLink() || !info.isDirectory())
        refuse('not-directory');
    if (!isSameCanonicalPath(path, await realpath(path)))
        refuse('not-canonical');
}
//# sourceMappingURL=fs-guards.js.map