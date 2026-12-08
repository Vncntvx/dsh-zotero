import { constants } from 'node:fs';
import { lstat, open, realpath } from 'node:fs/promises';
import { join, resolve } from 'node:path';
const ACTIVE_FILE = 'active.json';
const RELEASE_PATTERN = /^r-[0-9a-f]{32}$/;
export function releaseDirOf(physicalDir, release) {
    if (!RELEASE_PATTERN.test(release))
        throw new Error('The active model release is invalid.');
    return join(physicalDir, 'releases', release);
}
export async function activeModelReleaseOf(physicalDir) {
    const pointer = join(physicalDir, ACTIVE_FILE);
    let handle;
    try {
        handle = await open(pointer, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0));
    }
    catch (error) {
        if (error.code === 'ENOENT')
            return undefined;
        throw error;
    }
    let bytes;
    try {
        const info = await handle.stat();
        if (!info.isFile())
            throw new Error('The active model pointer is not a regular file.');
        bytes = await handle.readFile();
    }
    finally {
        await handle.close();
    }
    const value = JSON.parse(bytes.toString('utf8'));
    if (typeof value !== 'object' ||
        value === null ||
        !('version' in value) ||
        value.version !== 1 ||
        !('release' in value) ||
        typeof value.release !== 'string' ||
        !RELEASE_PATTERN.test(value.release))
        throw new Error('The active model pointer is invalid.');
    const releaseDir = releaseDirOf(physicalDir, value.release);
    const releaseInfo = await lstat(releaseDir);
    if (releaseInfo.isSymbolicLink() || !releaseInfo.isDirectory())
        throw new Error('The active model release is not a regular directory.');
    if (resolve(await realpath(releaseDir)) !== resolve(releaseDir))
        throw new Error('The active model release path is not canonical.');
    return value.release;
}
//# sourceMappingURL=model-active.js.map