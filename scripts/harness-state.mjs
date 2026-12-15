import { pinnedFileOf } from './shared/harness-tag.mjs'
import {
  PACKAGE_VERSION_DOCS,
  withPackageDocVersion,
  packageDocVersionProblems,
} from './shared/package-doc-version.mjs'
import { harnessUpperBoundOf } from './shared/harness-version.mjs'
export { harnessUpperBoundOf } from './shared/harness-version.mjs'
/**
 * The single place that keeps this repo's harness dependency state coherent.
 *
 * Two derived facts have to agree, and both rot silently:
 *
 * 1. **The pin.** `package.json` carries one harness line:
 *    every `@deepseek-ai/dsh-*` in `dependencies` / `devDependencies` /
 *    `overrides` pins the exact tested version. `engines.dsh` is declared as
 *    `>=` the pin and below the next minor's first prerelease (`-0` suffix)
 *    and is the primary runtime compatibility gate (harness
 *    `evaluatePluginCompatibility` evaluates `engines.dsh` first, with
 *    `includePrerelease: true`).
 *    `peerDependencies` is declared as `>=` the pin for package manager
 *    resolution and peer checking.
 *    No caret ranges, no dual arms. The exact `devDependencies` line is the
 *    source of truth; every other form is written from it. The tracked
 *    `package-lock.json` resolves the pinned packages.
 *
 * 2. **The artifacts.** Upstream packages resolve through
 *    `node_modules/@deepseek-ai/*`, which `scripts/link-local-harness.mjs`
 *    symlinks at the sibling `../deepseek-harness` checkout (AGENTS.md).
 *    TypeScript reads that checkout's built `lib/types/*.d.ts`, and a `git pull`
 *    does not regenerate it: a stale build would silently typecheck this repo
 *    against an older interface than the one it runs on.
 *
 *    The check verifies both declarations against source, and prebuilt
 *    browser bundles (`lib/client.js`) against their client declarations,
 *    ensuring runtime bundles stay synchronized with declared types.
 *
 * 3. **The vendored packages.** `@deepseek-ai/cordis`, `-cosmokit`,
 *    `-schemastery`, `-cordis-plugin-loader`, and `-cordis-plugin-include`
 *    are published from the sibling's `vendor/` tree and version
 *    independently of the harness release, so the pin does not cover them.
 *    Only the floor of the declared range is compared, against the version the
 *    sibling actually ships: an alpha floor resolves to a different copy than
 *    the one the running shell loads, and a duplicate Cordis instance splits
 *    state across two module tables. The floor agreement is only expressible
 *    in `dependencies` / `devDependencies` / `peerDependencies`, so an
 *    `overrides` entry naming a vendored package is refused outright — every
 *    other check skips non-`dsh-*` names, and nothing else would catch it.
 *
 * Usage:
 *   node scripts/harness-state.mjs                 # check every fact, then exit
 *   node scripts/harness-state.mjs --strict        # stale declarations fail too
 *   node scripts/harness-state.mjs --write <ver>   # move the pin, then re-check
 *   # After --write, refresh both lockfiles:
 *   npm install --package-lock-only
 *   npm install --package-lock-only --prefix tests/fixtures/dsh-cli-consumer
 */

import { execFileSync } from 'node:child_process'
import { parse } from '@babel/parser'
import {
  existsSync,
  readdirSync,
  readFileSync,
  realpathSync,
  statSync,
  writeFileSync,
} from 'node:fs'
import { dirname, join, relative, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { minVersion, satisfies, validRange } from 'semver'
import { lockedPathOf, lockedProxyUndiciVersion } from './shared/lockfile.mjs'
import {
  collectHarnessPackages,
  mirroredDeclarationsOf,
  resolveHarnessRoot,
} from './shared/harness-packages.mjs'
import { HARNESS_MIRRORED } from './shared/harness-mirrored-deps.mjs'
import {
  HARNESS_PIN_DOCS,
  HARNESS_REVIEW_DOCS,
  harnessReviewProblems,
  harnessDocPinProblems,
  withHarnessDocPin,
} from './shared/harness-doc-pin.mjs'
import { clientPlatformProblems, clientMirrorProblems } from './client-graph-authority.mjs'
import {
  consumerLockPath,
  consumerManifestPath,
  consumerProblems,
  extractHarnessToolchain,
  pnpmVersion,
  readHarnessToolchain,
  toolchainFixture,
} from './harness-toolchain.mjs'

/**
 * The manifest and lockfile shapes this check reads and writes.
 * @typedef {Record<string, string>} DependencyMap
 * @typedef {{
 *   name?: string,
 *   version?: string,
 *   engines?: { dsh?: string, node?: string },
 *   dependencies: DependencyMap,
 *   devDependencies: DependencyMap,
 *   overrides: DependencyMap,
 *   peerDependencies: DependencyMap,
 *   dsh?: { client?: { inject?: string[] }, harnessRange?: unknown },
 *   dshWorkshop?: unknown,
 * }} PackageManifest
 * @typedef {{ version?: string, dependencies?: DependencyMap, devDependencies?: DependencyMap, peerDependencies?: DependencyMap }} LockEntry
 * @typedef {Record<string, LockEntry>} LockPackages
 * @typedef {{ packages: LockPackages }} Lockfile
 */

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const harnessRoot = resolveHarnessRoot(root)
const pkgPath = join(root, 'package.json')
/**
 * Manifest sections whose every `@deepseek-ai/dsh-*` entry must equal the pin exactly.
 * @type {('dependencies' | 'devDependencies' | 'overrides')[]}
 */
const EXACT_VERSION_SECTIONS = ['dependencies', 'devDependencies', 'overrides']
/** All manifest sections that carry `@deepseek-ai/dsh-*` entries. */
/** @type {('dependencies' | 'devDependencies' | 'overrides' | 'peerDependencies')[]} */
const VERSION_SECTIONS = [...EXACT_VERSION_SECTIONS, 'peerDependencies']
/**
 * Manifest sections whose `@deepseek-ai/*` entries may name a sibling vendor package.
 * @type {('dependencies' | 'devDependencies' | 'peerDependencies')[]}
 */
const VENDOR_SECTIONS = ['dependencies', 'devDependencies', 'peerDependencies']
/** Source roots scanned for the upstream imports whose artifacts must be fresh. */
const SCAN_ROOTS = ['src', 'tests', 'scripts']
const VERSION_PATTERN = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/

/** @type {string[]} */
const problems = []
/** @type {string[]} */
const notes = []

/** @param {string} name - the dependency name. @returns {boolean} */
const isDshPackage = (name) => name.startsWith('@deepseek-ai/dsh-')

/**
 * Read and parse one JSON file.
 * @param {string} path - the file to read.
 * @returns {any} the parsed JSON.
 */
function readJson(path) {
  return JSON.parse(readFileSync(path, 'utf8'))
}

/**
 * The pinned harness version: the exact `devDependencies` line, validated.
 * @param {PackageManifest} manifest - parsed package.json.
 * @returns {string | undefined} the pin, or undefined when it cannot be determined.
 */
function pinnedVersion(manifest) {
  const entries = Object.entries(manifest.devDependencies ?? {}).filter(([name]) =>
    isDshPackage(name),
  )
  if (entries.length === 0) {
    problems.push('package.json declares no @deepseek-ai/dsh-* devDependency to pin from')
    return undefined
  }
  const versions = new Set(entries.map(([, version]) => version))
  if (versions.size !== 1) {
    problems.push(
      `devDependencies disagree on the harness version (${[...versions].sort().join(', ')});` +
        ' keep one exact version on every @deepseek-ai/dsh-* entry',
    )
    return undefined
  }
  const pin = entries[0][1]
  if (!VERSION_PATTERN.test(pin)) {
    problems.push(`devDependencies pin "${pin}" is not an exact version; the pin is never a range`)
  }
  return pin
}

const NODE_MODULES_MARKER = 'node_modules/'

/**
 * Extracts the package name from a package-lock.json path key.
 * Handles nested node_modules (e.g. `node_modules/a/node_modules/b` -> `b`).
 * Returns undefined for paths outside node_modules, such as the root `""` or a workspace package.
 *
 * @param {string} path
 * @returns {string | undefined}
 */
export function packageNameFromLockPath(path) {
  const index = path.lastIndexOf(NODE_MODULES_MARKER)
  if (index === -1) return undefined
  return path.slice(index + NODE_MODULES_MARKER.length)
}

/**
 * Every problem in a lockfile relative to the pin, the manifest's overrides and the manifest's dsh declarations.
 * @param {Lockfile} lock - parsed package-lock.json.
 * @param {PackageManifest | undefined} manifest - parsed package.json, when available.
 * @param {string} pin - the exact pin.
 * @returns {string[]} human-readable problems.
 */
export function collectLockProblems(lock, manifest, pin) {
  const problems = []
  /** @type {Array<{name: string, version: string | undefined}>} */
  const dshLockEntries = []
  for (const [path, entry] of Object.entries(lock.packages ?? {})) {
    const name = packageNameFromLockPath(path)
    if (name !== undefined && isDshPackage(name)) {
      dshLockEntries.push({ name, version: entry.version })
    }
  }

  const offenders = dshLockEntries
    .filter(({ version }) => version !== pin)
    .map(({ name, version }) => `${name}@${version}`)
    .sort()
  if (offenders.length > 0) {
    const shown = offenders.slice(0, 6)
    const more =
      offenders.length > shown.length ? ` (+${offenders.length - shown.length} more)` : ''
    problems.push(
      `package-lock.json resolves ${offenders.length} harness package(s) off the pin "${pin}":` +
        ` ${shown.join(', ')}${more} — add a missing name to overrides, then run:` +
        ' npm install --package-lock-only' +
        ' (if the registry has not published the pin yet, typecheck may still use npm run link:local-harness,' +
        ' but the lock must not be hand-edited to fake the pin)',
    )
  }

  if (manifest !== undefined) {
    const overrideKeys = new Set(Object.keys(manifest.overrides ?? {}))
    const lockDshPackages = [...new Set(dshLockEntries.map(({ name }) => name))].sort()
    const missingOverrides = lockDshPackages.filter((name) => !overrideKeys.has(name))
    if (missingOverrides.length > 0) {
      problems.push(
        `package.json overrides is missing ${missingOverrides.length} @deepseek-ai/dsh-* package(s) from lockfile:` +
          ` ${missingOverrides.join(', ')} — add them to overrides and run: npm install --package-lock-only`,
      )
    }

    const declaredDsh = new Set(
      VERSION_SECTIONS.flatMap((section) =>
        Object.keys(manifest[section] ?? {}).filter(isDshPackage),
      ),
    )
    const missingFromLock = [...declaredDsh]
      .filter((name) => !Object.hasOwn(lock.packages ?? {}, `node_modules/${name}`))
      .sort()
    if (missingFromLock.length > 0) {
      problems.push(
        `package-lock.json is missing ${missingFromLock.length} @deepseek-ai/dsh-* package(s) the manifest declares:` +
          ` ${missingFromLock.join(', ')} — run: npm install --package-lock-only`,
      )
    }

    const rootEntry = /** @type {LockEntry | undefined} */ ((lock.packages ?? {})[''])
    if (rootEntry !== undefined) {
      for (const section of /** @type {['devDependencies', 'peerDependencies']} */ ([
        'devDependencies',
        'peerDependencies',
      ])) {
        const manifestKeys = new Set(Object.keys(manifest[section] ?? {}).filter(isDshPackage))
        const lockKeys = new Set(Object.keys(rootEntry[section] ?? {}).filter(isDshPackage))
        const missing = [...manifestKeys].filter((name) => !lockKeys.has(name)).sort()
        const extra = [...lockKeys].filter((name) => !manifestKeys.has(name)).sort()
        if (missing.length === 0 && extra.length === 0) continue
        const sides = []
        if (missing.length > 0) sides.push(`missing ${missing.join(', ')}`)
        if (extra.length > 0) sides.push(`extra ${extra.join(', ')}`)
        problems.push(
          `package-lock.json root entry ${section} drifts from package.json (${sides.join('; ')})` +
            ' — run: npm install --package-lock-only',
        )
      }
    }
  }
  return problems
}

/**
 * Manifest sections that may name a vendored framework package.
 *
 * `collectLockProblems` only walks `@deepseek-ai/dsh-*`, which is the pin line.
 * The vendored packages travel outside that line, so a manifest edited against
 * a sibling checkout whose vendor floor is ahead of the pin can leave the lock
 * resolving the pinned copy while `package.json` asks for another. `npm ci`
 * then refuses to install, and `harness:check` would otherwise stay green.
 */
/** @type {('dependencies' | 'devDependencies' | 'peerDependencies')[]} */
const VENDOR_LOCK_SECTIONS = ['dependencies', 'devDependencies', 'peerDependencies']

/**
 * Every non-dsh `@deepseek-ai` dependency must be declared in the lock root
 * with the same range and resolve to a version that range accepts.
 * @param {Lockfile} lock - parsed package-lock.json.
 * @param {PackageManifest} manifest - parsed package.json.
 * @returns {string[]} human-readable problems; empty when every vendored dependency agrees.
 */
export function collectVendorLockProblems(lock, manifest) {
  /** @type {string[]} */
  const found = []
  const rootEntry = /** @type {LockEntry | undefined} */ ((lock.packages ?? {})[''])
  if (rootEntry === undefined) return found
  for (const section of VENDOR_LOCK_SECTIONS) {
    for (const [name, range] of Object.entries(manifest[section] ?? {})) {
      if (!name.startsWith('@deepseek-ai/') || isDshPackage(name)) continue
      const lockRange = rootEntry[section]?.[name]
      if (lockRange !== range) {
        found.push(
          `package-lock.json root ${section}["${name}"] is ${
            lockRange === undefined ? 'missing' : `"${lockRange}"`
          }, but package.json declares "${range}" — run: npm install --package-lock-only`,
        )
        continue
      }
      const resolved = /** @type {LockEntry | undefined} */ (lock.packages[`node_modules/${name}`])
      if (resolved === undefined || resolved.version === undefined) {
        found.push(
          `package-lock.json has no resolved version for ${section}["${name}"]` +
            ' — run: npm install --package-lock-only',
        )
        continue
      }
      const expected = validRange(range) === null ? undefined : minVersion(range)?.version
      if (expected !== resolved.version) {
        found.push(
          `package-lock.json resolves ${name}@${resolved.version}, which differs from the declared vendor floor` +
            ` ${section}["${name}"] "${range}" — run: npm install --package-lock-only`,
        )
      }
    }
  }
  return found
}

/**
 * Keep the plugin fetch and the Harness proxy dispatcher on one Undici installation.
 * @param {Lockfile} lock - parsed package-lock.json.
 * @param {PackageManifest} manifest - parsed package.json.
 * @returns {string[]} human-readable problems; empty when undici agrees.
 */
export function collectProxyUndiciProblems(lock, manifest) {
  let expected
  try {
    expected = lockedProxyUndiciVersion(lock)
  } catch (error) {
    return [/** @type {Error} */ (error).message]
  }
  const packages = lock.packages ?? {}
  const plugin = lockedPathOf(packages, '', 'undici')
  const proxy = lockedPathOf(packages, 'node_modules/@deepseek-ai/dsh-http-proxy', 'undici')
  if (
    manifest.dependencies?.undici === expected &&
    packages['']?.dependencies?.undici === expected &&
    plugin !== undefined &&
    plugin === proxy &&
    packages[plugin].version === expected
  )
    return []
  return [
    `the plugin and @deepseek-ai/dsh-http-proxy must share one lockfile entry for undici@${expected}; align the exact dependency and rerun npm install --package-lock-only`,
  ]
}

/**
 * Check the Harness pin, vendor packages, and shared proxy dependency.
 * @param {string} pin - the exact pin.
 * @param {PackageManifest} manifest - parsed package.json.
 * @returns {void}
 */
function checkLock(pin, manifest) {
  const lockPath = join(root, 'package-lock.json')
  if (!existsSync(lockPath)) {
    problems.push('package-lock.json is missing; run: npm install --package-lock-only')
    return
  }
  const lock = readJson(lockPath)
  problems.push(...collectLockProblems(lock, manifest, pin))
  problems.push(...collectVendorLockProblems(lock, manifest))
  problems.push(...collectProxyUndiciProblems(lock, manifest))
}

/**
 * Whether a declared harness face is the exact pin (never a range or dual arm).
 * @param {string} value - the declared string.
 * @param {string} pin - the exact pin.
 * @returns {boolean} true when the value is exactly the pin.
 */
function isExactPinFace(value, pin) {
  return value === pin && VERSION_PATTERN.test(value)
}

/**
 * Whether a declared compatibility face is >= the exact pin.
 * @param {string} value - the declared string.
 * @param {string} pin - the exact pin.
 * @returns {boolean} true when the value is >=pin.
 */
function isGtePinFace(value, pin) {
  return value === `>=${pin}`
}

/**
 * Whether `engines.dsh` states the tested line: >= the pin and below the next
 * minor's first prerelease (`<X.Y.0-0`), which is the only range this plugin's
 * mirrored client dependencies were read against. The `-0` suffix is required
 * because DSH evaluates the range with `includePrerelease: true`: `<0.4.0`
 * admits `0.4.0-rc.1`, while `<0.4.0-0` rejects every prerelease of the next
 * minor. The unbounded `>=pin` form is refused: it accepts a host whose client
 * contract this bundle was never built against, and the bundle resolves the
 * host's own copies of those modules.
 * @param {string | undefined} value - the declared string.
 * @param {string} pin - the exact pin.
 * @returns {boolean} true when the value is the bounded tested line.
 */
function isEngineFace(value, pin) {
  const bound = harnessUpperBoundOf(pin)
  return bound !== undefined && value === `>=${pin} <${bound}`
}

/**
 * Human-readable reason a harness face is not the exact pin.
 * @param {string} section - the manifest section.
 * @param {string | undefined} name - the package name, when the face is an entry.
 * @param {string} value - the declared string.
 * @param {string} pin - the exact pin.
 * @returns {string} the human-readable problem.
 */
function exactPinProblem(section, name, value, pin) {
  const where = name === undefined ? section : `${section}["${name}"]`
  if (typeof value !== 'string' || value.length === 0) {
    return `${where} is missing; expected the exact pin "${pin}"`
  }
  if (value.includes('||') || /^[~^]|^[<>]/.test(value) || value.includes(' - ')) {
    return `${where} is "${value}"; only the exact pin "${pin}" is allowed (no ranges, no dual arms)`
  }
  return `${where} is "${value}", expected the exact pin "${pin}"`
}

/**
 * Human-readable reason a compatibility face is not >= the exact pin.
 * @param {string} section - the manifest section.
 * @param {string | undefined} name - the package name, when the face is an entry.
 * @param {string} value - the declared string.
 * @param {string} pin - the exact pin.
 * @returns {string} the human-readable problem.
 */
function gtePinProblem(section, name, value, pin) {
  const where = name === undefined ? section : `${section}["${name}"]`
  const expected = `>=${pin}`
  if (typeof value !== 'string' || value.length === 0) {
    return `${where} is missing; expected "${expected}"`
  }
  if (value.includes('||') || /^[~^]|^<| - /.test(value)) {
    return `${where} is "${value}"; expected "${expected}" (no caret ranges, no dual arms)`
  }
  return `${where} is "${value}", expected "${expected}"`
}

/**
 * Every harness-face problem in a manifest relative to one exact pin.
 * Pure: used by `checkPin` and unit-tested without the CLI side effects.
 * @param {PackageManifest} manifest - parsed package.json.
 * @param {string} pin - the exact pin every face must equal.
 * @returns {string[]} human-readable problems; empty when every face satisfies its rule.
 */
export function collectPinFaceProblems(manifest, pin) {
  const found = []
  const peers = Object.keys(manifest.peerDependencies ?? {}).filter(isDshPackage)
  // Harness evaluatePluginCompatibility evaluates engines.dsh first, but peerDependencies
  // remains required for npm peer checking and package manager resolution: zero dsh
  // peers would degrade dependency resolution.
  if (peers.length === 0) {
    found.push(
      'peerDependencies declares no @deepseek-ai/dsh-* entry;' +
        ' at least one dsh peer is required so package managers check peer compatibility',
    )
  }
  for (const section of EXACT_VERSION_SECTIONS) {
    for (const [name, version] of Object.entries(manifest[section] ?? {})) {
      if (!isDshPackage(name)) continue
      if (!isExactPinFace(version, pin)) {
        found.push(exactPinProblem(section, name, version, pin))
      }
    }
  }
  for (const [name, version] of Object.entries(manifest.peerDependencies ?? {})) {
    if (!isDshPackage(name)) continue
    if (!isGtePinFace(version, pin)) {
      found.push(gtePinProblem('peerDependencies', name, version, pin))
    }
  }
  const clientInjects = manifest.dsh?.client?.inject ?? []
  for (const pkg of clientInjects) {
    if (isDshPackage(pkg) && !Object.hasOwn(manifest.peerDependencies ?? {}, pkg)) {
      found.push(`peerDependencies is missing "${pkg}" declared in dsh.client.inject`)
    }
  }
  if (!isEngineFace(manifest.engines?.dsh, pin)) {
    const bound = harnessUpperBoundOf(pin)
    const expected = bound === undefined ? `>=${pin}` : `>=${pin} <${bound}`
    const where = 'engines.dsh'
    const value = manifest.engines?.dsh
    if (typeof value !== 'string' || value.length === 0) {
      found.push(`${where} is missing; expected "${expected}"`)
    } else if (value.includes('||') || /^[~^]|^<| - /.test(value)) {
      found.push(`${where} is "${value}"; expected "${expected}" (no caret ranges, no dual arms)`)
    } else {
      found.push(`${where} is "${value}", expected "${expected}"`)
    }
  }
  if (manifest.dsh?.harnessRange !== undefined) {
    // Self-invented face: the runtime never read it and it was removed on
    // purpose: the same rot guard as the retired dshWorkshop block.
    found.push(
      'package.json still carries dsh.harnessRange; harness never read it and it was' +
        ' removed — delete the field',
    )
  }
  return found
}

/**
 * Check every derived form of the pin against the source of truth.
 * @param {PackageManifest} manifest - parsed package.json.
 * @param {Map<string, string> | undefined} packages - optional pre-collected harness package map.
 * @returns {string | undefined} the pin, or undefined when it cannot be determined.
 */
function checkPin(manifest, packages) {
  const pin = pinnedVersion(manifest)
  if (pin === undefined) return undefined
  problems.push(...collectPinFaceProblems(manifest, pin))
  if (manifest.dshWorkshop !== undefined) {
    problems.push(
      'package.json still carries dshWorkshop; Workshop support was removed — delete the block',
    )
  }
  checkLock(pin, manifest)
  checkOverrideNames(manifest, packages)
  return pin
}

/**
 * Whether a sibling package directory lives under the monorepo's `vendor/`
 * tree. That tree is the only part of the sibling that publishes framework
 * packages outside the `@deepseek-ai/dsh-*` release line, so it is what makes
 * a `@deepseek-ai/*` dependency a *vendored* one rather than a harness package
 * this pin already covers.
 * @param {string} harnessRoot - the sibling harness checkout root.
 * @param {string} dir - the package's directory as `collectHarnessPackages` reports it.
 * @returns {boolean} true when the directory sits under `<harnessRoot>/vendor`.
 */
function isVendoredPackage(harnessRoot, dir) {
  const prefix = join(harnessRoot, 'vendor') + sep
  return dir.startsWith(prefix)
}

/**
 * The version the sibling's package declares, or undefined when its manifest
 * cannot be read. Such a package is skipped rather than reported: an unreadable
 * manifest is a broken checkout, not a version disagreement, and the artifact
 * check already fails on the declarations it cannot resolve.
 * @param {string} dir - the package directory.
 * @returns {string | undefined} the declared version, or undefined.
 */
function siblingVersion(dir) {
  try {
    const version = readJson(join(dir, 'package.json')).version
    return typeof version === 'string' ? version : undefined
  } catch {
    return undefined
  }
}

/**
 * Why one declared vendor dependency cannot be compared at all: a protocol
 * specifier (`link:`, `file:`, `workspace:`) is not a range, so there is no
 * floor to read and no way to tell which copy would be installed.
 * @param {string} section - the manifest section that declares the dependency.
 * @param {string} name - the `@deepseek-ai/*` package name.
 * @param {string} range - the declared specifier.
 * @param {string} installed - the version the sibling's installed copy declares.
 * @returns {string} the human-readable problem.
 */
function nonRangeVendorProblem(section, name, range, installed) {
  return (
    `${section}["${name}"] is "${range}", which is not a semver range` +
    ` (the sibling publishes ${installed}); declare a range whose floor is that exact version`
  )
}

/**
 * Why one vendored framework package may not appear in `overrides`.
 *
 * An override rewrites what the lockfile resolves, so it can point a vendored
 * package at a copy the running shell does not load — the duplicate-Cordis
 * failure this whole check exists to prevent. The version agreement is only
 * expressible through the three declaration sections (their floor is what the
 * lockfile resolves from), so an override is refused outright rather than
 * checked for a floor it cannot have.
 * @param {string} name - the `@deepseek-ai/*` package name.
 * @returns {string} the human-readable problem.
 */
function overriddenVendorProblem(name) {
  return (
    `overrides["${name}"] pins a vendored framework package; drop the override` +
    ` and declare the range in dependencies / devDependencies / peerDependencies` +
    ` instead, whose floor is the version the lockfile resolves and this check verifies`
  )
}

/**
 * Every vendored framework dependency whose declared floor is not the version
 * the sibling checkout actually carries.
 *
 * These packages version independently of the harness release, so the pin does
 * not cover them and nothing else gates them. A declared `^4.0.5-alpha.2`
 * floor resolves to `4.0.5-alpha.2` and keeps a prerelease in the lockfile even
 * after upstream ships `4.0.5`; the profile then loads two copies of Cordis
 * and their contexts stop being the same object. Comparing the floor (not the
 * range) is what makes the check exact: `^4.0.5` and `4.0.5` resolve to the
 * same copy and both pass, while any prerelease floor fails.
 *
 * A missing sibling checkout is not a failure: nothing was installed to compare
 * against, and the day-to-day build works from the registry copy. That absence
 * is already announced once per run by `checkArtifacts`, so this returns an
 * empty list rather than a second note; the function stays pure so the unit
 * tests can drive it without the module's shared diagnostics.
 * @param {string} harnessRoot - the sibling harness checkout root.
 * @param {PackageManifest} manifest - parsed package.json.
 * @param {Map<string, string> | undefined} packages - optional pre-collected harness package map.
 * @param {string | undefined} pin - the exact pin, when vendor versions are read from the pin tag.
 * @returns {string[]} human-readable problems; empty when every vendored dependency agrees.
 */
export function collectVendorProblems(harnessRoot, manifest, packages, pin) {
  const found = []
  for (const name of Object.keys(manifest.overrides ?? {})) {
    if (name.startsWith('@deepseek-ai/') && !isDshPackage(name))
      found.push(overriddenVendorProblem(name))
  }
  if (!existsSync(harnessRoot)) return found
  const resolvedPackages = packages ?? collectHarnessPackages(harnessRoot)
  let pinnedVersions
  if (pin !== undefined) {
    pinnedVersions = new Map()
    try {
      const paths = execFileSync(
        'git',
        ['-C', harnessRoot, 'ls-tree', '-r', '--name-only', `dsh-v${pin}`, 'vendor'],
        { encoding: 'utf8' },
      )
        .trim()
        .split('\n')
        .filter((path) => path.endsWith('/package.json'))
      for (const path of paths) {
        const manifest = JSON.parse(
          execFileSync('git', ['-C', harnessRoot, 'show', `dsh-v${pin}:${path}`], {
            encoding: 'utf8',
          }),
        )
        if (
          typeof manifest.name === 'string' &&
          manifest.name.startsWith('@deepseek-ai/') &&
          typeof manifest.version === 'string'
        )
          pinnedVersions.set(manifest.name, manifest.version)
      }
      if (pinnedVersions.size === 0)
        return [...found, `No vendor package authority at harness pin dsh-v${pin}`]
    } catch (error) {
      return [
        ...found,
        `Cannot read vendor package authority at harness pin dsh-v${pin}: ${error instanceof Error ? error.message : String(error)}`,
      ]
    }
  }
  if (pinnedVersions === undefined && resolvedPackages.size === 0) return found
  for (const section of VENDOR_SECTIONS) {
    for (const [name, range] of Object.entries(manifest[section] ?? {})) {
      if (!name.startsWith('@deepseek-ai/') || isDshPackage(name)) continue
      const dir = resolvedPackages.get(name)
      const installed =
        pinnedVersions !== undefined
          ? pinnedVersions.get(name)
          : dir !== undefined && isVendoredPackage(harnessRoot, dir)
            ? siblingVersion(dir)
            : undefined
      if (installed === undefined) continue
      const floor = validRange(range) === null ? null : minVersion(range)
      if (floor === null) {
        found.push(nonRangeVendorProblem(section, name, range, installed))
        continue
      }
      if (floor.version === installed) continue
      found.push(
        `${section}["${name}"] is "${range}", whose floor is ${floor.version}, but the sibling` +
          ` publishes ${installed}${pin === undefined ? '' : ` at pin dsh-v${pin}`}; declare a range whose floor is that exact version` +
          ` (e.g. "^${installed}") so the lockfile resolves the copy the shell loads`,
      )
    }
  }
  return found
}

/**
 * Report override / peer / dev keys that name a package the sibling monorepo
 * no longer carries (upstream renames such as `dsh-code-runtime` →
 * `dsh-ptc-runtime`). A stale key pins a package the tree can never pull, so
 * it is silent rot until the rename's real name is missing from overrides.
 * @param {PackageManifest} manifest - parsed package.json.
 * @param {Iterable<string>} names - the package names the pinned harness carries.
 * @returns {string[]} human-readable problems.
 */
export function overrideNameProblems(manifest, names) {
  const known = new Set(names)
  if (known.size === 0) return []
  return VERSION_SECTIONS.flatMap((section) =>
    Object.keys(manifest[section] ?? {})
      .filter((name) => isDshPackage(name) && !known.has(name))
      .map(
        (name) =>
          `${section}["${name}"] names a package the pinned harness does not carry — drop the key or rename it if upstream moved the package`,
      ),
  )
}

/**
 * @param {PackageManifest} manifest - parsed package.json.
 * @param {Map<string, string> | undefined} packages - optional pre-collected harness package map.
 * @returns {void}
 */
function checkOverrideNames(manifest, packages) {
  const known =
    packages ?? (existsSync(harnessRoot) ? collectHarnessPackages(harnessRoot) : new Map())
  problems.push(...overrideNameProblems(manifest, known.keys()))
}

/**
 * Collect every `@deepseek-ai/*` import below src, tests and scripts in scanRoot.
 * Comments and literal examples are excluded; imports inside template expressions count.
 * @param {string} [scanRoot] - the repository root to scan below (defaults to this repo).
 * @returns {string[]} the sorted, de-duplicated specifiers.
 */
export function importedSpecifiers(scanRoot = root) {
  /** @type {Set<string>} */
  const specifiers = new Set()
  /** @param {any} node - a Babel AST value; the walk visits arbitrary nested shapes. */
  const visit = (node) => {
    if (node === null || typeof node !== 'object') return
    if (
      node.type === 'ImportDeclaration' ||
      node.type === 'ExportNamedDeclaration' ||
      node.type === 'ExportAllDeclaration' ||
      node.type === 'ImportExpression'
    ) {
      const value = node.source?.value
      if (typeof value === 'string' && value.startsWith('@deepseek-ai/')) specifiers.add(value)
    }
    for (const value of Object.values(node)) {
      if (Array.isArray(value)) value.forEach(visit)
      else if (value !== null && typeof value === 'object') visit(value)
    }
  }
  /** @param {string} dir - the directory to descend into. */
  const walk = (dir) => {
    let entries
    try {
      entries = readdirSync(dir, { withFileTypes: true })
    } catch {
      return
    }
    for (const entry of entries) {
      if (entry.name === 'node_modules' || entry.name.startsWith('.')) continue
      const child = join(dir, entry.name)
      if (entry.isDirectory()) walk(child)
      else if (/\.(?:[cm]?[jt]s|[jt]sx)$/.test(entry.name)) {
        visit(
          parse(readFileSync(child, 'utf8'), {
            sourceType: 'unambiguous',
            sourceFilename: child,
            plugins: [
              ['typescript', { dts: /\.d\.[cm]?ts$/.test(entry.name) }],
              ...(/\.tsx$/.test(entry.name) ? /** @type {['jsx']} */ (['jsx']) : []),
            ],
          }).program,
        )
      }
    }
  }
  for (const sourceRoot of SCAN_ROOTS) walk(join(scanRoot, sourceRoot))
  return [...specifiers].sort()
}

/**
 * The real path of a directory, or undefined when it does not exist.
 * @param {string} path - the path to resolve.
 * @returns {string | undefined} the resolved path, or undefined.
 */
function realDirOf(path) {
  try {
    return realpathSync(path)
  } catch {
    return undefined
  }
}

/**
 * Whether `child` lies inside `parent` (both already resolved).
 * @param {string} parent - the resolved parent directory.
 * @param {string} child - the resolved child path.
 * @returns {boolean} whether the child lies inside the parent.
 */
function isInside(parent, child) {
  const prefix = parent.endsWith('/') ? parent : `${parent}/`
  return child === parent || child.startsWith(prefix)
}

/**
 * Newest modification time under a directory tree, or undefined when absent.
 * @param {string} dir - the tree to walk.
 * @returns {number | undefined} the newest mtime in milliseconds.
 */
function newestMtime(dir) {
  /** @type {number | undefined} */
  let newest
  /** @param {string} current - the directory to descend into. */
  const walk = (current) => {
    let entries
    try {
      entries = readdirSync(current, { withFileTypes: true })
    } catch {
      return
    }
    for (const entry of entries) {
      const child = join(current, entry.name)
      if (entry.isDirectory()) walk(child)
      else if (!entry.name.endsWith('.map')) {
        const mtime = statSync(child).mtimeMs
        if (newest === undefined || mtime > newest) newest = mtime
      }
    }
  }
  walk(dir)
  return newest
}

/**
 * The declaration file TypeScript reads for one imported specifier. The
 * package's own `exports` map decides, so this check follows the same map the
 * compiler follows rather than guessing a path.
 * @param {string} pkgDir - installed package directory.
 * @param {string} specifier - the import specifier as written.
 * @returns {string | undefined} absolute declaration path, or undefined when the export carries none.
 */
function declarationOf(pkgDir, specifier) {
  // A directory without a manifest is an absent or half-installed package, not
  // a crash: the caller reports it as a missing declaration so the fix names
  // the install rather than a stack trace.
  let manifest
  try {
    manifest = readJson(join(pkgDir, 'package.json'))
  } catch {
    return undefined
  }
  const sub = specifier.slice(manifest.name.length).replace(/^\//, '')
  const key = sub === '' ? '.' : `./${sub}`
  const wildcard = Object.keys(manifest.exports ?? {}).find(
    (pattern) =>
      pattern.includes('*') &&
      key.startsWith(pattern.split('*')[0]) &&
      key.endsWith(pattern.split('*')[1]),
  )
  const matched = wildcard === undefined ? undefined : manifest.exports[wildcard]
  const capture =
    wildcard === undefined
      ? ''
      : key.slice(wildcard.split('*')[0].length, key.length - wildcard.split('*')[1].length)
  const entry =
    manifest.exports?.[key] ??
    (typeof matched === 'string' ? matched.replace('*', capture) : undefined) ??
    (sub === '' ? manifest.types : undefined)
  const types = typeof entry === 'string' ? entry : entry?.types
  if (typeof types !== 'string') return undefined
  const path = types.startsWith('./src/')
    ? types.replace('./src/', './lib/types/').replace(/\.tsx?$/, '.d.ts')
    : types
  return join(pkgDir, path)
}

/**
 * Resolves the browser runtime file for a package from its `./client` export.
 * @param {string} pkgDir - installed package directory.
 * @returns {string | undefined} absolute client runtime path, or undefined when absent.
 */
export function clientRuntimeOf(pkgDir) {
  let manifest
  try {
    manifest = readJson(join(pkgDir, 'package.json'))
  } catch {
    return undefined
  }
  const entry = manifest.exports?.['./client']
  const runtime = typeof entry === 'string' ? entry : entry?.default
  if (typeof runtime !== 'string') return undefined
  const path = join(pkgDir, runtime)
  return path
}

/**
 * Classifies imported upstream specifiers against installed artifacts in the
 * sibling checkout across two axes:
 * 1. Declarations vs src: whether generated types reflect the latest source.
 * 2. Client runtime vs declarations: whether prebuilt browser bundles are up to
 *    date with their client declarations.
 * @param {string} harnessRoot - the sibling harness checkout root.
 * @param {string[]} specifiers - upstream specifiers imported by this repository.
 * @param {Map<string, string> | undefined} packages - optional pre-collected harness package map.
 * @param {string | undefined} installedRoot - optional `node_modules` the compiler resolves through.
 *   When a package's installed copy lies outside the sibling checkout, that copy
 *   is a registry install: its declarations are what typecheck reads, and the
 *   sibling's source freshness says nothing about them. Those packages are
 *   reported in `registry` instead of `stale`.
 * @returns {{stale: string[], staleRuntime: Array<{name: string, runtime: string}>, missing: string[], outside: string[], registry: Array<{name: string, dir: string}>}} categorized findings.
 */
export function collectArtifactProblems(harnessRoot, specifiers, packages, installedRoot) {
  const resolvedPackages = packages ?? collectHarnessPackages(harnessRoot)
  /** @type {string[]} */
  const stale = []
  /** @type {Array<{name: string, runtime: string}>} */
  const staleRuntime = []
  /** @type {string[]} */
  const missing = []
  /** @type {string[]} */
  const outside = []
  /** @type {Array<{name: string, dir: string}>} */
  const registry = []
  /** @type {Set<string>} */
  const registryNames = new Set()
  /** @type {Map<string, number | undefined>} */
  const sourceMtimeCache = new Map()
  /** @type {Set<string>} */
  const checkedClientPackages = new Set()
  const harnessReal = realDirOf(harnessRoot)
  for (const specifier of specifiers) {
    const name = specifier.split('/').slice(0, 2).join('/')
    const siblingDir = resolvedPackages.get(name)
    if (siblingDir === undefined) {
      outside.push(specifier)
      continue
    }
    // What typecheck actually resolves. A sibling checkout linked into
    // `node_modules` resolves back inside `harnessRoot`; a registry install
    // resolves to its own copy and must be judged by its version, not by a
    // build of a different generation that happens to sit next door.
    const installedDir =
      installedRoot === undefined ? undefined : realDirOf(join(installedRoot, name))
    const fromSibling =
      installedDir === undefined || harnessReal === undefined || isInside(harnessReal, installedDir)
    const pkgDir = fromSibling ? siblingDir : installedDir
    // The declaration the compiler resolves for *this* specifier: it decides
    // whether the import the plugin actually writes is backed by fresh types.
    const declaration = declarationOf(pkgDir, specifier)
    if (declaration === undefined || !existsSync(declaration)) {
      missing.push(specifier)
      continue
    }
    if (!fromSibling) {
      if (!registryNames.has(name)) {
        registryNames.add(name)
        // Only the harness packages move with the pin; the vendored libraries
        // carry their own floors and are checked as vendors.
        if (isDshPackage(name)) registry.push({ name, dir: /** @type {string} */ (installedDir) })
      }
      continue
    }
    const declarationMtime = statSync(declaration).mtimeMs
    // Cache the walk even when it finds nothing: a package whose `src/` is
    // absent stores `undefined`, and a `.get() === undefined` probe alone
    // would re-walk it for every specifier the plugin imports from it.
    if (!sourceMtimeCache.has(pkgDir)) {
      sourceMtimeCache.set(pkgDir, newestMtime(join(pkgDir, 'src')))
    }
    const sourceNewest = sourceMtimeCache.get(pkgDir)
    if (sourceNewest !== undefined && declarationMtime < sourceNewest) stale.push(specifier)
    // The browser arm answers the package, not the specifier, so report it once
    // however many of the package's faces this plugin imports. Its freshness is
    // judged against its own declarations (the client arm's), which is the pair
    // the page and the compiler respectively consume.
    if (!checkedClientPackages.has(name)) {
      checkedClientPackages.add(name)
      const runtime = clientRuntimeOf(pkgDir)
      if (runtime !== undefined && !existsSync(runtime)) {
        missing.push(`${name}/client`)
        continue
      }
      if (runtime !== undefined) {
        const clientDeclaration = declarationOf(pkgDir, `${name}/client`)
        if (clientDeclaration !== undefined && existsSync(clientDeclaration)) {
          if (statSync(runtime).mtimeMs < statSync(clientDeclaration).mtimeMs) {
            staleRuntime.push({ name, runtime: relative(harnessRoot, runtime) })
          }
        }
      }
    }
  }
  return { stale, staleRuntime, missing, outside, registry }
}

/**
 * Verify every imported upstream package's installed artifacts are current.
 *
 * Missing declarations are always a failure (typecheck cannot resolve them);
 * stale ones fail only under `--strict`: a stale sibling build weakens the
 * guarantee without blocking day-to-day work, and the release path is where the
 * guarantee has to hold.
 * @param {boolean} strict - treat stale artifacts as a failure.
 * @param {Map<string, string> | undefined} packages - optional pre-collected harness package map.
 * @param {string | undefined} pin - the exact pin, when registry installs are compared to it.
 * @returns {void}
 */
function checkArtifacts(strict, packages, pin) {
  if (!existsSync(harnessRoot)) {
    notes.push('sibling harness absent: upstream types come from the installed packages as-is')
    return
  }
  const { stale, staleRuntime, missing, outside, registry } = collectArtifactProblems(
    harnessRoot,
    importedSpecifiers(),
    packages,
    join(root, 'node_modules'),
  )
  if (missing.length > 0) {
    problems.push(
      `installed declarations missing for: ${missing.join(', ')}` +
        ' — run: npm run link:local-harness, then build the sibling harness',
    )
  }
  if (stale.length > 0) {
    const detail =
      `${stale.length} imported upstream package(s) have src newer than their built declarations` +
      ` (${stale.join(', ')}); typecheck resolves the older declarations` +
      ' — refresh with: pnpm --dir ../deepseek-harness run build'
    if (strict) problems.push(detail)
    else notes.push(detail)
  }
  if (staleRuntime.length > 0) {
    const detail =
      `${staleRuntime.length} imported upstream package(s) have a browser runtime older than their` +
      ` client declarations (${staleRuntime.map((entry) => `${entry.name} -> ${entry.runtime}`).join(', ')});` +
      ' rebuild with: pnpm --dir ../deepseek-harness run build:lib:client'
    if (strict) problems.push(detail)
    else notes.push(detail)
  }
  if (outside.length > 0) {
    notes.push(`${outside.length} specifier(s) resolve outside the sibling: ${outside.join(', ')}`)
  }
  if (registry.length > 0) {
    // A registry install is the tested line the pin names. Its declarations are
    // what typecheck resolves, so the sibling's build state is not evidence
    // about them; the version is.
    notes.push(
      `${registry.length} imported upstream package(s) are registry installs, not the sibling checkout;` +
        ' their declarations are checked against the pin instead of the sibling build',
    )
    if (pin !== undefined) {
      const wrong = []
      for (const entry of registry) {
        let version
        try {
          version = readJson(join(entry.dir, 'package.json')).version
        } catch {
          version = undefined
        }
        if (version !== pin) wrong.push(`${entry.name}@${version ?? 'unknown'}`)
      }
      if (wrong.length > 0) {
        problems.push(
          `installed harness packages do not match the pin ${pin}: ${wrong.join(', ')}` +
            ' — run: npm install, which resolves the tested line from the lockfile',
        )
      }
    }
  }
}

/**
 * The client-graph mirror in `client-graph-authority.mjs` claims to copy
 * `packages/client/tsdown.client.ts` at the pin tag. This check makes the
 * claim load-bearing: with a sibling checkout present, the three constants
 * are diffed against `git show dsh-v<pin>:…`. Without a sibling the unit
 * suite's snapshot fixture carries the proof (CI checks nothing here — the
 * registry install ships no tsdown file to compare against).
 */
/**
 * @param {string | undefined} pin - the exact pin.
 * @returns {string[]} human-readable problems.
 */
function collectMirrorProblems(pin) {
  if (!existsSync(harnessRoot)) return []
  const file = 'packages/client/tsdown.client.ts'
  const fileResult = pinnedFileOf(
    /** @param {string[]} args */ (args) =>
      execFileSync('git', ['-C', harnessRoot, ...args], { encoding: 'utf8' }),
    `dsh-v${pin}`,
    file,
  )
  if (fileResult.kind !== 'file') return [fileResult.message]
  const upstream = fileResult.source
  return clientMirrorProblems(upstream).map((problem) => `${problem} (dsh-v${pin}:${file})`)
}

/**
 * @param {string | undefined} pin - the exact pin.
 * @returns {string[]} human-readable problems.
 */
function collectClientPlatformProblems(pin) {
  if (!existsSync(harnessRoot)) return []
  const file = 'packages/client/web/src/platform.ts'
  const result = pinnedFileOf(
    /** @param {string[]} args */ (args) =>
      execFileSync('git', ['-C', harnessRoot, ...args], { encoding: 'utf8' }),
    `dsh-v${pin}`,
    file,
  )
  return result.kind === 'file' ? clientPlatformProblems(result.source) : [result.message]
}

/**
 * The pure decision core of the mirrored client-dependency gate.
 *
 * The browser bundle's third-party runtime dependencies mirror the sibling's
 * `packages/client/*` declarations and move with the harness pin, never on
 * their own. Floors are compared, not range spellings: `^18.2.0`, `~18.2.0`
 * and `18.2.0` all resolve to the same installed copy. The sibling may
 * declare one name with different floors across its own packages; the local
 * floor must equal one of them and the disagreement is reported as a note.
 * The mirror set decides which names are mirrored — a name it lists but the
 * local manifest does not declare is a lie about the bundle's runtime, and a
 * name the sibling no longer carries has nothing to mirror anymore. Names
 * the sibling declares without a local mirror are not a local obligation
 * (the mirror is a subset, and the client-graph guard catches an actual
 * inlined copy).
 * @param {Iterable<string>} mirrorNames - the mirrored names, shared with deps-check.
 * @param {Map<string, string>} localRanges - name to the manifest's declared range (dependencies
 *   and devDependencies merged by the caller; only mirrored names included).
 * @param {Map<string, string[]>} siblingDecls - name to the ranges the sibling's client manifests
 *   declare at the pin tag; `@types/*` fall back to the sibling root.
 * @returns {{problems: string[], notes: string[]}} in the collector's problem-string style.
 */
export function clientDepsMirrorProblems(mirrorNames, localRanges, siblingDecls) {
  const problems = []
  const notes = []
  for (const name of mirrorNames) {
    const range = localRanges.get(name)
    if (range === undefined) {
      problems.push(
        `mirrored client dependency "${name}" is in the mirror set but declared in neither dependencies nor devDependencies`,
      )
      continue
    }
    const localFloor = validRange(range) === null ? null : minVersion(range)
    if (localFloor === null) {
      problems.push(
        `mirrored client dependency "${name}" is "${range}", which is not a semver range the floor comparison can read`,
      )
      continue
    }
    const declared = siblingDecls.get(name)
    if (declared === undefined || declared.length === 0) {
      problems.push(
        `mirrored client dependency "${name}" is not declared by any packages/client manifest at the pin tag — the sibling no longer carries it; drop the mirror or the dependency`,
      )
      continue
    }
    const floors = new Set()
    let unreadable = false
    for (const siblingRange of declared) {
      const floor = validRange(siblingRange) === null ? null : minVersion(siblingRange)
      if (floor === null) {
        unreadable = true
        continue
      }
      floors.add(floor.version)
    }
    if (unreadable) {
      problems.push(
        `mirrored client dependency "${name}": the sibling declares a non-semver range at the pin tag (${declared.join(', ')})`,
      )
      continue
    }
    if (!floors.has(localFloor.version)) {
      problems.push(
        `mirrored client dependency "${name}" is "${range}" (floor ${localFloor.version}), but the pin tag declares ${[...floors].sort().join(' / ')} — align with the pin tag; these move with the harness, never on their own`,
      )
      continue
    }
    if (floors.size > 1) {
      notes.push(
        `the sibling declares "${name}" with floors ${[...floors].sort().join(' / ')} across its client packages; the local floor ${localFloor.version} matches one of them`,
      )
    }
  }
  return { problems, notes }
}

/**
 * The pinned client declarations the mirror is compared against.
 *
 * With a sibling checkout the tag itself is the authority. Without one — a
 * registry-only CI install — the committed fixture carries the same table, so
 * the gate still has an authority instead of going silent; a fixture whose pin
 * is not the current pin fails rather than drifting.
 * @param pin - the exact harness version.
 * @returns name to the ranges declared at the pin, or undefined when no
 *   authority is available (already reported).
 */
/**
 * @param {string | undefined} pin - the exact harness version.
 * @returns {Record<string, string[]> | undefined} name to the ranges declared at the pin,
 *   or undefined when no authority is available (already reported).
 */
function pinnedClientDeclarations(pin) {
  const fromFixture = () => {
    const fixturePath = join(root, 'tests', 'fixtures', 'harness-mirrored-deps-pin.json')
    let fixture
    try {
      fixture = readJson(fixturePath)
    } catch {
      notes.push(
        `no sibling checkout and no ${relative(root, fixturePath)}: the mirrored client dependencies were not verified`,
      )
      return undefined
    }
    if (fixture.pin !== `dsh-v${pin}`) {
      problems.push(
        `${relative(root, fixturePath)} describes ${fixture.pin}, the pin is dsh-v${pin}` +
          ' — re-extract with: node scripts/extract-mirrored-deps.mjs',
      )
      return undefined
    }
    return fixture.declarations
  }
  if (!existsSync(harnessRoot)) return fromFixture()
  /** @param {string[]} args */
  const run = (args) => execFileSync('git', ['-C', harnessRoot, ...args], { encoding: 'utf8' })
  try {
    run(['rev-parse', '--verify', `dsh-v${pin}^{commit}`])
  } catch {
    notes.push(
      `tag dsh-v${pin} is unavailable in the sibling checkout: using the committed mirror fixture`,
    )
    return fromFixture()
  }
  try {
    return mirroredDeclarationsOf(run, `dsh-v${pin}`)
  } catch (error) {
    problems.push(
      `tag dsh-v${pin} exists but its mirrored client contract could not be read: ${/** @type {Error} */ (error).message}`,
    )
    return undefined
  }
}

/**
 * The executable half of the mirrored client-dependency gate. The local
 * mirrored ranges are diffed against the declarations at the pin tag — the
 * same authority the client-graph mirror uses, never the sibling's working
 * tree — and against the committed fixture when no sibling checkout exists.
 * @param {string | undefined} pin - the exact harness version.
 * @param {PackageManifest} manifest - parsed package.json.
 * @returns {string[]} human-readable problems.
 */
function collectClientDepsMirrorProblems(pin, manifest) {
  const declarations = pinnedClientDeclarations(pin)
  if (declarations === undefined) return []
  const siblingDecls = new Map(Object.entries(declarations))
  /** @type {Map<string, string>} */
  const localRanges = new Map()
  for (const section of /** @type {['dependencies', 'devDependencies']} */ ([
    'dependencies',
    'devDependencies',
  ])) {
    for (const [name, range] of Object.entries(manifest[section] ?? {})) {
      if (HARNESS_MIRRORED.has(name) && typeof range === 'string') localRanges.set(name, range)
    }
  }
  const { problems, notes: gateNotes } = clientDepsMirrorProblems(
    HARNESS_MIRRORED,
    localRanges,
    siblingDecls,
  )
  notes.push(...gateNotes)
  return problems
}

/**
 * Rewrite every harness face of a manifest to the pin. Mutates
 * `manifest` in place. Dev and overrides take the exact pin; peers take
 * `>=pin` and `engines.dsh` takes the bounded tested line `>=pin <bound>`.
 * The manifest carries no other derived face: `dsh.harnessRange` was a
 * self-invented field the runtime never read. Do not reintroduce it.
 * @param {PackageManifest} manifest - parsed package.json (mutated in place).
 * @param {string} version - the exact new pin.
 * @param {string[]} [lockedPackageNames] - installed harness closure to include in exact overrides.
 * @returns {PackageManifest} the same manifest for chaining/tests.
 */
export function applyPinToManifest(manifest, version, lockedPackageNames = []) {
  const names = new Set([
    ...Object.keys(manifest.dependencies ?? {}),
    ...Object.keys(manifest.devDependencies ?? {}),
    ...lockedPackageNames,
  ])
  manifest.overrides = { ...manifest.overrides }
  for (const name of names) if (isDshPackage(name)) manifest.overrides[name] = version
  for (const section of EXACT_VERSION_SECTIONS) {
    for (const name of Object.keys(manifest[section] ?? {})) {
      if (isDshPackage(name)) manifest[section][name] = version
    }
  }
  for (const name of Object.keys(manifest.peerDependencies ?? {})) {
    if (isDshPackage(name)) manifest.peerDependencies[name] = `>=${version}`
  }
  manifest.engines = { ...manifest.engines, dsh: `>=${version} <${harnessUpperBoundOf(version)}` }
  return manifest
}

/**
 * Move the pin; the caller re-runs the check against what was written.
 * @param {string} version - the exact new pin.
 * @param {string | undefined} previous - the pin being replaced, when known.
 * @returns {void}
 */
function writePin(version, previous) {
  if (previous === undefined || !VERSION_PATTERN.test(version)) {
    problems.push(
      previous === undefined
        ? 'cannot move the pin: devDependencies do not agree on one exact @deepseek-ai/dsh-* version'
        : `--write needs an exact version, got "${version}"`,
    )
    return
  }
  let toolchain
  try {
    toolchain = extractHarnessToolchain(harnessRoot, version)
  } catch (error) {
    problems.push(
      `cannot move the pin: read packageManager at dsh-v${version} in the sibling harness: ${/** @type {Error} */ (error).message}`,
    )
    return
  }
  const lockPath = join(root, 'package-lock.json')
  const lockedPackageNames = Object.keys(
    (existsSync(lockPath) ? readJson(lockPath).packages : undefined) ?? {},
  )
    .map(packageNameFromLockPath)
    .filter(/** @param {string | undefined} name */ (name) => name !== undefined)
  const manifest = applyPinToManifest(readJson(pkgPath), version, lockedPackageNames)
  writeFileSync(pkgPath, `${JSON.stringify(manifest, null, 2)}\n`)
  writeFileSync(toolchainFixture, `${JSON.stringify(toolchain, null, 2)}\n`)
  const consumer = readJson(consumerManifestPath)
  consumer.dependencies['@deepseek-ai/dsh'] = version
  consumer.dependencies.pnpm = pnpmVersion(toolchain.packageManager)
  writeFileSync(consumerManifestPath, `${JSON.stringify(consumer, null, 2)}\n`)
  for (const path of HARNESS_PIN_DOCS) {
    const file = join(root, path)
    writeFileSync(file, withHarnessDocPin(path, readFileSync(file, 'utf8'), version))
  }
  for (const path of PACKAGE_VERSION_DOCS) {
    const file = join(root, path)
    writeFileSync(
      file,
      withPackageDocVersion(readFileSync(file, 'utf8'), /** @type {string} */ (manifest.version)),
    )
  }
}

/**
 * Print the accumulated diagnostics and set the exit code.
 * @returns {void}
 */
function report() {
  for (const line of notes) console.log(`note: ${line}`)
  if (problems.length > 0) {
    for (const line of problems) console.error(`harness state: ${line}`)
    process.exitCode = 1
  }
}

/**
 * Name the relationship between the sibling working tree and the pinned tag.
 * The checks read the tag, so a sibling checkout ahead of it is reported as
 * context.
 * @param {string} pin - the exact pin.
 * @param {string | undefined} version - sibling package version.
 * @param {string | undefined} head - sibling HEAD commit.
 * @param {string | undefined} tag - commit named by dsh-v<pin>.
 * @returns {string | undefined} a note, or undefined when they agree.
 */
export function siblingAlignmentNote(pin, version, head, tag) {
  if (version === undefined) return undefined
  if (version !== pin) return `sibling harness is ${version}, pin ${pin}; checks read dsh-v${pin}`
  if (head !== undefined && tag !== undefined && head !== tag)
    return `sibling HEAD ${head.slice(0, 12)} is not dsh-v${pin} (${tag.slice(0, 12)}); checks read the tag`
  return undefined
}

/**
 * @param {boolean} strict - treat stale artifacts as a failure.
 * @returns {string | undefined} the pin, or undefined when it cannot be determined.
 */
function runCheck(strict) {
  const manifest = readJson(pkgPath)
  const nodeRange = manifest.engines?.node
  if (!nodeRange || !satisfies(process.version, nodeRange)) {
    problems.push(`Node.js ${process.version} is outside engines.node ${JSON.stringify(nodeRange)}`)
    report()
    return undefined
  }
  const packages = existsSync(harnessRoot) ? collectHarnessPackages(harnessRoot) : new Map()
  const pin = checkPin(manifest, packages)
  if (existsSync(harnessRoot) && pin !== undefined) {
    try {
      const siblingVersion = readJson(join(harnessRoot, 'package.json')).version
      const head = execFileSync('git', ['-C', harnessRoot, 'rev-parse', 'HEAD'], {
        encoding: 'utf8',
      }).trim()
      const tag = execFileSync('git', ['-C', harnessRoot, 'rev-parse', `dsh-v${pin}^{commit}`], {
        encoding: 'utf8',
      }).trim()
      const note = siblingAlignmentNote(pin, siblingVersion, head, tag)
      if (note !== undefined) notes.push(note)
    } catch (error) {
      notes.push(`sibling harness alignment unavailable: ${/** @type {Error} */ (error).message}`)
    }
  }
  for (const path of HARNESS_PIN_DOCS)
    problems.push(
      ...harnessDocPinProblems(
        path,
        readFileSync(join(root, path), 'utf8'),
        /** @type {string} */ (pin),
      ),
    )
  for (const path of HARNESS_REVIEW_DOCS)
    problems.push(
      ...harnessReviewProblems(
        path,
        readFileSync(join(root, path), 'utf8'),
        /** @type {string} */ (pin),
      ),
    )
  for (const path of PACKAGE_VERSION_DOCS)
    problems.push(
      ...packageDocVersionProblems(path, readFileSync(join(root, path), 'utf8'), manifest.version),
    )

  // Vendored framework packages version independently of the pin, so no other
  // face covers them. A mismatch loads a second Cordis instance into the
  // profile, which is a hard failure in both modes: unlike a stale sibling
  // build, there is nothing here that only the release path has to prove.
  problems.push(...collectVendorProblems(harnessRoot, manifest, packages, pin))
  // The mirror drift is a release-path lie about what the running host
  // inlines, so it fails in both modes like the vendor check does.
  problems.push(...collectMirrorProblems(pin))
  problems.push(...collectClientPlatformProblems(pin))
  // The mirrored third-party client dependencies must agree with the pin tag
  // too; their drift only surfaces as a typecheck/test-vs-runtime mismatch
  // after a harness upgrade, so it fails in both modes like the mirror does.
  problems.push(...collectClientDepsMirrorProblems(pin, manifest))
  if (pin !== undefined) {
    try {
      const snapshot = readHarnessToolchain(harnessRoot, pin)
      problems.push(
        ...consumerProblems(
          readJson(consumerManifestPath),
          readJson(consumerLockPath),
          pin,
          snapshot,
        ),
      )
    } catch (error) {
      problems.push(`invalid harness toolchain snapshot: ${/** @type {Error} */ (error).message}`)
    }
  }
  checkArtifacts(strict, packages, pin)
  report()
  if (problems.length === 0) console.log(`harness state ok: pin ${pin}`)
  return pin
}

const isMain =
  process.argv[1] !== undefined && resolve(process.argv[1]) === fileURLToPath(import.meta.url)

if (isMain) {
  const writeIndex = process.argv.indexOf('--write')
  if (writeIndex !== -1) {
    const version = process.argv[writeIndex + 1]
    if (version === undefined) {
      console.error('usage: node scripts/harness-state.mjs --write <version>')
      process.exitCode = 1
    } else {
      const previous = pinnedVersion(readJson(pkgPath))
      writePin(version, previous)
      if (problems.length > 0) {
        report()
      } else {
        console.log(`pin moved ${previous} -> ${version}`)
        // Check both lockfiles against the new pin.
        runCheck(false)
      }
    }
  } else {
    runCheck(process.argv.includes('--strict'))
  }
}
