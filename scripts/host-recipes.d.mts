/**
 * Types for `scripts/host-recipes.mjs`, driven by `tests/unit/tooling/host-recipes`.
 * @module dsh-zotero/scripts/host-recipes
 */

/** One recorded rule: the declarations a stylesheet stated when the baseline was written. */
export interface RecordedRule {
  /** The canonical selector list, as `scripts/shared/css-syntax.mjs` prints it. */
  readonly selector: string
  /** The enclosing at-rule preludes, outermost first; empty at the top level. */
  readonly atRules?: readonly string[]
  /** The recorded property → value pairs. */
  readonly declarations: Readonly<Record<string, string>>
}

/** A host rule the plugin mirrors, read at the pin. */
export interface HostRule extends RecordedRule {
  /** The harness client package directory, e.g. `ui-primitives`. */
  readonly component: string
  /** The stylesheet path inside that package. */
  readonly path: string
}

/** The plugin rule that takes properties from a host rule. */
export interface MirrorRule extends RecordedRule {
  /** The plugin stylesheet, repo-relative. */
  readonly file: string
  /** Per taken property: why the plugin's value intentionally differs from the host's. */
  readonly differences?: Readonly<Record<string, string>>
}

/** One mirrored host treatment. */
export interface Recipe {
  readonly id: string
  /** What the recipe establishes, for the reader who has to decide it again. */
  readonly purpose: string
  readonly host: readonly HostRule[]
  readonly mirrors: readonly MirrorRule[]
}

/** The baseline fixture. */
export interface RecipeBaseline {
  /** The pinned harness version the host half was read from. */
  readonly harness: string
  readonly recipes: readonly Recipe[]
}

/** Reads one host stylesheet at the pin, or returns `undefined` when no source has it. */
export type HostReader = (entry: { component: string; path: string }) => string | undefined

/**
 * The declarations of one rule, keyed by property.
 * @returns the declarations, or `undefined` when no rule matches.
 */
export declare function declarationsOfRule(
  css: string,
  rule: { selector: string; atRules?: readonly string[] },
): Record<string, string> | undefined

/**
 * The declarations with a `font` shorthand spelled out as size and leading; a
 * longhand the rule also states wins over the shorthand's component.
 */
export declare function longhands(declarations: Record<string, string>): Record<string, string>

/** One line per recorded declaration the stylesheet changed or no longer states. */
export declare function declarationDrift(
  recorded: Record<string, string>,
  actual: Record<string, string>,
): string[]

/**
 * A reader for host sources at the pin: the installed registry package when it
 * carries the pin, otherwise the sibling checkout's pin tag.
 * @param run - runs one git command and returns its stdout.
 * @param harnessRoot - the sibling checkout.
 */
export declare function hostReaderAt(
  pin: string,
  run: (args: readonly string[]) => string,
  harnessRoot: string,
): HostReader

/**
 * The baseline describing the pin, with every host rule's complete
 * declarations re-read; the mirror half is left as recorded.
 */
export declare function refreshHost(
  fixture: RecipeBaseline,
  pin: string,
  readHost: HostReader,
): RecipeBaseline

/**
 * The baseline with the properties the mirrors take re-read; only recorded
 * properties are refreshed.
 */
export declare function acceptMirrors(
  fixture: RecipeBaseline,
  readPlugin: (file: string) => string,
): RecipeBaseline

/** Writes a baseline in the repository's format, so a refresh leaves `format:check` green. */
export declare function writeBaseline(
  fixturePath: string,
  fixture: RecipeBaseline,
  note: string,
): Promise<void>

/**
 * Compare the baseline with the pin, with both sets of stylesheets, and each
 * mirror with the host declarations recorded for its recipe.
 * @returns the drift, the host rules no source supplied, and the rules compared.
 */
export declare function recipeDrift(
  fixture: RecipeBaseline,
  options: { pin: string; readHost: HostReader; readPlugin: (file: string) => string },
): { problems: string[]; unverified: string[]; checked: number }
