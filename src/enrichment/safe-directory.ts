/**
 * Domain-facing wrapper around the standalone safe-path resolver. The complete
 * candidate is validated before creation; reads can return a missing path.
 */
import type {
  SafeDirectoryValidator,
  SafePathDeps,
  SafePathOptions,
} from './safe-directory-path.js'
import { hostSafePathDeps, resolveSafeDirectoryPath } from './safe-directory-path.js'
import { ZoteroError, type ZoteroErrorCode } from '../errors.js'

export type SafeDirectoryDeps = SafePathDeps
export const hostSafeDirectoryDeps: SafeDirectoryDeps = hostSafePathDeps

interface SafeDirectoryOptions extends Omit<SafePathOptions, 'deps' | 'refuse'> {
  readonly errorCode: ZoteroErrorCode
  readonly label: string
  readonly deps?: SafeDirectoryDeps
  readonly validator?: SafeDirectoryValidator
}

/** Resolve one canonical root, translating refusals into a stable domain code. */
export async function resolveSafeDirectory(options: SafeDirectoryOptions): Promise<string> {
  const input = {
    configured: options.configured,
    defaultRoot: options.defaultRoot,
    create: options.create,
    readOnly: options.readOnly,
    allowMissing: options.allowMissing,
    privateOwner: options.privateOwner,
    deps: options.deps,
  }
  const refuse = (reason: string): never => {
    throw new ZoteroError(`The ${options.label} is not usable: ${reason}`, options.errorCode)
  }
  return options.validator === undefined
    ? await resolveSafeDirectoryPath({ ...input, refuse })
    : await options.validator.resolve({ ...input, refuse })
}
