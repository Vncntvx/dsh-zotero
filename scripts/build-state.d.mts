export interface BuildState {
  readonly version: number
  /** The recording worktree's HEAD, or `no-vcs` for a packed or copied tree. Git failures throw. */
  readonly commit: string
  readonly mode: string
  readonly toolchain: Readonly<Record<string, string>>
  readonly inputs: { readonly files: Readonly<Record<string, string>>; readonly digest: string }
  readonly outputs: { readonly files: Readonly<Record<string, string>>; readonly digest: string }
}
export function writeBuildState(base?: string): Promise<BuildState>
/** The build freshness outcome: fresh, missing, or stale. An unreadable or malformed marker throws. */
export type BuildFreshness =
  { readonly kind: 'fresh' } | { readonly kind: 'missing' } | { readonly kind: 'stale' }
export function buildFreshness(base?: string): BuildFreshness
/**
 * Decide whether an existing full build can be kept. `--force` skips the
 * freshness check, so a corrupt marker is recoverable instead of fatal.
 */
export function fullBuildSatisfied(forced: boolean, outputs: string[], base?: string): boolean
export function assertBuildFresh(base?: string): BuildState
