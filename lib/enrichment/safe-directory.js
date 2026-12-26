import { hostSafePathDeps, resolveSafeDirectoryPath } from './safe-directory-path.js';
import { ZoteroError } from '../errors.js';
export const hostSafeDirectoryDeps = hostSafePathDeps;
/** Resolve one canonical root, translating refusals into a stable domain code. */
export async function resolveSafeDirectory(options) {
    const input = {
        configured: options.configured,
        defaultRoot: options.defaultRoot,
        create: options.create,
        readOnly: options.readOnly,
        allowMissing: options.allowMissing,
        privateOwner: options.privateOwner,
        deps: options.deps,
    };
    const refuse = (reason) => {
        throw new ZoteroError(`The ${options.label} is not usable: ${reason}`, options.errorCode);
    };
    return options.validator === undefined
        ? await resolveSafeDirectoryPath({ ...input, refuse })
        : await options.validator.resolve({ ...input, refuse });
}
//# sourceMappingURL=safe-directory.js.map