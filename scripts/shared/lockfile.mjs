import { valid } from 'semver'

/**
 * One lockfile entry's face these helpers read.
 * @typedef {{ version?: string, dependencies?: Record<string, string | undefined>, resolved?: string }} LockfileEntry
 * @typedef {Record<string, LockfileEntry | undefined>} LockfilePackages
 * @typedef {{ path: string, resolved: string }} NonCanonicalResolved
 * @typedef {{ file: string, lock: { packages?: LockfilePackages } }} LockfileInput
 * @typedef {NonCanonicalResolved & { file: string }} LockfileOffender
 */

/**
 * The lockfiles this repository installs from: the package itself and the
 * release-smoke consumer fixture that the install matrix runs `npm ci` on.
 */
export const REPOSITORY_LOCKFILES = [
  'package-lock.json',
  'tests/fixtures/dsh-cli-consumer/package-lock.json',
]

/**
 * Every registry tarball a lockfile would fetch from a host other than npmjs.
 *
 * A mirror in `resolved` makes the install depend on that mirror's availability
 * and byte supply; `integrity` still checks each tarball. Git, file, and link
 * resolutions are outside this registry check.
 * @param {{ packages?: LockfilePackages }} lock - the parsed package-lock.json.
 * @returns {NonCanonicalResolved[]} offending entries in lockfile order.
 */
export function nonCanonicalResolvedHosts(lock) {
  const offenders = []
  for (const [path, entry] of Object.entries(lock.packages ?? {})) {
    const resolved = entry?.resolved
    if (typeof resolved !== 'string' || !/^https?:\/\//u.test(resolved)) continue
    if (!resolved.startsWith('https://registry.npmjs.org/')) offenders.push({ path, resolved })
  }
  return offenders
}

/**
 * Offenders across several lockfiles, tagged with the file each came from.
 * @param {readonly LockfileInput[]} locks - parsed lockfiles and their repo-relative paths.
 * @returns {LockfileOffender[]} offending entries in lockfile order.
 */
export function lockfileOffenders(locks) {
  return locks.flatMap(({ file, lock }) =>
    nonCanonicalResolvedHosts(lock).map((offender) => ({ file, ...offender })),
  )
}

/**
 * Resolve one dependency from a lockfile entry the way Node walks up parents.
 * @param {LockfilePackages} packages - the lockfile's `packages` map, keyed by install path.
 * @param {string} fromPath - the entry path the dependency is asked from.
 * @param {string} name - the dependency name.
 * @returns {string | undefined} the resolved entry path, or undefined when the lock cannot answer.
 */
export function lockedPathOf(packages, fromPath, name) {
  let scope = fromPath
  for (;;) {
    const candidate = scope === '' ? `node_modules/${name}` : `${scope}/node_modules/${name}`
    if (packages[candidate] !== undefined) return candidate
    if (scope === '') return undefined
    const cut = scope.lastIndexOf('node_modules/')
    scope = cut <= 0 ? '' : scope.slice(0, cut - 1)
  }
}
/**
 * Exact Undici version declared by the locked Harness HTTP proxy.
 * @param {{ packages?: LockfilePackages }} lock - the parsed package-lock.json.
 * @returns {string} the exact undici version.
 */
export function lockedProxyUndiciVersion(lock) {
  const packages = lock.packages ?? {}
  const proxy = packages['node_modules/@deepseek-ai/dsh-http-proxy']
  const version = proxy?.dependencies?.undici
  if (typeof version !== 'string' || valid(version) === null)
    throw new Error('locked @deepseek-ai/dsh-http-proxy must declare an exact undici dependency')
  return version
}
