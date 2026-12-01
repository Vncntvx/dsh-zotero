/** Resolve the file patterns the published package manifest carries. */

import { existsSync, readdirSync, statSync } from 'node:fs'
import { join, matchesGlob, resolve } from 'node:path'

/** @param {string} pattern */
export function isPackPattern(pattern) {
  return /[*?[]/u.test(pattern)
}

/** @param {string} base @param {string} prefix @returns {string[]} */
function regularFiles(base, prefix = '') {
  return readdirSync(join(base, prefix), { withFileTypes: true }).flatMap((entry) => {
    const path = prefix ? `${prefix}/${entry.name}` : entry.name
    if (entry.isSymbolicLink()) throw new Error(`Package inputs cannot contain links: ${path}`)
    return entry.isDirectory() ? regularFiles(base, path) : [path]
  })
}

/**
 * Expand one package `files` entry into regular files. Directory entries keep
 * their existing special handling for the README image gallery.
 * @param {string} pattern
 * @param {string} baseDir
 * @returns {string[]}
 */
export function declaredPackFiles(pattern, baseDir) {
  if (isPackPattern(pattern)) {
    const wildcard = pattern.search(/[*?[]/u)
    const slash = pattern.lastIndexOf('/', wildcard)
    const root = slash === -1 ? '' : pattern.slice(0, slash)
    if (!existsSync(join(baseDir, root))) return []
    return regularFiles(baseDir, root).filter((path) => matchesGlob(path, pattern))
  }
  const full = resolve(baseDir, pattern)
  if (!existsSync(full)) return []
  if (statSync(full).isFile()) return [pattern]
  if (pattern !== 'docs/images/readme') return []
  return readdirSync(full, { withFileTypes: true })
    .filter((entry) => entry.isFile() && /\.(webp|svg|md)$/u.test(entry.name))
    .map((entry) => `${pattern}/${entry.name}`)
}
