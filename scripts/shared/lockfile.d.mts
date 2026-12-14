/** One lockfile entry's face the shared helpers read. */
export type LockfileEntry = {
  version?: string
  dependencies?: Record<string, string | undefined>
  resolved?: string
}

/** The lockfile's `packages` map, keyed by install path. */
export type LockfilePackages = Record<string, LockfileEntry | undefined>

/** One registry tarball a lockfile would fetch from a non-canonical host. */
export type NonCanonicalResolved = { path: string; resolved: string }

/** One parsed lockfile and its repo-relative path. */
export type LockfileInput = { file: string; lock: { packages?: LockfilePackages } }

/** One non-canonical registry entry tagged with the lockfile it came from. */
export type LockfileOffender = NonCanonicalResolved & { file: string }

/** The lockfiles this repository installs from. */
export declare const REPOSITORY_LOCKFILES: readonly string[]

/** Offenders across several lockfiles, tagged with each file. */
export declare function lockfileOffenders(locks: readonly LockfileInput[]): LockfileOffender[]

/** Resolve one dependency from a lockfile entry the way Node walks up parents. */
export declare function lockedPathOf(
  packages: LockfilePackages,
  fromPath: string,
  name: string,
): string | undefined

/** Exact Undici version declared by the locked Harness HTTP proxy. */
export declare function lockedProxyUndiciVersion(lock: { packages?: LockfilePackages }): string

/** Every registry tarball a lockfile would fetch from a host other than npmjs. */
export declare function nonCanonicalResolvedHosts(lock: {
  packages?: LockfilePackages
}): NonCanonicalResolved[]
