/**
 * Remove one installed model bundle.
 *
 * Removal uses the installer's cross-process writer lock and its catalog-only
 * ownership rule: the commit marker and pinned files are removed, while files
 * outside the catalog stay in place. Every parent directory of a pinned path
 * must be a real directory, so a planted symlink cannot redirect an unlink
 * outside the bundle. Empty catalog directories are pruned after their files.
 */

import { lstat, readdir, realpath, rmdir, unlink } from 'node:fs/promises'
import { basename, dirname, isAbsolute, join, resolve } from 'node:path'
import { withFileLock } from '@deepseek-ai/dsh-atomic-write'
import { HarnessError } from '@deepseek-ai/dsh-error'
import type { SemanticModelManifest } from '../enrichment-model-catalog.js'
import { assertModelLockPath, safeModelRelativePath } from './model-installation.js'
import { MANIFEST_PATH, SAFE_SEGMENT } from './model-manifest.js'
import { assertCanonicalDirectory } from '../fs-guards.js'
import { lstatOrUndefined } from './model-fs.js'

const LOCK_WAIT_MS = 60_000

/**
 * The machine code every removal failure carries. A removal reaches a caller
 * as the `cause` of a `ZoteroError`, so this code never enters the Zotero
 * vocabulary; it is a `HarnessError` code so a direct caller can still route on
 * `name`/`code` instead of parsing the message.
 */
export const MODEL_REMOVAL_FAILED = 'MODEL_REMOVAL_FAILED'

export class ModelRemovalError extends HarnessError {
  constructor(message: string, options?: { readonly cause?: unknown }) {
    super(message, MODEL_REMOVAL_FAILED, options)
  }
}

interface RemoveModelBundleOptions {
  /** Canonical `<root>/<physicalKey>` directory. */
  readonly dir: string
  readonly expected: SemanticModelManifest
  readonly signal?: AbortSignal
}

interface RemoveModelBundleResult {
  readonly removed: boolean
  readonly removedFiles: number
  readonly removedBytes: number
}

function unsafe(reason: string): never {
  throw new ModelRemovalError(`The model removal path is unsafe: ${reason}`)
}

async function removeEntry(path: string): Promise<{ removed: boolean; bytes: number }> {
  const info = await lstatOrUndefined(path)
  if (info === undefined) return { removed: false, bytes: 0 }
  if (info.isSymbolicLink()) {
    await unlink(path)
    return { removed: true, bytes: 0 }
  }
  if (!info.isFile()) unsafe(`${path} is not a regular file`)
  await unlink(path)
  return { removed: true, bytes: info.size }
}

async function requireRealParents(dir: string, relativePath: string): Promise<void> {
  const segments = relativePath.split('/')
  for (let depth = 1; depth < segments.length; depth++) {
    const path = join(dir, ...segments.slice(0, depth))
    const info = await lstatOrUndefined(path)
    if (info !== undefined && (info.isSymbolicLink() || !info.isDirectory()))
      unsafe(`${path} is not a real directory`)
  }
}

async function removePinnedFiles(
  releaseDir: string,
  files: readonly string[],
  signal: AbortSignal | undefined,
): Promise<{ files: number; bytes: number }> {
  let removedFiles = 0
  let removedBytes = 0
  for (const relativePath of [MANIFEST_PATH, ...files]) {
    signal?.throwIfAborted()
    if (relativePath !== MANIFEST_PATH) await requireRealParents(releaseDir, relativePath)
    const removed = await removeEntry(join(releaseDir, relativePath))
    if (removed.removed) {
      removedFiles++
      removedBytes += removed.bytes
    }
  }
  const directories = new Set<string>()
  for (const relativePath of files) {
    const segments = relativePath.split('/')
    for (let depth = 1; depth < segments.length; depth++)
      directories.add(segments.slice(0, depth).join('/'))
  }
  for (const relativePath of [...directories].sort(
    (left, right) => right.split('/').length - left.split('/').length,
  )) {
    const path = join(releaseDir, relativePath)
    const info = await lstatOrUndefined(path)
    if (info === undefined) continue
    if (info.isSymbolicLink() || !info.isDirectory()) unsafe(`${path} is not a real directory`)
    try {
      await rmdir(path)
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code
      if (code !== 'ENOTEMPTY' && code !== 'EEXIST') throw error
    }
  }
  try {
    await rmdir(releaseDir)
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code
    if (code !== 'ENOTEMPTY' && code !== 'EEXIST') throw error
  }
  return { files: removedFiles, bytes: removedBytes }
}

async function validatePinnedFiles(releaseDir: string, files: readonly string[]): Promise<void> {
  for (const relativePath of files) {
    await requireRealParents(releaseDir, relativePath)
    const path = join(releaseDir, relativePath)
    const info = await lstatOrUndefined(path)
    if (info !== undefined && !info.isSymbolicLink() && !info.isFile())
      unsafe(`${path} is not a regular file`)
  }
}

/**
 * Delete the active pointer and immutable release directories.
 * @param options - the bundle directory, its catalog record, and an abort signal.
 * @returns what was removed; a missing root or bundle is a successful no-op.
 */
export async function removeModelBundle(
  options: RemoveModelBundleOptions,
): Promise<RemoveModelBundleResult> {
  const signal = options.signal
  signal?.throwIfAborted()
  const absoluteDir = resolve(options.dir)
  const physicalKey = basename(absoluteDir)
  const root = dirname(absoluteDir)
  if (!isAbsolute(options.dir) || physicalKey !== options.expected.physicalKey)
    unsafe('the requested directory is not this model’s physical directory')
  if (!SAFE_SEGMENT.test(physicalKey))
    unsafe('the physical model key is not a single safe directory name')

  let canonicalRoot: string
  try {
    canonicalRoot = await realpath(root)
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT')
      return { removed: false, removedFiles: 0, removedBytes: 0 }
    throw error
  }
  signal?.throwIfAborted()
  const rootInfo = await lstatOrUndefined(canonicalRoot)
  if (rootInfo === undefined) return { removed: false, removedFiles: 0, removedBytes: 0 }
  if (rootInfo.isSymbolicLink() || !rootInfo.isDirectory())
    unsafe(`${canonicalRoot} is not a real directory`)

  const canonicalDir = join(canonicalRoot, physicalKey)
  const bundleInfo = await lstatOrUndefined(canonicalDir)
  if (bundleInfo === undefined) return { removed: false, removedFiles: 0, removedBytes: 0 }
  if (bundleInfo.isSymbolicLink() || !bundleInfo.isDirectory())
    unsafe(`${canonicalDir} is not a real directory`)

  const lockFilename = join(canonicalRoot, `${physicalKey}.install`)
  await assertModelLockPath(lockFilename, signal)
  return await withFileLock(
    lockFilename,
    async () => {
      const current = await lstatOrUndefined(canonicalDir)
      if (current === undefined) return { removed: false, removedFiles: 0, removedBytes: 0 }
      if (current.isSymbolicLink() || !current.isDirectory())
        unsafe(`${canonicalDir} is not a real directory`)

      let removedFiles = 0
      let removedBytes = 0
      const pinned = Object.keys(options.expected.files).map(safeModelRelativePath)
      const pointerPath = join(canonicalDir, 'active.json')
      const pointer = await lstatOrUndefined(pointerPath)
      if (pointer !== undefined && (pointer.isSymbolicLink() || !pointer.isFile()))
        unsafe(`${pointerPath} is not a file`)
      const releasesPath = join(canonicalDir, 'releases')
      const releasesInfo = await lstatOrUndefined(releasesPath)
      const releaseDirs: string[] = []
      if (releasesInfo !== undefined) {
        await assertCanonicalDirectory(releasesPath, (reason) =>
          unsafe(
            reason === 'not-canonical'
              ? `${releasesPath} is not canonical`
              : `${releasesPath} is not a real directory`,
          ),
        )
        for (const name of await readdir(releasesPath)) {
          if (!/^r-[0-9a-f]{32}$/.test(name)) continue
          signal?.throwIfAborted()
          const releaseDir = join(releasesPath, name)
          const info = await lstat(releaseDir)
          if (info.isSymbolicLink() || !info.isDirectory())
            unsafe(`${releaseDir} is not a real release directory`)
          await validatePinnedFiles(releaseDir, pinned)
          releaseDirs.push(releaseDir)
        }
      }
      if (pointer !== undefined) {
        await unlink(pointerPath)
        removedFiles += 1
        removedBytes += pointer.size
      }
      for (const releaseDir of releaseDirs) {
        signal?.throwIfAborted()
        const totals = await removePinnedFiles(releaseDir, pinned, signal)
        removedFiles += totals.files
        removedBytes += totals.bytes
      }
      return { removed: removedFiles > 0, removedFiles, removedBytes }
    },
    { waitMs: LOCK_WAIT_MS, ...(signal !== undefined ? { signal } : {}) },
  )
}
