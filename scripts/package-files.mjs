/** Resolve the file patterns the published package manifest carries. */

import { readdirSync, statSync } from 'node:fs'
import { join, resolve } from 'node:path'

/** @param {string} pattern */
export function isPackPattern(pattern) {
  return /[*?[]/u.test(pattern)
}

/** @param {string} pattern @returns {RegExp} */
function patternRegex(pattern) {
  let source = '^'
  for (let index = 0; index < pattern.length; index += 1) {
    if (pattern.startsWith('**/', index)) {
      source += '(?:.*/)?'
      index += 2
    } else if (pattern.startsWith('**', index)) {
      source += '.*'
      index += 1
    } else if (pattern[index] === '*') {
      source += '[^/]*'
    } else if (pattern[index] === '?') {
      source += '[^/]'
    } else {
      source += pattern[index].replace(/[.*+?^${}()|[\]\\]/gu, '\\$&')
    }
  }
  return new RegExp(`${source}$`, 'u')
}

/** @param {string} base @param {string} prefix */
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
    const matcher = patternRegex(pattern)
    const wildcard = pattern.search(/[*?[]/u)
    const slash = pattern.lastIndexOf('/', wildcard)
    const root = slash === -1 ? '' : pattern.slice(0, slash)
    return regularFiles(baseDir, root).filter((path) => matcher.test(path))
  }
  const full = resolve(baseDir, pattern)
  if (statSync(full).isFile()) return [pattern]
  if (pattern !== 'docs/images/readme') return []
  return readdirSync(full, { withFileTypes: true })
    .filter((entry) => entry.isFile() && /\.(webp|svg|md)$/u.test(entry.name))
    .map((entry) => `${pattern}/${entry.name}`)
}
