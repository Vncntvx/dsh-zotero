/**
 * Client-graph runtime authority for the dsh-zotero browser bundle.
 *
 * Pure predicates and the esbuild resolve/metafile plugin that keep host
 * authority (zod codecs, Typert manifest, host services) out of
 * `lib/client.js`. `scripts/build-client.mjs` consumes this module; unit
 * tests drive the same rules against fixture graphs.
 */
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parse } from '@babel/parser'

/** Platform imports must be served by the pinned host loader table. */
export const CLIENT_EXTERNALS = [
  'react',
  'react/jsx-runtime',
  'react-dom',
  'react-dom/client',
  'zod',
  // typert-protocol's public entry resolves Cordis before tree shaking, even for RemoteError.
  '@deepseek-ai/cordis',
  '@deepseek-ai/dsh-client-store',
  '@deepseek-ai/dsh-client-ui-primitives',
  '@tanstack/react-virtual',
]

/**
 * Normalize a module specifier onto the graph row that owns it: a plugin
 * bundle is its package's client half, so `<name>/client` and the bare name
 * resolve to the same exports.
 * @param spec {string} module specifier.
 * @returns {string} the specifier with one trailing `/client` removed.
 */
export function stripClientSuffix(spec) {
  return spec.endsWith('/client') ? spec.slice(0, -'/client'.length) : spec
}

/**
 * Whether the pinned host loader serves a client specifier, in either spelling.
 * Externals stay keyed by root name (PLATFORM_MODULES uses root names); this
 * predicate is the one place that also accepts the `/client` subpath bundles
 * actually emit.
 * @param name {string} module specifier.
 * @returns {boolean} true when the host table serves it.
 */
export function coversClientSpecifier(name) {
  return CLIENT_EXTERNALS.includes(name) || CLIENT_EXTERNALS.includes(stripClientSuffix(name))
}

/**
 * Whether a harness specifier may enter the client graph: it is either served
 * by the host platform table (external) or explicitly inline-safe at the pin.
 * @param specifier {string} module specifier.
 * @returns {boolean} true when the specifier is a platform external or inline-safe module.
 */
export function isAllowedHarnessClientSpecifier(specifier) {
  return coversClientSpecifier(specifier) || isInlineSafeHarness(specifier)
}

/**
 * Compare declared externals with the pinned host's actual PLATFORM_MODULES literal.
 * @param source {string} the pinned host platform module source.
 * @param externals {string[]} the client externals the host table must serve.
 * @returns {string[]} human-readable problems; empty when every external is served.
 */
export function clientPlatformProblems(source, externals = CLIENT_EXTERNALS) {
  const parsed = parse(source, { sourceType: 'module', plugins: ['typescript'] })
  const declarations = parsed.program.body.flatMap((node) =>
    node.type === 'ExportNamedDeclaration' && node.declaration?.type === 'VariableDeclaration'
      ? node.declaration.declarations
      : [],
  )
  const target = declarations.find(
    (node) => node.id.type === 'Identifier' && node.id.name === 'PLATFORM_MODULES',
  )
  const expression = target?.init?.type === 'TSAsExpression' ? target.init.expression : target?.init
  if (
    expression?.type !== 'ArrayExpression' ||
    expression.elements.some((node) => node?.type !== 'StringLiteral')
  )
    return ['Pinned host has no static string PLATFORM_MODULES declaration']
  const entries = /** @type {import('@babel/types').StringLiteral[]} */ (expression.elements).map(
    (node) => node.value,
  )
  const available = new Set(entries)
  return externals
    .filter((name) => !available.has(name))
    .map((name) => `Client external ${name} is absent from the pinned host PLATFORM_MODULES`)
}

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..').replaceAll('\\', '/')

/**
 * Local sources the browser graph may value-import.
 *
 * Written as **runtime authority**, not as a denylist of files that happen to
 * import zod today:
 *
 * - `src/client/**`: the browser half.
 * - `src/sources/**`: the host-safe source ledger both halves read (no React,
 *   no zod, no host Context merges).
 * - Shared pure surfaces both halves already use: wire identity (`contract`),
 *   settings wire name (`settings-namespace`), JSON guards (`json`), the
 *   `zotero://` ref grammar (`ref-grammar`), export-key grammar
 *   (`export-items`), the changes projection contract (`changes-contract`),
 *   the literal search-tag rule (`search-tags`), the browse row classification (`browse-rows`), the evidence-passage
 *   shape (`evidence-item`), the runtime constants module (`constants`, which
 *   only carries values and type-only imports), the wire boundary schemas
 *   (`wire-schemas`) both codec arms materialize, and the durable-result
 *   receipt line (`result-receipt`) both halves must read alike.
 *
 * Host codecs, the Typert manifest, the host Remote service, providers, tools,
 * and the HTTP stack must never enter this graph. A new shared module joins
 * this list deliberately and must stay free of host authority.
 */
export const CLIENT_SAFE_LOCAL =
  /^src\/(?:client(?:\/|$)|sources(?:\/|$)|artifact-(?:images|reader-preferences)\.(?:ts|js|mjs|cjs)$|(?:library-preferences|journal-metrics)\.(?:ts|js|mjs|cjs)$|enrichment-preferences\.(?:ts|js|mjs|cjs)$|enrichment-model-catalog\.(?:ts|js|mjs|cjs)$|contract\.(?:ts|js|mjs|cjs)$|settings-namespace\.(?:ts|js|mjs|cjs)$|(?:json|utf16|sha256-hex|abort|too-large-limit)\.(?:ts|js|mjs|cjs)$|ref-grammar\.(?:ts|js|mjs|cjs)$|export-items\.(?:ts|js|mjs|cjs)$|changes-contract\.(?:ts|js|mjs|cjs)$|search-tags\.(?:ts|js|mjs|cjs)$|browse-rows\.(?:ts|js|mjs|cjs)$|evidence-item\.(?:ts|js|mjs|cjs)$|constants\.(?:ts|js|mjs|cjs)$|credential-names\.(?:ts|js|mjs|cjs)$|wire-schemas\.(?:ts|js|mjs|cjs)$|creators\.(?:ts|js|mjs|cjs)$|media-types\.(?:ts|js|mjs|cjs)$|parsed-title\.(?:ts|js|mjs|cjs)$|result-receipt\.(?:ts|js|mjs|cjs)$|race-signal\.(?:ts|js|mjs|cjs)$|skills\/research-stages\.(?:ts|js|mjs|cjs)$)/

/**
 * Packages the host half owns. Boundary schema materialization (schemastery
 * for Config schemas) is host registration only; the client Remote face
 * mounts structural descriptors. Zod is externalized as a shared platform module.
 */
export const HOST_ONLY_PACKAGE_RESOLVE = /^@deepseek-ai\/schemastery(?:\/|$)/
export const HOST_ONLY_PACKAGE_INPUT = /(?:^|\/)node_modules\/@deepseek-ai\/schemastery(?:\/|$)/

/**
 * The third-party packages this bundle may bring **into itself**, with no
 * runtime dependency on the loader's module table. Every entry must be a
 * package the browser bundle genuinely bundles; a package absent from both
 * this list and `EXTERNALS` is refused, so a later import cannot slip in
 * as a silent second copy of a module the shell already shares.
 *
 * The list includes clsx and the pure Markdown parser closure that turns
 * remote image references into links. These packages have no module identity
 * the shell needs to share. React and its family stay external so every
 * bundle uses one instance.
 */
export const CLIENT_INLINE_PACKAGES = [
  'clsx',
  'css-tree',
  'mdn-data',
  'source-map-js',
  ...[
    'ccount',
    'character-entities',
    'decode-named-character-reference',
    'devlop',
    'escape-string-regexp',
    'katex',
    'longest-streak',
    'markdown-table',
    'mdast-util-find-and-replace',
    'mdast-util-from-markdown',
    'mdast-util-gfm',
    'mdast-util-gfm-autolink-literal',
    'mdast-util-gfm-footnote',
    'mdast-util-gfm-strikethrough',
    'mdast-util-gfm-table',
    'mdast-util-gfm-task-list-item',
    'mdast-util-phrasing',
    'mdast-util-to-markdown',
    'mdast-util-to-string',
    'micromark',
    'micromark-core-commonmark',
    'micromark-extension-gfm',
    'micromark-extension-gfm-autolink-literal',
    'micromark-extension-gfm-footnote',
    'micromark-extension-gfm-strikethrough',
    'micromark-extension-gfm-table',
    'micromark-extension-gfm-tagfilter',
    'micromark-extension-gfm-task-list-item',
    'micromark-factory-destination',
    'micromark-factory-label',
    'micromark-factory-space',
    'micromark-factory-title',
    'micromark-factory-whitespace',
    'micromark-util-character',
    'micromark-util-chunked',
    'micromark-util-classify-character',
    'micromark-util-combine-extensions',
    'micromark-util-decode-numeric-character-reference',
    'micromark-util-decode-string',
    'micromark-util-edit-map',
    'micromark-util-encode',
    'micromark-util-html-tag-name',
    'micromark-util-normalize-identifier',
    'micromark-util-resolve-all',
    'micromark-util-sanitize-uri',
    'micromark-util-subtokenize',
    'micromark-util-symbol',
    'unist-util-is',
    'unist-util-stringify-position',
    'unist-util-visit',
    'unist-util-visit-parents',
    'zwitch',
  ],
]

/**
 * Whether a `node_modules/` graph input belongs to a package the allowlist
 * admits. A file's package is the one that physically owns it, so a nested
 * dependency (`node_modules/a/node_modules/b/...`) is judged as `b` (the
 * package whose code would actually be bundled), and not as its parent. The
 * leading `.*` is greedy precisely to select the last `node_modules/` segment.
 * @param key {string} normalized metafile input key.
 * @returns {string | undefined} the package name when the input is inside one, else undefined.
 */
export function packageNameOf(key) {
  const match = /^(?:.*\/)?node_modules\/(@[^/]+\/[^/]+|[^/]+)(?:\/|$)/.exec(key)
  if (match === null || match[1] === undefined) return undefined
  return match[1]
}

/**
 * Harness specifiers a client bundle may **inline**. Counterpart of the three
 * constants in `packages/client/tsdown.client.ts` **at the harness pin tag**
 * (`dsh-v<pin>` from the manifest): `INLINE_SAFE`,
 * `GENERATED_REMOTE`, `VENDORED_LIBRARY`. Keep this table in step with that
 * file: never invent a fourth arm here.
 *
 * The source of truth is the tag's version of the file — not the sibling
 * working copy and not its HEAD, both of which can be far ahead of the pin
 * the installed packages resolve to. Two guards hold the line: the snapshot
 * fixture `tests/fixtures/harness-client-graph-pin.json` (extracted from the
 * tag, CI-proof) and `collectMirrorProblems` in `scripts/harness-state.mjs`
 * (diffs the mirror against `git show dsh-v<pin>:…` whenever a sibling
 * checkout is present). A harness bump re-extracts the fixture and this
 * mirror from the new tag; never copy them from the working tree.
 */
export const INLINE_SAFE =
  /^(?:@deepseek-ai\/dsh-(?:file-reference|fs-patch|session|llm|tools|brand|error|official-bundles|deque|output-retention|typert-protocol|util-code-language|util-crypto|util-text-search|util-time|util-values|util-workspace-path)(?:\/|$)|@deepseek-ai\/dsh-util-file-drag$|@deepseek-ai\/dsh-token-meter\/client$|@deepseek-ai\/dsh-commands\/builtin$|@deepseek-ai\/dsh-native-command\/types$|@deepseek-ai\/dsh-host-open-in-app\/shared$|@deepseek-ai\/dsh-plugin-manager\/(?:grammar|registry)$|@deepseek-ai\/dsh-session-reference\/grammar$|@deepseek-ai\/dsh-plugin-market-index\/source$|@deepseek-ai\/dsh-agent-preset-registry\/display$|@deepseek-ai\/dsh-api-workspace-controller\/default-workspace$|@deepseek-ai\/dsh-api-session-controller\/client\/directories$|@deepseek-ai\/dsh-spill-policy\/notice$)/
export const GENERATED_REMOTE = /^@deepseek-ai\/dsh-[a-z0-9]+(?:-[a-z0-9]+)*\/remote$/
export const VENDORED_LIBRARY =
  /^@deepseek-ai\/(?:(?:cosmokit|schemastery)(?:\/|$)|cordis-plugin-timer$)/

/**
 * Whether a harness `@deepseek-ai/*` specifier may enter the client bundle by
 * inlining (as opposed to the loader module table / `EXTERNALS`).
 * @param specifier {string} the import specifier as resolved.
 * @returns {boolean} true when the harness purity rule allows an inline copy.
 */
export function isInlineSafeHarness(specifier) {
  return (
    INLINE_SAFE.test(specifier) ||
    GENERATED_REMOTE.test(specifier) ||
    VENDORED_LIBRARY.test(specifier)
  )
}

/**
 * Normalize an esbuild metafile input key to a posix `src/...` /
 * `node_modules/...` spelling.
 * @param key {string} raw metafile input path.
 * @returns {string} normalized key.
 */
function normalizeInputKey(key) {
  const normalized = key.replaceAll('\\', '/').replace(/^\.\//, '')
  if (normalized.startsWith(`${root}/`)) return normalized.slice(root.length + 1)
  if (packageNameOf(normalized) !== undefined) return normalized
  const source = normalized.lastIndexOf('/src/')
  return source < 0 ? normalized : normalized.slice(source + 1)
}

/**
 * One client-graph violation: the input, its classification, and why it may not ship.
 * @typedef {{
 *   kind: 'host-package' | 'unknown-package' | 'host-local',
 *   key: string,
 *   detail: string,
 * }} ClientGraphViolation
 */

/**
 * Classify client-graph inputs against runtime authority.
 * @param inputs {Record<string, unknown> | undefined} esbuild `metafile.inputs` (or equivalent path→record map).
 * @param [inlineSafePackages] {ReadonlySet<string>} packages whose resolved inline-safe entry the build observed; the resolve gate has already refused every non-allowed harness specifier.
 * @returns {ClientGraphViolation[]} violations, each naming the input and why it may not ship.
 */
export function clientGraphViolations(inputs, inlineSafePackages = new Set()) {
  /** @type {ClientGraphViolation[]} */
  const violations = []
  for (const raw of Object.keys(inputs ?? {})) {
    const key = normalizeInputKey(raw)
    if (HOST_ONLY_PACKAGE_INPUT.test(key)) {
      violations.push({
        kind: 'host-package',
        key,
        detail: 'host-owned package — browser code consumes the client-safe wire schemas',
      })
      continue
    }
    const pkg = packageNameOf(key)
    if (pkg !== undefined) {
      // A bundled package must be a declared choice: either an allowed
      // third-party module (CLIENT_INLINE_PACKAGES), or an inline-safe
      // harness utility (isInlineSafeHarness). Anything else (including
      // an `EXTERNALS` package that got inlined, which would give the page
      // a second copy of a shared module) is refused.
      if (
        pkg !== '@deepseek-ai/schemastery' &&
        !CLIENT_INLINE_PACKAGES.includes(pkg) &&
        !isInlineSafeHarness(pkg) &&
        !inlineSafePackages.has(pkg)
      ) {
        violations.push({
          kind: 'unknown-package',
          key,
          detail:
            `package "${pkg}" is neither externalized nor on CLIENT_INLINE_PACKAGES` +
            ' — add it to EXTERNALS when the loader table serves it' +
            ' (harness packages/client/web/src/platform.ts PLATFORM_MODULES),' +
            ' or to CLIENT_INLINE_PACKAGES when the bundle should carry its only copy',
        })
      }
      continue
    }
    // Only the plugin's own `src/**` tree is subject to the local allowlist.
    // A metafile also carries build inputs that are not source — the package
    // manifest, lockfiles, fixtures — and those are not host authority, so
    // they are skipped. A local *source* import from outside `src/` is still
    // caught above, by the package branch, whenever it resolves to a package.
    if (!key.startsWith('src/')) continue
    if (!CLIENT_SAFE_LOCAL.test(key)) {
      violations.push({
        kind: 'host-local',
        key,
        detail:
          'not on the client-safe local allowlist (src/client/** + shared pure surfaces) — host authority stays on the host half',
      })
    }
  }
  return violations
}

/**
 * Esbuild plugin: refuse host-only packages at resolve time, then re-check
 * every local `src/**` input (and any `node_modules/zod`) via metafile on
 * each successful build. Independent of minify and of path comments.
 * @returns {import('esbuild').Plugin} the `client-graph-authority` esbuild plugin.
 */
export function createClientAuthorityPlugin() {
  return {
    name: 'client-graph-authority',
    setup(build) {
      /** @type {Set<string>} */
      const inlineSafePackages = new Set()
      build.onStart(() => {
        inlineSafePackages.clear()
      })
      build.onResolve({ filter: /^@deepseek-ai\// }, (args) => {
        if (isInlineSafeHarness(args.path)) {
          const parts = args.path.split('/')
          inlineSafePackages.add(args.path.startsWith('@') ? parts.slice(0, 2).join('/') : parts[0])
        }
        return undefined
      })
      build.onResolve({ filter: HOST_ONLY_PACKAGE_RESOLVE }, (args) => {
        return {
          errors: [
            {
              text:
                `client graph resolved host-owned package "${args.path}" from ${args.importer || '(entry)'}` +
                ' — import structural identity from src/contract.ts;' +
                ' host runtime and schemastery configuration stay outside the browser graph' +
                ' and must never enter src/client',
            },
          ],
        }
      })
      build.onResolve({ filter: /^@deepseek-ai\// }, (args) => {
        if (isAllowedHarnessClientSpecifier(args.path)) return undefined
        return {
          errors: [
            {
              text:
                `client graph authority: harness module "${args.path}" from ${args.importer || '(entry)'}` +
                ' may not be inlined or externalized — only platform externals and inline-safe harness' +
                ' specifiers may enter the bundle; add it to EXTERNALS when the loader table serves it' +
                ' or keep it type-only',
            },
          ],
        }
      })
      build.onEnd((result) => {
        if (result.errors.length > 0) return
        const violations = clientGraphViolations(result.metafile?.inputs, inlineSafePackages)
        if (violations.length === 0) return undefined
        return {
          errors: violations.map((violation) => ({
            text: `client graph authority: ${violation.key} — ${violation.detail}`,
          })),
        }
      })
    },
  }
}

/**
 * Compare both pattern and flags of every mirrored constant with the pinned source.
 * @param source {string} the pinned host platform module source.
 * @returns {string[]} human-readable mirror problems; empty when the mirrors match.
 */
export function clientMirrorProblems(source) {
  const parsed = parse(source, { sourceType: 'module', plugins: ['typescript'] })
  const declarations = parsed.program.body.flatMap((node) => {
    const declaration = node.type === 'ExportNamedDeclaration' ? node.declaration : node
    return declaration?.type === 'VariableDeclaration' ? declaration.declarations : []
  })
  const problems = []
  for (const [name, mirror] of /** @type {[string, RegExp][]} */ ([
    ['INLINE_SAFE', INLINE_SAFE],
    ['GENERATED_REMOTE', GENERATED_REMOTE],
    ['VENDORED_LIBRARY', VENDORED_LIBRARY],
  ])) {
    const binding = declarations.find(
      (node) => node.id.type === 'Identifier' && node.id.name === name,
    )
    if (binding?.init?.type !== 'RegExpLiteral') {
      problems.push(`upstream ${name} has no static regular-expression declaration`)
      continue
    }
    const upstream = new RegExp(binding.init.pattern, binding.init.flags)
    if (upstream.source !== mirror.source || upstream.flags !== mirror.flags)
      problems.push(
        `client-graph mirror ${name} does not match the pin tag (pattern or flags) — re-extract the mirror and tests/fixtures/harness-client-graph-pin.json from the tag`,
      )
  }
  return problems
}
