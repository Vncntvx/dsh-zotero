/** Directories the control-byte guard scans for text contract. */
export declare const TEXT_ROOTS: readonly string[]

/** File extensions the control-byte guard scans. */
export declare const TEXT_EXTENSIONS: readonly string[]

/** File extensions declared binary under the text roots, so never scanned. */
export declare const BINARY_EXTENSIONS: readonly string[]

/** One focused or disabled test construct found in a spec. */
export interface FocusViolation {
  /** 1-based line the construct occurs on. */
  readonly line: number
  /** The chain spelling as written, e.g. `it.concurrent.only`. */
  readonly construct: string
}

/**
 * Blank comments and string/template bodies while preserving every offset, so
 * matches in the result map to real line numbers.
 * @param source - the file content.
 * @param blankStrings - whether to blank string bodies as well as comments; defaults to true.
 * @returns same-length text with comments and string bodies blanked.
 */
export declare function stripCommentsAndStrings(source: string, blankStrings?: boolean): string

/**
 * Find focused or disabled test constructs — including the chained
 * `it.only.each` / `it.concurrent.only` forms and the unconditional-disable
 * spellings `skipIf(true)` and `runIf(false)`.
 * @param source - the file content.
 * @returns violations ordered by line.
 */
export declare function focusViolationsOf(source: string): FocusViolation[]

/**
 * Extensions present in the given paths that are neither declared text nor
 * declared binary, and are therefore scanned by no guard.
 * @param paths - file paths to inventory.
 * @returns sorted extension names (with the leading dot).
 */
export declare function unscannedExtensionsOf(paths: readonly string[]): string[]

/** One helper whose size exceeds its limit or frozen baseline. */
export interface HelperSizeViolation {
  /** A baselined file grew/shrank, a new helper exceeded its limit, or a baseline path disappeared. */
  readonly kind: 'grown' | 'shrunk' | 'new' | 'stale'
  /** Repo-root-relative helper path. */
  readonly path: string
  /** Actual line count (0 for a stale baseline entry). */
  readonly lines: number
  /** The applicable limit: the frozen baseline for `grown`, the new-helper limit otherwise. */
  readonly limit: number
}

/**
 * Whether one path is a helper subject to the size budget: a TypeScript module
 * under a `helpers/` or `support/` directory.
 * @param path - a path relative to the repository root.
 * @returns true for a helper or module support module.
 */
export declare function isHelperFile(path: string): boolean
export declare function ownershipIssues(sources: Iterable<[string, string]>): string[]

/**
 * Compare helper sizes against the new-helper limit and the frozen baseline.
 * @param entries - `{ path, lines }` for every helper.
 * @param baseline - frozen path → line count; defaults to the repository baseline.
 * @param limit - the new-helper limit; defaults to 300.
 * @returns violations; empty when every helper is within its budget.
 */
export declare function helperSizeViolations(
  entries: readonly { readonly path: string; readonly lines: number }[],
  baseline?: Readonly<Record<string, number>>,
  limit?: number,
): HelperSizeViolation[]

export declare function specSizeViolations(
  entries: readonly { readonly path: string; readonly lines: number }[],
  baseline?: Readonly<Record<string, number>>,
): HelperSizeViolation[]

/**
 * Find imports of an upstream package's unpublished source tree.
 * @param source - the file content.
 * @returns each offending import with its 1-based line and module specifier.
 */
export declare function upstreamSourceImportsOf(
  source: string,
): Array<{ readonly line: number; readonly specifier: string }>

/** One wholesale client-primitives mock, with its 1-based line and module. */
export declare function wholesalePrimitiveMocksOf(
  source: string,
): Array<{ readonly line: number; readonly module: string }>

/**
 * The fetch-ownership violations in one source file, as formatted findings.
 * @param rel - the repo-relative path.
 * @param source - the file's content.
 * @returns one formatted violation per offending line.
 */
export declare function fetchOwnershipIssuesOf(rel: string, source: string): string[]

/**
 * Find jsdom environment directives in host-lane specs.
 * @param source - the file content.
 * @returns each directive with its 1-based line.
 */
export declare function hostJsdomViolationsOf(
  source: string,
): Array<{ readonly line: number; readonly construct: string }>

export declare const ROOT_TEXT_FILES: readonly string[]
export declare const MAX_SPEC_LINES: number
export declare const MAX_HELPER_LINES: number
export declare const HELPER_SIZE_BASELINE: Readonly<Record<string, number>>
export declare function textFiles(base?: string): string[]
export declare function specFiles(base?: string): string[]

/** Mutable module-scope caches or test-only global cleanup exports. */
export declare function moduleStateIssuesOf(rel: string, source: string): string[]
