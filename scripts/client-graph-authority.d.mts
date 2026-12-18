/** Modules resolved by the pinned browser platform table. */
export declare const CLIENT_EXTERNALS: readonly string[]
export declare function clientPlatformProblems(
  source: string,
  externals?: readonly string[],
): string[]

/** Shape of one client-graph authority violation. */
export interface ClientGraphViolation {
  readonly kind: 'host-package' | 'host-local' | 'unknown-package'
  readonly key: string
  readonly detail: string
}

/** Allowlist regex for local sources the browser graph may value-import. */
export declare const CLIENT_SAFE_LOCAL: RegExp

/** Resolve-time filter for host-owned packages (schemastery; zod stays external). */
export declare const HOST_ONLY_PACKAGE_RESOLVE: RegExp

/** Metafile-input filter for host-owned packages (schemastery; zod stays external). */
export declare const HOST_ONLY_PACKAGE_INPUT: RegExp

/**
 * The third-party packages the bundle may carry inside itself; everything
 * else must be externalized.
 */
export declare const CLIENT_INLINE_PACKAGES: readonly string[]

/**
 * The package directory a metafile input belongs to, or undefined when the
 * input is not inside a `node_modules` tree. A nested dependency is judged
 * as the package that physically owns the file.
 * @param key - normalized metafile input key.
 * @returns the package name, e.g. `clsx` or `@acme/thing`.
 */
export declare function packageNameOf(key: string): string | undefined

/** Counterpart of tsdown `INLINE_SAFE` at the harness pin tag (verbatim copy). */
export declare const INLINE_SAFE: RegExp

/** Counterpart of tsdown `GENERATED_REMOTE` at the harness pin tag (verbatim copy). */
export declare const GENERATED_REMOTE: RegExp

/** Counterpart of tsdown `VENDORED_LIBRARY` at the harness pin tag (verbatim copy). */
export declare const VENDORED_LIBRARY: RegExp

/**
 * Whether a harness `@deepseek-ai/*` specifier may be inlined into the client bundle.
 * @param specifier - the import specifier as resolved.
 * @returns true when the harness purity rule allows an inline copy.
 */
export declare function isInlineSafeHarness(specifier: string): boolean

/**
 * Classify client-graph inputs against runtime authority.
 * @param inputs - esbuild `metafile.inputs` map.
 * @returns violations for inputs that may not ship in the browser bundle.
 */
export declare function clientGraphViolations(
  inputs: Record<string, unknown> | undefined,
  inlineSafePackages?: ReadonlySet<string>,
): ClientGraphViolation[]

/** Minimal esbuild plugin face this authority plugin implements. */
export interface ClientAuthorityPlugin {
  readonly name: string
  setup(build: {
    onResolve(
      options: { filter: RegExp },
      callback: (args: {
        path: string
        importer: string
      }) => { errors: { text: string }[] } | undefined,
    ): void
    onEnd(
      callback: (result: {
        errors: unknown[]
        metafile?: { inputs?: Record<string, unknown> }
      }) => { errors: { text: string }[] } | undefined,
    ): void
  }): void
}

/**
 * Create the client-graph authority esbuild plugin.
 * @returns plugin that fails host-package resolves and host-local metafile inputs.
 */
export declare function createClientAuthorityPlugin(): ClientAuthorityPlugin

/** Compare complete regular-expression semantics against an immutable pin source. */
export declare function clientMirrorProblems(source: string): string[]

/** Strip a trailing `/client` entry suffix from a package specifier. */
export declare function stripClientSuffix(spec: string): string

/** Whether the host platform table serves a root or `/client` specifier. */
export declare function coversClientSpecifier(name: string): boolean

/**
 * Whether a harness specifier may enter the client graph: a platform external
 * or an inline-safe module at the pinned harness.
 * @param specifier - the import specifier as resolved.
 * @returns true when the specifier is a platform external or inline-safe module.
 */
export declare function isAllowedHarnessClientSpecifier(specifier: string): boolean
