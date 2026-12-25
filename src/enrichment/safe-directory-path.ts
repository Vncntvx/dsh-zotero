/**
 * Domain-independent directory admission for untrusted configured paths.
 *
 * The complete candidate, including any missing suffix, is canonicalized and
 * checked before creation. This module has no plugin-domain imports so the
 * model-installation CLI can load its TypeScript source directly.
 */
import { access, constants, mkdir, realpath, stat } from 'node:fs/promises'
import { homedir, tmpdir } from 'node:os'
import { basename, dirname, isAbsolute, join, resolve, sep } from 'node:path'
import { canonicalizeWatchPath, expandHomePath } from '@deepseek-ai/dsh-home-paths'

/** Filesystem seams, injectable so unit tests never touch the real disk. */
export interface SafePathDeps {
  readonly realpath: (path: string) => Promise<string>
  /** Resolve existing ancestors while preserving the complete missing suffix. */
  readonly canonicalize?: (path: string) => Promise<string>
  readonly stat: (
    path: string,
  ) => Promise<{ isDirectory(): boolean; readonly mode: number; readonly uid: number }>
  readonly currentUid?: () => number | undefined
  readonly access: (path: string, mode: number) => Promise<void>
  readonly mkdir: (path: string) => Promise<void>
  readonly home?: () => string
  readonly temp?: () => string
}

export const hostSafePathDeps: SafePathDeps = {
  realpath,
  canonicalize: canonicalizeWatchPath,
  stat,
  access,
  mkdir: async (path) => {
    await mkdir(path, { recursive: true, mode: 0o700 })
  },
}

const SENSITIVE_USER_DIRS = ['.ssh', '.gnupg'] as const
const SYSTEM_ROOTS = [
  '/etc',
  '/usr',
  '/bin',
  '/sbin',
  '/var',
  '/System',
  '/Library',
  '/Windows',
  '/Program Files',
] as const

async function canonicalOf(path: string, deps: SafePathDeps): Promise<string> {
  if (deps.canonicalize !== undefined) return await deps.canonicalize(path)

  // Injected filesystems retain their own boundary: never consult the host's
  // real disk when a test or caller supplies only realpath/stat/access seams.
  let current = resolve(path)
  const missing: string[] = []
  for (;;) {
    try {
      const canonical = await deps.realpath(current)
      if (missing.length > 0) {
        const info = await deps.stat(canonical)
        if (!info.isDirectory()) throw new Error('the existing ancestor is not a directory')
        await deps.access(canonical, constants.R_OK)
      }
      return join(canonical, ...missing.reverse())
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
      const parent = dirname(current)
      if (parent === current) throw error
      missing.push(basename(current))
      current = parent
    }
  }
}

async function sensitiveRoots(deps: SafePathDeps) {
  const home = await canonicalOf((deps.home ?? homedir)(), deps)
  const temp = await canonicalOf((deps.temp ?? tmpdir)(), deps)
  const system = await Promise.all(SYSTEM_ROOTS.map(async (root) => await canonicalOf(root, deps)))
  const user = await Promise.all(
    SENSITIVE_USER_DIRS.map(async (name) => await canonicalOf(resolve(home, name), deps)),
  )
  return { exact: [sep, home], system, user, temp }
}

function isSensitivePath(
  candidate: string,
  roots: Awaited<ReturnType<typeof sensitiveRoots>>,
): boolean {
  const contains = (root: string) => candidate === root || candidate.startsWith(root + sep)
  // A temp-root exception must not permit the home itself or its credentials.
  if (roots.exact.includes(candidate) || roots.user.some(contains)) return true
  // macOS temporary directories canonically live below /private/var.
  if (contains(roots.temp)) return false
  return roots.system.some(contains)
}

export interface SafePathOptions {
  /** The configured value; empty means the default root. */
  readonly configured: string
  readonly defaultRoot: string
  /** Whether a missing root may be created, including the default root. */
  readonly create: boolean
  /** Inspect readability rather than writability; never create a directory. */
  readonly readOnly?: boolean
  /** Return the safe canonical candidate when it does not exist. */
  readonly allowMissing?: boolean
  /** Parsed evidence must be owned by this user and unwritable by other accounts. */
  readonly privateOwner?: boolean
  readonly deps?: SafePathDeps
  /** Translate one refusal into the caller's domain error. */
  readonly refuse: (reason: string) => never
}

/** Instance-owned validator; only the stable sensitive-root list is cached. */
export interface SafeDirectoryValidator {
  resolve(options: Omit<SafePathOptions, 'deps'>): Promise<string>
  invalidate(): void
}

/** Create one validator whose cached sensitive roots live no longer than it does. */
export function createSafeDirectoryValidator(
  deps: SafePathDeps = hostSafePathDeps,
): SafeDirectoryValidator {
  let rootsPromise: Promise<Awaited<ReturnType<typeof sensitiveRoots>>> | undefined
  const loadRoots = () => {
    rootsPromise ??= sensitiveRoots(deps).catch((error: unknown) => {
      rootsPromise = undefined
      throw error
    })
    return rootsPromise
  }
  return {
    invalidate() {
      rootsPromise = undefined
    },
    async resolve(options) {
      return await resolveWith(options, deps, loadRoots)
    },
  }
}

/** Resolve one canonical root, checking the full path before touching disk. */
export async function resolveSafeDirectoryPath(options: SafePathOptions): Promise<string> {
  return await createSafeDirectoryValidator(options.deps ?? hostSafePathDeps).resolve(options)
}

async function resolveWith(
  options: Omit<SafePathOptions, 'deps'>,
  deps: SafePathDeps,
  loadRoots: () => Promise<Awaited<ReturnType<typeof sensitiveRoots>>>,
): Promise<string> {
  const { refuse } = options
  const trimmed = options.configured.trim()
  const expanded = expandHomePath(trimmed === '' ? options.defaultRoot : trimmed)
  const absolute = isAbsolute(expanded) ? resolve(expanded) : refuse('the path is not absolute')

  const resolvePath = async (path: string): Promise<string> =>
    await canonicalOf(path, deps).catch((error: unknown) =>
      refuse(`the path cannot be resolved (${(error as Error).message})`),
    )
  let canonical = await resolvePath(absolute)
  const roots = await loadRoots().catch((error: unknown) =>
    refuse(`the path cannot be resolved (${(error as Error).message})`),
  )
  const checkPath = (path: string): void => {
    if (!isAbsolute(path)) refuse('the resolved path is not absolute')
    if (isSensitivePath(path, roots)) {
      refuse('the path is a sensitive system or credential directory')
    }
  }
  checkPath(canonical)

  const inspect = async (path: string): Promise<boolean> => {
    const info = await deps.stat(path).catch((error: unknown) => {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return undefined
      return refuse(`the directory could not be inspected (${(error as Error).message})`)
    })
    if (info === undefined) return false
    if (!info.isDirectory()) refuse('the path is not a directory')
    if (options.privateOwner && process.platform !== 'win32') {
      const uid = (deps.currentUid ?? (() => process.getuid?.()))()
      if (uid === undefined || info.uid !== uid || (info.mode & 0o022) !== 0)
        refuse(
          'the directory must be owned by the current user and not writable by group or other users',
        )
      for (let ancestor = dirname(path); ; ancestor = dirname(ancestor)) {
        const parent = await deps.stat(ancestor)
        if (parent.uid !== 0 && parent.uid !== uid && (parent.mode & 0o1000) === 0)
          refuse('an ancestor directory is owned by another user without sticky protection')
        if ((parent.mode & 0o022) !== 0 && (parent.mode & 0o1000) === 0)
          refuse('an ancestor directory is writable by other users without sticky protection')
        if (ancestor === dirname(ancestor)) break
      }
    }
    try {
      await deps.access(path, options.readOnly ? constants.R_OK : constants.R_OK | constants.W_OK)
    } catch (error) {
      refuse(
        `the directory is not ${options.readOnly ? 'readable' : 'writable'} (${(error as Error).message})`,
      )
    }
    return true
  }

  if (await inspect(canonical)) return canonical
  if (!options.create || options.readOnly) {
    if (options.allowMissing) return canonical
    refuse('the directory does not exist (ENOENT)')
  }

  try {
    await deps.mkdir(canonical)
  } catch (error) {
    refuse(
      `could not create ${trimmed === '' ? 'the default directory' : 'the directory'} (${(error as Error).message})`,
    )
  }
  try {
    canonical = await canonicalOf(canonical, deps)
  } catch (error) {
    refuse(`the created path cannot be resolved (${(error as Error).message})`)
  }
  checkPath(canonical)
  if (!(await inspect(canonical))) refuse('the created directory does not exist (ENOENT)')
  return canonical
}
