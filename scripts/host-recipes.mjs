/**
 * The host recipes this plugin mirrors, pinned to the harness tag.
 *
 * The document pane's status line, clickable text link, and settings caution
 * panel mirror host treatments without shared recipes. The token snapshot lists
 * only names, so `tests/fixtures/host-recipes.json` records each host rule's
 * complete declarations at the pin and the properties each plugin rule takes.
 * The check verifies that:
 *
 * - the baseline describes the pin;
 * - each host rule still states its recorded declarations;
 * - each mirror still states the properties it takes, as recorded;
 * - each taken property equals the host's value in the same at-rule context,
 *   unless the mirror records a `differences` reason for that property. A
 *   reason is checked too: it names a taken property, and the two sides still
 *   differ.
 *
 * After `--write`, update each mirror to match the host or record a
 * `differences` reason, then run `--accept-mirrors`.
 *
 * Usage:
 *
 *   node scripts/host-recipes.mjs                  # check
 *   node scripts/host-recipes.mjs --write          # re-read the host rules at the pin
 *   node scripts/host-recipes.mjs --accept-mirrors # re-read the properties the mirrors take
 *
 * A host rule is read from the registry package installed at the pin, or from
 * the sibling checkout's pin tag when that package is not installed (linked
 * development). When neither source has the file, the check names the rules it
 * could not verify.
 *
 * The comparison treats host `var()` fallbacks as equivalent to variables
 * without fallbacks. It also expands a plugin `font` shorthand to compare its
 * size and line height.
 * @module dsh-zotero/scripts/host-recipes
 */

import { execFileSync } from 'node:child_process'
import { existsSync, lstatSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import * as tree from 'css-tree'
import { styleDeclarations, styleRules } from './shared/css-syntax.mjs'
import { pinnedHarness } from './style-tokens.mjs'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')

/** The sibling harness checkout the pin tag is read from. */
const siblingRoot = join(root, '..', 'deepseek-harness')

/** Where a host client package lives inside the harness checkout. */
const HOST_PACKAGE_DIR = 'packages/client'

/** The registry name prefix of the same package. */
const HOST_PACKAGE_NAME = '@deepseek-ai/dsh-client-'

/** `[weight] size/line-height family`: the font shorthand a mirrored notice states. */
const FONT_SHORTHAND = /^(?:(\d{3})\s+)?(\S+)\/(\S+)\s+\S+$/

/**
 * One recorded rule: the declarations a stylesheet stated when the baseline
 * was written.
 * @typedef {{ selector: string, atRules?: readonly string[], declarations: Record<string, string> }} RecordedRule
 */

/** @typedef {RecordedRule & { component: string, path: string }} HostRule */

/**
 * @typedef {RecordedRule & {
 *   file: string,
 *   differences?: Readonly<Record<string, string>>,
 * }} MirrorRule
 */

/** @typedef {{ id: string, purpose: string, host: readonly HostRule[], mirrors: readonly MirrorRule[] }} Recipe */

/** @typedef {{ harness: string, recipes: readonly Recipe[] }} RecipeBaseline */

/** @typedef {(entry: { component: string, path: string }) => string | undefined} HostReader */

/**
 * Reads a rule's declarations, keyed by property.
 * @param {string} css - stylesheet source.
 * @param {{ selector: string, atRules?: readonly string[] }} rule - the rule to read.
 * @returns {Record<string, string> | undefined} the declarations, or `undefined` when no rule matches.
 */
export function declarationsOfRule(css, rule) {
  for (const found of styleRules(css)) {
    if (!sameContext(found, rule) || found.selector !== rule.selector) continue
    return Object.fromEntries(
      styleDeclarations(found.body).map(({ property, value }) => [property, value]),
    )
  }
  return undefined
}

/**
 * Whether two rules sit under the same at-rule preludes.
 * @param {{ atRules?: readonly string[] }} one
 * @param {{ atRules?: readonly string[] }} other
 * @returns {boolean}
 */
function sameContext(one, other) {
  const a = one.atRules ?? []
  const b = other.atRules ?? []
  return a.length === b.length && a.every((prelude, index) => prelude === b[index])
}

/**
 * Expands a `font` shorthand into size and line height. Explicit longhand
 * declarations take precedence, matching the CSS cascade. Other `font` values,
 * such as a single ladder token, remain unchanged.
 * @param {Record<string, string>} declarations - one rule's declarations.
 * @returns {Record<string, string>} the declarations a property lookup can use.
 */
export function longhands(declarations) {
  const { font, ...rest } = declarations
  const match = font === undefined ? null : FONT_SHORTHAND.exec(font)
  if (match === null) return declarations
  /** @type {Record<string, string>} */
  const spelled = { 'font-size': match[2], 'line-height': match[3] }
  if (match[1] !== undefined) spelled['font-weight'] = match[1]
  return { ...spelled, ...rest }
}

/**
 * Removes fallback arguments from `var()` calls for comparison. Host
 * declarations use fallbacks for seam variables; plugin declarations omit
 * them.
 * @param {string} value - a declaration value.
 * @returns {string} the value with every fallback removed.
 */
function withoutFallback(value) {
  const ast = tree.parse(value, { context: 'value' })
  /** @type {import('css-tree').FunctionNode[]} */
  const calls = []
  tree.walk(ast, (node) => {
    if (node.type === 'Function' && node.name.toLowerCase() === 'var') calls.push(node)
  })
  // The children are replaced after the walk: a list edits under its walker.
  for (const call of calls) {
    const name = call.children.first
    if (name !== null) call.children = new tree.List().appendData(name)
  }
  return tree.generate(ast)
}

/**
 * Finds recorded declarations that changed or disappeared from a stylesheet.
 * @param {Record<string, string>} recorded - the baseline's property → value.
 * @param {Record<string, string>} actual - the stylesheet's property → value.
 * @returns {string[]} one line per changed or removed declaration.
 */
export function declarationDrift(recorded, actual) {
  return Object.entries(recorded)
    .filter(([property, value]) => actual[property] !== value)
    .map(
      ([property, value]) =>
        `${property}: baseline "${value}", stylesheet "${actual[property] ?? '<absent>'}"`,
    )
}

/**
 * Finds mirror properties that differ from the host without a valid reason.
 * @param {Recipe} recipe - the recipe the mirror belongs to.
 * @param {MirrorRule} mirror - the mirror's recorded half.
 * @returns {string[]} one line per taken property that disagrees with the host.
 */
function mirrorDrift(recipe, mirror) {
  const atRules = mirror.atRules ?? []
  const context = atRules.length === 0 ? 'outside any at-rule' : `under ${atRules.join(' > ')}`
  /** @type {Map<string, Set<string>>} */
  const host = new Map()
  for (const entry of recipe.host) {
    if (!sameContext(entry, mirror)) continue
    for (const [property, value] of Object.entries(entry.declarations)) {
      if (!host.has(property)) host.set(property, new Set())
      host.get(property)?.add(withoutFallback(value))
    }
  }
  const where = `${mirror.file} ${mirror.selector}`
  const differences = mirror.differences ?? {}
  const problems = []
  for (const property of Object.keys(differences))
    if (!(property in mirror.declarations))
      problems.push(
        `${where}: a difference is recorded for ${property}, which the mirror does not take`,
      )
  for (const [property, value] of Object.entries(mirror.declarations)) {
    const stated = host.get(property)
    if (stated === undefined) {
      problems.push(`${where} ${property}: no host rule states it ${context}`)
      continue
    }
    const differs = !stated.has(withoutFallback(value))
    const reason = differences[property] !== undefined
    if (differs && !reason)
      problems.push(`${where} ${property}: plugin "${value}", host "${[...stated].join('" | "')}"`)
    else if (!differs && reason)
      problems.push(`${where} ${property}: recorded as different, but both state "${value}"`)
  }
  return problems
}

/**
 * Compares one recorded rule with its stylesheet.
 * @param {RecordedRule} entry - the recorded rule.
 * @param {string | undefined} css - the stylesheet, or `undefined` when its source is unavailable.
 * @param {string} where - the source the rule is read from, for the report.
 * @returns {string[] | undefined} the drift lines, or `undefined` when the source is unavailable.
 */
function ruleDrift(entry, css, where) {
  if (css === undefined) return undefined
  const actual = declarationsOfRule(css, entry)
  if (actual === undefined) return [`${where}: no rule matches ${entry.selector}`]
  return declarationDrift(entry.declarations, actual).map(
    (line) => `${where} ${entry.selector} ${line}`,
  )
}

/**
 * Compares the baseline with the pin and stylesheets, then checks each mirror
 * against its recipe's recorded host declarations.
 * @param {RecipeBaseline} fixture - the baseline.
 * @param {{ pin: string, readHost: HostReader, readPlugin: (file: string) => string }} options - the pin and the two source readers.
 * @returns {{ problems: string[], unverified: string[], checked: number }} the drift, the host rules no source supplied, and the rules compared.
 */
export function recipeDrift(fixture, { pin, readHost, readPlugin }) {
  const problems = []
  const unverified = []
  let checked = 0
  if (fixture.harness !== pin)
    problems.push(`the baseline describes harness ${fixture.harness}, the pin is ${pin}`)
  for (const recipe of fixture.recipes) {
    for (const entry of recipe.host) {
      const drift = ruleDrift(entry, readHost(entry), `host ${entry.component}/${entry.path}`)
      if (drift === undefined) {
        unverified.push(`${recipe.id}: ${entry.component}/${entry.path} ${entry.selector}`)
        continue
      }
      checked += 1
      problems.push(...drift.map((line) => `${recipe.id}: ${line}`))
    }
    for (const entry of recipe.mirrors) {
      checked += 1
      const actual = declarationsOfRule(readPlugin(entry.file), entry)
      if (actual === undefined) {
        problems.push(`${recipe.id}: ${entry.file}: no rule matches ${entry.selector}`)
        continue
      }
      const drift = [
        ...declarationDrift(entry.declarations, longhands(actual)).map(
          (line) => `${entry.file} ${entry.selector} ${line}`,
        ),
        ...mirrorDrift(recipe, entry),
      ]
      problems.push(...drift.map((line) => `${recipe.id}: ${line}`))
    }
  }
  return { problems, unverified, checked }
}

/**
 * Refreshes every host rule's declarations at the pin and leaves the mirror
 * records unchanged so the check can report any resulting drift.
 * @param {RecipeBaseline} fixture - the baseline.
 * @param {string} pin - the exact harness version to describe.
 * @param {HostReader} readHost - a host source reader.
 * @returns {RecipeBaseline} the baseline describing the pin, with the host half refreshed.
 * @throws {Error} when a host source is unavailable or a recorded rule is gone.
 */
export function refreshHost(fixture, pin, readHost) {
  return {
    ...fixture,
    harness: pin,
    recipes: fixture.recipes.map((recipe) => ({
      ...recipe,
      host: recipe.host.map((entry) => {
        const actual = declarationsOfRule(readHost(entry) ?? '', entry)
        if (actual === undefined)
          throw new Error(
            `cannot read ${recipe.id}: ${entry.component}/${entry.path} ${entry.selector} at the pin`,
          )
        return { ...entry, declarations: actual }
      }),
    })),
  }
}

/**
 * Refreshes the properties each mirror takes. Add a property to the baseline
 * when the mirror starts using it.
 * @param {RecipeBaseline} fixture - the baseline.
 * @param {(file: string) => string} readPlugin - a plugin stylesheet reader.
 * @returns {RecipeBaseline} the baseline with the mirror half refreshed.
 * @throws {Error} when a mirrored rule no longer states a recorded property.
 */
export function acceptMirrors(fixture, readPlugin) {
  return {
    ...fixture,
    recipes: fixture.recipes.map((recipe) => ({
      ...recipe,
      mirrors: recipe.mirrors.map((entry) => {
        const actual = declarationsOfRule(readPlugin(entry.file), entry)
        if (actual === undefined)
          throw new Error(`no rule matches ${entry.selector} in ${entry.file}`)
        const stated = longhands(actual)
        for (const property of Object.keys(entry.declarations))
          if (!(property in stated))
            throw new Error(`${entry.file} ${entry.selector} no longer states ${property}`)
        return {
          ...entry,
          declarations: Object.fromEntries(
            Object.keys(entry.declarations).map((property) => [property, stated[property]]),
          ),
        }
      }),
    })),
  }
}

/**
 * Writes a baseline in the repository's format.
 * @param {string} fixturePath - the baseline file.
 * @param {RecipeBaseline} fixture - the baseline to write.
 * @param {string} note - what the refresh read, for the report.
 * @returns {Promise<void>}
 */
export async function writeBaseline(fixturePath, fixture, note) {
  const { format } = await import('prettier')
  const json = `${JSON.stringify(fixture, null, 2)}\n`
  writeFileSync(fixturePath, await format(json, { filepath: fixturePath }))
  console.log(`host-recipes: ${note}`)
}

/**
 * A reader for host sources at the pin: the installed registry package when it
 * carries the pin, otherwise the sibling checkout's pin tag.
 * @param {string} pin - the exact harness version.
 * @param {(args: readonly string[]) => string} run - runs one git command and returns its stdout.
 * @param {string} harnessRoot - the sibling checkout.
 * @returns {HostReader} the reader; it returns `undefined` when neither source has the file.
 */
export function hostReaderAt(pin, run, harnessRoot) {
  return ({ component, path }) => {
    const installed = join(root, 'node_modules', HOST_PACKAGE_NAME + component)
    if (existsSync(installed) && !lstatSync(installed).isSymbolicLink()) {
      const manifest = JSON.parse(readFileSync(join(installed, 'package.json'), 'utf8'))
      if (manifest.version !== pin)
        throw new Error(`${manifest.name} is installed at ${manifest.version}, the pin is ${pin}`)
      const file = join(installed, path)
      if (existsSync(file)) return readFileSync(file, 'utf8')
    }
    try {
      return run([
        '-C',
        harnessRoot,
        'show',
        `dsh-v${pin}:${HOST_PACKAGE_DIR}/${component}/${path}`,
      ])
    } catch {
      return undefined
    }
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const fixturePath = join(root, 'tests', 'fixtures', 'host-recipes.json')
  const pin = pinnedHarness(JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')))
  if (pin === '') {
    console.error(
      'host-recipes: package.json declares no pinned client theme or primitives version',
    )
    process.exit(1)
  }
  const readHost = hostReaderAt(
    pin,
    (args) => execFileSync('git', args, { encoding: 'utf8' }),
    siblingRoot,
  )
  const readPlugin = (/** @type {string} */ file) => readFileSync(join(root, file), 'utf8')
  const current = /** @type {RecipeBaseline} */ (JSON.parse(readFileSync(fixturePath, 'utf8')))
  if (process.argv.includes('--write')) {
    await writeBaseline(
      fixturePath,
      refreshHost(current, pin, readHost),
      `re-read ${current.recipes.length} recipes from harness ${pin}; the mirrors are still recorded as before`,
    )
  } else if (process.argv.includes('--accept-mirrors')) {
    await writeBaseline(
      fixturePath,
      acceptMirrors(current, readPlugin),
      `re-read the properties the mirrors take in ${current.recipes.length} recipes`,
    )
  } else {
    const { problems, unverified, checked } = recipeDrift(current, { pin, readHost, readPlugin })
    for (const problem of problems) console.error(`host-recipes: ${problem}`)
    if (problems.length > 0) {
      console.error(
        'host-recipes: run npm run recipes:write after a pin bump, or npm run recipes:accept after a deliberate mirror change',
      )
      process.exit(1)
    }
    console.log(`host-recipes ok: ${checked} rules against harness ${pin}`)
    for (const rule of unverified)
      console.log(`host-recipes: host side not verified (no source at the pin): ${rule}`)
  }
}
