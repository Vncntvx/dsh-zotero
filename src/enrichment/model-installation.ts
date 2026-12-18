/**
 * One shared, transactional installation for a pinned semantic model bundle.
 *
 * Host and CLI installers supply their own transport. This module owns the
 * cross-process writer lock, private staging, exact byte/hash validation, the
 * catalog-only publication whitelist, and the manifest commit marker. Its only
 * non-relative runtime imports are bare packages (the atomic-write seam and the
 * `HarnessError` base), so the CLI can load its TypeScript source directly with
 * Node's native type stripping.
 */
import { createHash, randomUUID } from 'node:crypto'
import { constants } from 'node:fs'
import {
  lstat,
  mkdir,
  mkdtemp,
  open as openFile,
  readdir,
  realpath,
  rename,
  rmdir,
  unlink,
} from 'node:fs/promises'
import { basename, dirname, isAbsolute, join, resolve } from 'node:path'
import { withFileLock, writeFileAtomic } from '@deepseek-ai/dsh-atomic-write'
import { HarnessError } from '@deepseek-ai/dsh-error'
import type { SemanticModelManifest } from '../enrichment-model-catalog.js'
import {
  catalogFilePinsOf,
  MANIFEST_MAX_BYTES,
  MANIFEST_PATH,
  READ_CHUNK_BYTES,
  unsafeRelativePathReason,
} from './model-manifest.js'
import { identityOf, lstatOrUndefined } from './model-fs.js'
import { isSameCanonicalPath } from '../fs-guards.js'
import { activeModelReleaseOf, releaseDirOf } from './model-active.js'

const LOCK_WAIT_MS = 60_000

/**
 * The machine code every installation failure carries. `runInstall` hands the
 * failure to its caller inside a `ZoteroError`, so the code stays out of the
 * Zotero vocabulary; `HarnessError` is what lets a direct caller route on
 * `name`/`code` instead of parsing the message.
 */
export const MODEL_INSTALLATION_FAILED = 'MODEL_INSTALLATION_FAILED'

export class ModelInstallationError extends HarnessError {
  constructor(message: string, options?: { readonly cause?: unknown }) {
    super(message, MODEL_INSTALLATION_FAILED, options)
  }
}

export interface ModelInstallationFile {
  readonly path: string
  readonly bytes: number
  readonly sha256: string
}

export type { BundleFileIdentity } from './model-fs.js'
import type { BundleFileIdentity } from './model-fs.js'

export interface BundlePathSnapshot {
  readonly relativePath: string
  readonly path: string
  readonly identity?: BundleFileIdentity
}

export interface BundleSnapshot {
  readonly dir: string
  readonly catalogFingerprint: string
  readonly identityFingerprint: string
  readonly directories: readonly BundlePathSnapshot[]
  readonly manifest: BundlePathSnapshot
  readonly files: readonly BundlePathSnapshot[]
}

export interface BundleInspection {
  readonly kind: 'ready' | 'missing' | 'corrupt'
  readonly snapshot: BundleSnapshot
  readonly totalBytes: number
  readonly presentBytes: number
  readonly verifiedBytes: number
  readonly reason?: string
  readonly manifest: {
    readonly kind: 'valid' | 'missing' | 'corrupt'
    readonly reason?: string
  }
  readonly files: readonly {
    readonly relativePath: string
    readonly kind: 'valid' | 'missing' | 'corrupt'
    readonly bytes: number
    readonly sha256?: string
    readonly reason?: string
  }[]
}

export interface ModelBundleTarget {
  readonly dir: string
  readonly expected: SemanticModelManifest
}

export interface ModelBundleInspectorPort {
  snapshot(
    target: ModelBundleTarget,
    options?: { readonly signal?: AbortSignal },
  ): Promise<BundleSnapshot>
  inspect(
    target: ModelBundleTarget,
    options?: { readonly forceHash?: boolean; readonly signal?: AbortSignal },
  ): Promise<BundleInspection>
}

interface ModelInstallationOptions {
  /** Canonical `<root>/<physicalKey>` directory. */
  readonly dir: string
  readonly expected: SemanticModelManifest
  readonly inspector: ModelBundleInspectorPort
  readonly force?: boolean
  readonly signal?: AbortSignal
  /** Write exactly this pinned file under the owned staging directory. */
  readonly transfer: (
    file: ModelInstallationFile,
    stagingDir: string,
    signal: AbortSignal,
  ) => Promise<void>
  /**
   * Remove the private staging directory after publication; injectable so a
   * spec can exercise the cleanup-failure arm without a hostile filesystem.
   */
  readonly cleanup?: (stagingDir: string) => Promise<void>
}

interface ModelInstallationResult {
  readonly status: 'installed' | 'already-ready'
  readonly dir: string
  /** Cleanup failure after a committed publication; never turns success into failure. */
  readonly cleanupError?: unknown
}

interface MutableResult {
  status: 'installed' | 'already-ready'
  dir: string
  cleanupError?: unknown
}

function unsafe(reason: string): never {
  throw new ModelInstallationError(`The model installation path is unsafe: ${reason}`)
}

function check(signal: AbortSignal | undefined): void {
  signal?.throwIfAborted()
}

function sameIdentity(a: BundleFileIdentity, b: BundleFileIdentity): boolean {
  return (
    a.dev === b.dev &&
    a.ino === b.ino &&
    a.size === b.size &&
    a.mtimeMs === b.mtimeMs &&
    a.ctimeMs === b.ctimeMs
  )
}

/** Reject symlinks and non-directories, including after a racing creation. */
async function assertDirectory(
  path: string,
  create: boolean,
  signal: AbortSignal | undefined,
): Promise<void> {
  check(signal)
  let info = await lstatOrUndefined(path)
  if (info === undefined) {
    if (!create) throw new ModelInstallationError(`The model directory is missing: ${path}`)
    try {
      await mkdir(path)
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error
    }
    check(signal)
    info = await lstatOrUndefined(path)
  }
  if (info === undefined || info.isSymbolicLink() || !info.isDirectory())
    unsafe(`${path} is not a regular directory`)
  const canonical = await realpath(path)
  check(signal)
  if (!isSameCanonicalPath(path, canonical)) unsafe(`${path} is not canonical`)
}

async function assertRegularFile(
  path: string,
  signal: AbortSignal | undefined,
): Promise<BundleFileIdentity> {
  check(signal)
  const info = await lstat(path)
  if (info.isSymbolicLink() || !info.isFile()) unsafe(`${path} is not a regular file`)
  return identityOf(info)
}

export async function assertModelLockPath(
  filename: string,
  signal: AbortSignal | undefined,
): Promise<void> {
  for (const path of [filename, `${filename}.lock`]) {
    check(signal)
    const info = await lstatOrUndefined(path)
    if (info !== undefined && (info.isSymbolicLink() || !info.isFile()))
      unsafe(`${path} is not a regular lock file`)
  }
}

export function safeModelRelativePath(value: string): string {
  if (
    typeof value !== 'string' ||
    value === '' ||
    value.startsWith('/') ||
    unsafeRelativePathReason(value) !== undefined
  ) {
    unsafe(`invalid relative path ${String(value)}`)
  }
  return value
}

function fileListOf(expected: SemanticModelManifest): Map<string, ModelInstallationFile> {
  // The shared rule; this module only supplies its own error class.
  return catalogFilePinsOf(expected, unsafe)
}

function markerOf(expected: SemanticModelManifest): {
  readonly bytes: Uint8Array
  readonly file: ModelInstallationFile
} {
  const bytes = new TextEncoder().encode(JSON.stringify(expected))
  if (bytes.byteLength === 0 || bytes.byteLength > MANIFEST_MAX_BYTES)
    unsafe('the catalog manifest is too large')
  return {
    bytes,
    file: {
      path: MANIFEST_PATH,
      bytes: bytes.byteLength,
      sha256: createHash('sha256').update(bytes).digest('hex'),
    },
  }
}

function parentsOf(relativePath: string): readonly string[] {
  const segments = relativePath.split('/')
  return segments.slice(0, -1).map((_, index) => segments.slice(0, index + 1).join('/'))
}

/** Verify the same open file descriptor before and after hashing. */
async function hashStagedFile(
  path: string,
  file: ModelInstallationFile,
  signal: AbortSignal | undefined,
): Promise<BundleFileIdentity> {
  const pre = await assertRegularFile(path, signal)
  const handle = await openFile(path, constants.O_RDONLY | constants.O_NOFOLLOW)
  let failure: unknown
  let opened: BundleFileIdentity | undefined
  try {
    opened = identityOf(await handle.stat())
    if (!sameIdentity(pre, opened)) unsafe(`${path} changed before hashing`)
    const hash = createHash('sha256')
    const buffer = Buffer.alloc(READ_CHUNK_BYTES)
    let bytes = 0
    for (;;) {
      check(signal)
      const { bytesRead } = await handle.read(buffer, 0, buffer.length, null)
      if (bytesRead === 0) break
      bytes += bytesRead
      if (bytes > file.bytes) unsafe(`${path} exceeds its pinned size`)
      hash.update(buffer.subarray(0, bytesRead))
      check(signal)
    }
    if (bytes !== file.bytes || hash.digest('hex') !== file.sha256)
      unsafe(`${path} does not match its pinned bytes and SHA-256`)
    const post = identityOf(await handle.stat())
    if (!sameIdentity(opened, post)) unsafe(`${path} changed while hashing`)
    return post
  } catch (error) {
    failure = signal?.aborted ? signal.reason : error
  } finally {
    try {
      await handle.close()
    } catch (error) {
      if (failure === undefined) failure = error
    }
  }
  throw failure
}

/** The private stage may contain only catalog files, their parents, and the marker. */
async function verifyStageTree(
  stage: string,
  files: ReadonlyMap<string, ModelInstallationFile>,
  includeManifest: boolean,
  signal: AbortSignal | undefined,
): Promise<void> {
  const allowedFiles = new Set(files.keys())
  if (includeManifest) allowedFiles.add(MANIFEST_PATH)
  const allowedDirectories = new Set<string>()
  for (const path of allowedFiles)
    for (const parent of parentsOf(path)) allowedDirectories.add(parent)
  const walk = async (current: string, relative: string): Promise<void> => {
    check(signal)
    const entries = await readdir(current, { withFileTypes: true })
    for (const entry of entries) {
      const childRelative = relative === '' ? entry.name : `${relative}/${entry.name}`
      const child = join(current, entry.name)
      if (entry.isSymbolicLink()) {
        // Refuse symlinks planted at catalog paths. An unexpected symlink under
        // a predictable temp name is not followed or unlinked; owned writes use
        // exclusive random names, and the tree walk ignores it.
        if (allowedFiles.has(childRelative) || allowedDirectories.has(childRelative))
          unsafe(`${child} is a symbolic link`)
        continue
      }
      if (entry.isDirectory()) {
        if (!allowedDirectories.has(childRelative)) unsafe(`${child} is not a catalog directory`)
        await walk(child, childRelative)
      } else if (entry.isFile() && allowedFiles.has(childRelative)) {
        await assertRegularFile(child, signal)
      } else {
        unsafe(`${child} is not an owned catalog file`)
      }
    }
  }
  await walk(stage, '')
  check(signal)
}

/** Remove only the random private directory and entries inside it, without following links. */
async function cleanupStage(stage: string): Promise<void> {
  const initial = await lstatOrUndefined(stage)
  if (initial === undefined) return
  if (initial.isSymbolicLink() || !initial.isDirectory()) {
    await unlink(stage)
    return
  }
  const remove = async (current: string): Promise<void> => {
    const info = await lstatOrUndefined(current)
    if (info === undefined) return
    if (info.isSymbolicLink() || !info.isDirectory()) {
      await unlink(current)
      return
    }
    const canonical = await realpath(current)
    if (!isSameCanonicalPath(current, canonical))
      throw new ModelInstallationError(`The staging directory is not canonical: ${current}`)
    for (const entry of await readdir(current, { withFileTypes: true })) {
      const child = join(current, entry.name)
      if (entry.isDirectory()) await remove(child)
      else await unlink(child)
    }
    await rmdir(current)
  }
  await remove(stage)
}

interface InstallContext {
  readonly options: ModelInstallationOptions
  readonly canonicalRoot: string
  readonly canonicalDir: string
  readonly lockFilename: string
  readonly files: ReadonlyMap<string, ModelInstallationFile>
  readonly markerBytes: Uint8Array
  readonly marker: ModelInstallationFile
  readonly workSignal: AbortSignal
  readonly stage: { path?: string; release?: string; releasesDir?: string }
}

async function installUnderLock(context: InstallContext): Promise<MutableResult> {
  const { options, canonicalRoot, canonicalDir, lockFilename } = context
  const signal = options.signal
  check(signal)
  await assertDirectory(canonicalRoot, false, signal)
  await assertModelLockPath(lockFilename, signal)
  await assertDirectory(canonicalDir, true, signal)
  const activeRelease = await activeModelReleaseOf(canonicalDir)
  const activeDir =
    activeRelease === undefined
      ? join(canonicalDir, 'releases', 'r-not-installed')
      : releaseDirOf(canonicalDir, activeRelease)
  const target: ModelBundleTarget = { dir: activeDir, expected: options.expected }
  if (options.force !== true) {
    const current = await options.inspector.inspect(target, { forceHash: true, signal })
    check(signal)
    if (current.kind === 'ready') return { status: 'already-ready', dir: activeDir }
  }
  const releasesDir = join(canonicalDir, 'releases')
  await assertDirectory(releasesDir, true, signal)
  context.stage.releasesDir = releasesDir
  const stage = await mkdtemp(join(releasesDir, '.stage-'))
  context.stage.path = stage
  check(signal)
  await assertDirectory(stage, false, signal)
  const canonicalStage = await realpath(stage)
  if (!isSameCanonicalPath(stage, canonicalStage))
    unsafe('the private staging directory is not canonical')
  for (const file of context.files.values()) {
    check(signal)
    await mkdir(dirname(join(stage, file.path)), { recursive: true })
    check(signal)
    await options.transfer(file, stage, context.workSignal)
  }
  check(signal)
  await verifyStageTree(stage, context.files, false, signal)
  for (const [path, file] of context.files) {
    check(signal)
    await hashStagedFile(join(stage, path), file, signal)
  }
  check(signal)
  await writeFileAtomic(join(stage, MANIFEST_PATH), context.markerBytes, {
    mode: 0o600,
    dirMode: 0o700,
  })
  check(signal)
  await verifyStageTree(stage, context.files, true, signal)
  await hashStagedFile(join(stage, MANIFEST_PATH), context.marker, signal)

  const release = `r-${randomUUID().replaceAll('-', '')}`
  const releaseDir = releaseDirOf(canonicalDir, release)
  check(signal)
  await rename(stage, releaseDir)
  context.stage.release = release
  check(signal)
  try {
    await writeFileAtomic(
      join(canonicalDir, 'active.json'),
      JSON.stringify({ version: 1, release }),
      { mode: 0o600, dirMode: 0o700 },
    )
  } catch (error) {
    if ((await activeModelReleaseOf(canonicalDir)) !== release) throw error
  }
  if (activeRelease !== undefined && activeRelease !== release) {
    try {
      await cleanupStage(releaseDirOf(canonicalDir, activeRelease))
    } catch (cleanupError) {
      return { status: 'installed', dir: releaseDir, cleanupError }
    }
  }
  return { status: 'installed', dir: releaseDir }
}

/**
 * Install or join one pinned bundle under a 60-second cross-process writer lock.
 * A transport failure never publishes a marker; a completed marker commit is a
 * real success even if the caller cancels during the final atomic rename.
 */
export async function installModelBundle(
  options: ModelInstallationOptions,
): Promise<ModelInstallationResult> {
  const signal = options.signal
  check(signal)
  const files = fileListOf(options.expected)
  const { bytes: markerBytes, file: marker } = markerOf(options.expected)
  const absoluteDir = resolve(options.dir)
  const physicalKey = basename(absoluteDir)
  const root = dirname(absoluteDir)
  if (!isAbsolute(options.dir) || physicalKey !== options.expected.physicalKey)
    unsafe('the requested directory is not this model’s physical directory')
  const canonicalRoot = await realpath(root)
  check(signal)
  await assertDirectory(canonicalRoot, false, signal)
  const canonicalDir = join(canonicalRoot, physicalKey)
  const lockFilename = join(canonicalRoot, `${physicalKey}.install`)
  const workSignal = signal ?? new AbortController().signal
  const context: InstallContext = {
    options,
    canonicalRoot,
    canonicalDir,
    lockFilename,
    files,
    markerBytes,
    marker,
    workSignal,
    stage: {},
  }
  let outcome: MutableResult | undefined
  let failure: unknown
  let failed = false
  try {
    let entered = false
    try {
      outcome = await withFileLock(
        lockFilename,
        async () => {
          entered = true
          return await installUnderLock(context)
        },
        { waitMs: LOCK_WAIT_MS, ...(signal !== undefined ? { signal } : {}) },
      )
    } catch (error) {
      // Public lock acquisition may replace a caller's reason with AbortError.
      // An error from inside the owned operation must remain its actual error.
      if (!entered && signal?.aborted) throw signal.reason
      throw error
    }
  } catch (error) {
    failed = true
    failure = signal?.aborted ? signal.reason : error
  }
  let cleanupError: unknown
  try {
    if (context.stage.path !== undefined)
      await (options.cleanup ?? cleanupStage)(context.stage.path)
    if (
      failed &&
      context.stage.release !== undefined &&
      (await activeModelReleaseOf(canonicalDir)) !== context.stage.release
    )
      await cleanupStage(releaseDirOf(canonicalDir, context.stage.release))
    if (failed && context.stage.releasesDir !== undefined) {
      try {
        await rmdir(context.stage.releasesDir)
      } catch (error) {
        const code = (error as NodeJS.ErrnoException).code
        if (code !== 'ENOENT' && code !== 'ENOTEMPTY' && code !== 'EEXIST') throw error
      }
    }
  } catch (error) {
    cleanupError = error
  }
  if (outcome !== undefined && cleanupError !== undefined) outcome.cleanupError = cleanupError
  if (!failed) {
    // The bundle is committed. A cleanup failure is reported on the outcome —
    // the caller surfaces it as a warning — because the installed files are
    // ready and telling the user the installation failed would be false. This
    // used to throw here, which made `installModelBundle` reject after a
    // successful commit and left the success branch that reads
    // `result.cleanupError` unreachable.
    if (outcome === undefined) throw new ModelInstallationError('The installation did not settle')
    return outcome
  }
  if (cleanupError !== undefined && !signal?.aborted) {
    if (failure instanceof ModelInstallationError)
      throw new AggregateError([failure, cleanupError], 'Model installation and cleanup failed')
    throw cleanupError
  }
  throw failure
}
