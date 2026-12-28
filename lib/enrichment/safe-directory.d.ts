/**
 * Domain-facing wrapper around the standalone safe-path resolver. The complete
 * candidate is validated before creation; reads can return a missing path.
 */
import type { SafeDirectoryValidator, SafePathDeps, SafePathOptions } from './safe-directory-path.js';
import { type ZoteroErrorCode } from '../errors.js';
export type SafeDirectoryDeps = SafePathDeps;
export declare const hostSafeDirectoryDeps: SafeDirectoryDeps;
interface SafeDirectoryOptions extends Omit<SafePathOptions, 'deps' | 'refuse'> {
    readonly errorCode: ZoteroErrorCode;
    readonly label: string;
    readonly deps?: SafeDirectoryDeps;
    readonly validator?: SafeDirectoryValidator;
}
/** Resolve one canonical root, translating refusals into a stable domain code. */
export declare function resolveSafeDirectory(options: SafeDirectoryOptions): Promise<string>;
export {};
//# sourceMappingURL=safe-directory.d.ts.map