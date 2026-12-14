/** Bind emitted artifacts to their complete source, configuration and lock inputs. */
import { createHash } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { readdirSync, readFileSync, existsSync, realpathSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const marker = 'lib/.build-state.json'
/**
 * @param {string} base - package root.
 * @param {string} path - forward-slash relative directory to walk.
 * @returns {string[]} forward-slash relative file paths, or empty when absent.
 */
function filesUnder(base, path) {
  const absolute = join(base, path)
  if (!existsSync(absolute)) return []
  return readdirSync(absolute, { withFileTypes: true }).flatMap((entry) => {
    const child = join(path, entry.name)
    if (entry.isSymbolicLink()) throw new Error(`Build tree contains a symbolic link: ${child}`)
    return entry.isDirectory() ? filesUnder(base, child) : [child.replaceAll('\\', '/')]
  })
}
/**
 * @param {string} base - package root.
 * @param {string[]} paths - forward-slash relative file paths to digest.
 * @returns {{ files: Record<string, string>, digest: string }} path → sha256 map and its digest.
 */
function digestFiles(base, paths) {
  const files = Object.fromEntries(
    [...new Set(paths)].sort().map((path) => [
      path,
      createHash('sha256')
        .update(readFileSync(join(base, path)))
        .digest('hex'),
    ]),
  )
  return { files, digest: createHash('sha256').update(JSON.stringify(files)).digest('hex') }
}
/** @param {string} base - package root. */
function snapshot(base) {
  /** A packed or copied tree records `no-vcs`; Git failures inside a worktree throw. */
  let commit = 'no-vcs'
  /**
   * @param {string[]} args
   */
  const git = (args) =>
    execFileSync('git', args, {
      cwd: base,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
      // The `not a git repository` fallback below reads Git's stderr, and Git
      // localizes that message. Pin the locale so the match holds whatever the
      // caller's environment says; otherwise the documented `no-vcs` path
      // never triggers on a non-English host.
      env: { ...process.env, LC_ALL: 'C', LANG: 'C' },
    }).trim()
  let gitRoot
  try {
    gitRoot = git(['rev-parse', '--show-toplevel'])
  } catch (error) {
    const stderr = String(/** @type {{ stderr?: unknown }} */ (error)?.stderr ?? '')
    const status = /** @type {{ status?: unknown }} */ (error)?.status
    // Git reports a fatal error with exit code 128. With the locale pinned
    // above, only "not a git repository" among those failures means "there is
    // no worktree here"; every other Git failure stays an error.
    if (status !== 128 || !/not a git repository/i.test(stderr))
      throw new Error(
        `build provenance cannot read Git state for ${base}: ${error instanceof Error ? error.message : String(error)}`,
      )
    gitRoot = undefined
  }
  if (gitRoot !== undefined && realpathSync(gitRoot) === realpathSync(base)) {
    // A HEAD read that fails here propagates: the worktree exists but is unreadable.
    commit = git(['rev-parse', 'HEAD'])
  }
  const inputs = digestFiles(
    base,
    [
      ...filesUnder(base, 'src'),
      ...filesUnder(base, 'scripts'),
      'package.json',
      'package-lock.json',
      'tsconfig.json',
      'tsconfig.client.json',
      'tests/fixtures/style-tokens.json',
      'tests/fixtures/harness-client-graph-pin.json',
      'tests/fixtures/harness-mirrored-deps-pin.json',
    ].filter((path) => existsSync(join(base, path))),
  )
  const outputs = digestFiles(base, [
    ...filesUnder(base, 'lib').filter((path) => path !== marker),
    ...filesUnder(base, 'assets/onnxruntime'),
  ])
  /** @type {Record<string, string>} */
  const toolchain = { node: process.version }
  for (const name of ['typescript', 'esbuild']) {
    const path = join(base, 'node_modules', name, 'package.json')
    if (existsSync(path)) toolchain[name] = JSON.parse(readFileSync(path, 'utf8')).version
  }
  return {
    version: 1,
    commit,
    mode: process.env.NODE_ENV ?? 'production',
    toolchain,
    inputs,
    outputs,
  }
}

/** Record digests after the Node, declaration, browser, and asset builds succeed. */
export async function writeBuildState(base = root) {
  const state = snapshot(base)
  if (Object.keys(state.outputs.files).length === 0) throw new Error('No build artifacts to stamp')
  // The marker is read back by every later freshness check, so it must never
  // be observable half-written: a truncated file would read as corrupt
  // provenance and block the next build. Loaded here, not at module scope: the
  // release verify and publish jobs import this module through
  // `release-artifact.mjs` without installing dependencies, and their
  // freshness reads must not require the host package.
  const { writeFileAtomic } = await import('@deepseek-ai/dsh-atomic-write')
  await writeFileAtomic(join(base, marker), `${JSON.stringify(state, null, 2)}\n`, { mode: 0o644 })
  return state
}

/**
 * Decide whether an existing full build can be kept instead of rebuilt.
 *
 * A corrupt or unreadable marker throws rather than passing for stale, so
 * damaged provenance is never silently ignored. `--force` is the recovery
 * entry: it skips the freshness check entirely, because the rebuild replaces
 * `lib/` wholesale and stamps a fresh marker.
 * @param {boolean} forced - whether `--force` was passed.
 * @param {string[]} outputs - package-relative build outputs that must exist.
 * @param {string} [base] - package root.
 * @returns {boolean} true when the build is current and may be kept.
 */
export function fullBuildSatisfied(forced, outputs, base = root) {
  if (forced) return false
  if (buildFreshness(base).kind !== 'fresh') return false
  return outputs.every((output) => existsSync(join(base, output)))
}

/**
 * @typedef {{ kind: 'fresh' } | { kind: 'missing' } | { kind: 'stale' }} BuildFreshness
 */

/**
 * Classify the recorded provenance as fresh, missing, or stale. An unreadable
 * or malformed marker throws.
 * @param {string} [base] - package root.
 * @returns {BuildFreshness} the branchable outcome.
 */
export function buildFreshness(base = root) {
  const path = join(base, marker)
  let raw
  try {
    raw = readFileSync(path, 'utf8')
  } catch (error) {
    if (/** @type {{ code?: unknown }} */ (error)?.code === 'ENOENT') return { kind: 'missing' }
    throw new Error(
      `Build provenance is unreadable: ${error instanceof Error ? error.message : String(error)} — rerun the build with --force to rebuild`,
    )
  }
  let saved
  try {
    saved = JSON.parse(raw)
  } catch (error) {
    throw new Error(
      `Build provenance is corrupt: ${error instanceof Error ? error.message : String(error)} — rerun the build with --force to rebuild`,
    )
  }
  const current = snapshot(base)
  return saved.version === current.version &&
    saved.commit === current.commit &&
    saved.mode === current.mode &&
    JSON.stringify(saved.toolchain) === JSON.stringify(current.toolchain) &&
    saved.inputs?.digest === current.inputs.digest &&
    saved.outputs?.digest === current.outputs.digest
    ? { kind: 'fresh' }
    : { kind: 'stale' }
}

/** Verify the recorded inputs, outputs, toolchain, and build provenance. */
export function assertBuildFresh(base = root) {
  const freshness = buildFreshness(base)
  if (freshness.kind === 'missing')
    throw new Error('Build provenance is missing; run npm run build')
  if (freshness.kind === 'stale')
    throw new Error('Build artifacts are stale or modified; run npm run build')
  return snapshot(base)
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  if (process.argv.includes('--write')) await writeBuildState()
  else assertBuildFresh()
}
