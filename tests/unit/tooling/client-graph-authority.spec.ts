/**
 * Client-graph authority unit rules: the browser bundle may only contain
 * client-safe local sources and platform modules. Host codecs, the Typert
 * manifest, zod, and schemastery must fail at resolve time or via the
 * metafile allowlist.
 */

import { describe, expect, it } from 'vitest'
import * as esbuild from 'esbuild'
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  createClientAuthorityPlugin,
  CLIENT_EXTERNALS,
  clientPlatformProblems,
  clientMirrorProblems,
  clientGraphViolations,
  isAllowedHarnessClientSpecifier,
  GENERATED_REMOTE,
  INLINE_SAFE,
  isInlineSafeHarness,
  VENDORED_LIBRARY,
} from '../../../scripts/client-graph-authority.mjs'
import { pinnedHarness } from '../../../scripts/style-tokens.mjs'

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), '../../..')

describe('pinned browser platform', () => {
  it('accepts every external only when the host loader actually declares it', () => {
    const source = `export const PLATFORM_MODULES=${JSON.stringify(CLIENT_EXTERNALS)} as const`
    expect(clientPlatformProblems(source)).toEqual([])
    for (const missing of CLIENT_EXTERNALS) {
      const changed = `export const PLATFORM_MODULES=${JSON.stringify(CLIENT_EXTERNALS.filter((name) => name !== missing))} as const`
      expect(clientPlatformProblems(changed)).toEqual([
        `Client external ${missing} is absent from the pinned host PLATFORM_MODULES`,
      ])
    }
  })

  it('does not accept names present only in a comment or fixture string', () => {
    expect(
      clientPlatformProblems(
        `// export const PLATFORM_MODULES=['react']\nconst fixture="export const PLATFORM_MODULES=['react']"`,
        ['react'],
      ),
    ).toHaveLength(1)
    expect(
      clientPlatformProblems('export const PLATFORM_MODULES=[...dynamic]', ['react']),
    ).toHaveLength(1)
  })
})

function metafileOf(paths: readonly string[]) {
  const inputs: Record<string, { bytes: number }> = {}
  for (const path of paths) inputs[path] = { bytes: 1 }
  return inputs
}

function authorityBuild(contents: string) {
  return esbuild.build({
    stdin: {
      contents,
      resolveDir: join(repoRoot, 'src/client'),
      loader: 'ts',
    },
    bundle: true,
    write: false,
    format: 'cjs',
    platform: 'browser',
    target: 'es2022',
    jsx: 'automatic',
    metafile: true,
    external: ['react', 'react/jsx-runtime', 'zod'],
    plugins: [createClientAuthorityPlugin()],
  })
}

describe('client graph authority', () => {
  it.each([
    'src/config.ts',
    'dsh-zotero/src/config.ts',
    '/checkout/dsh-zotero/src/config.ts',
    'C:\\checkout\\dsh-zotero\\src\\config.ts',
  ])('rejects host authority regardless of input path spelling: %s', (path) => {
    expect(clientGraphViolations(metafileOf([path]))).toEqual([
      expect.objectContaining({ kind: 'host-local', key: 'src/config.ts' }),
    ])
  })
  it('keeps build inputs outside the source tree out of the host-local verdict', () => {
    // A metafile carries build inputs that are not source — the manifest, the
    // lockfile, fixtures. They are not host authority, so the local allowlist
    // does not judge them; only the plugin's own `src/**` tree does.
    const violations = clientGraphViolations(
      metafileOf(['package.json', 'package-lock.json', 'tsconfig.client.json']),
    )
    expect(violations).toEqual([])
  })

  it('allows client-safe local sources and the inline allowlist', () => {
    const violations = clientGraphViolations(
      metafileOf([
        'src/client/index.ts',
        'src/wire-schemas.ts',
        'src/contract.ts',
        'src/settings-namespace.ts',
        'src/json.ts',
        'src/ref-grammar.ts',
        'src/export-items.ts',
        'src/changes-contract.ts',
        'src/browse-rows.ts',
        'src/evidence-item.ts',
        'src/creators.ts',
        'src/media-types.ts',
        'src/credential-names.ts',
        'src/enrichment-preferences.ts',
        'src/skills/research-stages.ts',
        'node_modules/clsx/dist/clsx.mjs',
        'node_modules/character-entities/index.js',
        'node_modules/@deepseek-ai/dsh-util-values/lib/index.js',
      ]),
    )
    expect(violations).toEqual([])
  })

  it('rejects a package that is neither external nor on the inline allowlist', () => {
    // The hole this closes: react-dom is a platform module the shell shares,
    // so bundling it would give the page a second React DOM. Nothing else
    // refused it: it is not host-owned and its path is not `src/`.
    const violations = clientGraphViolations(
      metafileOf([
        'src/client/index.ts',
        'node_modules/react-dom/client.js',
        'node_modules/scheduler/index.js',
      ]),
    )
    expect(violations.map((entry) => entry.key).sort()).toEqual([
      'node_modules/react-dom/client.js',
      'node_modules/scheduler/index.js',
    ])
    expect(violations.every((entry) => entry.kind === 'unknown-package')).toBe(true)
    expect(violations[0]!.detail).toContain('CLIENT_INLINE_PACKAGES')
  })

  it('rejects an externalized package that got inlined anyway', () => {
    // A bundled copy of a module the loader table already serves splits its
    // identity: the page ends up with two instances and no error.
    const violations = clientGraphViolations(
      metafileOf(['src/client/index.ts', 'node_modules/react/index.js']),
    )
    expect(violations).toHaveLength(1)
    expect(violations[0]).toMatchObject({ kind: 'unknown-package' })
    expect(violations[0]!.detail).toContain('"react"')
  })

  it('rejects an inlined harness package that is neither external nor inline-safe', () => {
    const violations = clientGraphViolations(
      metafileOf([
        'src/client/index.ts',
        'node_modules/@deepseek-ai/dsh-client-store/lib/index.js',
      ]),
    )
    expect(violations).toHaveLength(1)
    expect(violations[0]).toMatchObject({ kind: 'unknown-package' })
    expect(violations[0]!.detail).toContain('"@deepseek-ai/dsh-client-store"')
  })

  it('names the package behind a scoped and a nested dependency path', () => {
    const violations = clientGraphViolations(
      metafileOf([
        'node_modules/@acme/thing/index.js',
        'node_modules/other/node_modules/@acme/thing/index.js',
      ]),
    )
    expect(violations.map((entry) => entry.key).sort()).toEqual([
      'node_modules/@acme/thing/index.js',
      'node_modules/other/node_modules/@acme/thing/index.js',
    ])
    expect(violations.every((entry) => entry.detail.includes('"@acme/thing"'))).toBe(true)
  })

  it('rejects host-local modules even without zod path comments', () => {
    const violations = clientGraphViolations(
      metafileOf(['src/config.ts', 'src/typert.ts', 'src/remote.ts', 'src/service.ts']),
    )
    expect(violations.map((entry) => entry.key).sort()).toEqual([
      'src/config.ts',
      'src/remote.ts',
      'src/service.ts',
      'src/typert.ts',
    ])
    expect(violations.every((entry) => entry.kind === 'host-local')).toBe(true)
  })

  it('keeps skill definitions and the subagent guard outside the browser authority', () => {
    const paths = [
      'src/skills/register.ts',
      'src/skills/definition.ts',
      'src/skills/core.ts',
      'src/subagent-guard.ts',
      'src/fiber-state.ts',
    ]
    const violations = clientGraphViolations(metafileOf(paths))
    expect(violations.map(({ key }) => key).sort()).toEqual(paths.sort())
    expect(violations.every(({ kind }) => kind === 'host-local')).toBe(true)
  })

  it('rejects inlined zod package inputs when not externalized', () => {
    const violations = clientGraphViolations(
      metafileOf(['src/client/index.ts', 'node_modules/zod/v4/classic/external.js']),
    )
    expect(violations).toHaveLength(1)
    expect(violations[0]).toMatchObject({ kind: 'unknown-package' })
    expect(violations[0]!.key).toContain('node_modules/zod')
  })

  it('rejects schemastery package inputs', () => {
    const violations = clientGraphViolations(
      metafileOf(['src/client/index.ts', 'node_modules/@deepseek-ai/schemastery/lib/index.js']),
    )
    expect(violations).toHaveLength(1)
    expect(violations[0]).toMatchObject({ kind: 'host-package' })
    expect(violations[0]!.key).toContain('node_modules/@deepseek-ai/schemastery')
  })

  it('rejects a client graph that value-imports the host manifest', async () => {
    await expect(
      authorityBuild(
        `import { TYPERT_MANIFEST } from '../typert.ts'\nexport default { apply() {}, inject: [], invocations: TYPERT_MANIFEST.invocations }\n`,
      ),
    ).rejects.toThrow(/host-local|client graph/i)
  })

  it('allows the shared wire-schemas module and still rejects other host-local files', () => {
    const violations = clientGraphViolations(metafileOf(['src/wire-schemas.ts', 'src/config.ts']))
    // wire-schemas is on the deliberate allowlist (both codec arms import it);
    // config.ts is host authority and stays refused.
    expect(violations.map((entry) => entry.key)).toEqual(['src/config.ts'])
  })

  it('allows a client graph that value-imports zod through external platform module', async () => {
    const result = await authorityBuild(
      `import { z } from 'zod'\nexport default { apply() {}, inject: [], s: z.object({ a: z.string() }) }\n`,
    )
    const violations = clientGraphViolations(result.metafile.inputs)
    expect(violations).toEqual([])
  })

  it('rejects a client graph that value-imports schemastery directly', async () => {
    await expect(
      authorityBuild(
        `import Schema from '@deepseek-ai/schemastery'\nexport default { apply() {}, inject: [], s: Schema.string() }\n`,
      ),
    ).rejects.toThrow(/host-owned package "@deepseek-ai\/schemastery"|client graph/i)
  })

  it('rejects a client graph that value-imports react-dom, which the shell shares', async () => {
    // The metafile rule, exercised through a real esbuild build: react-dom is
    // a PLATFORM_MODULES member with no other guard, so an accidental value
    // import must fail the build rather than bundle a second React DOM.
    await expect(
      authorityBuild(
        `import { createRoot } from 'react-dom/client'\nexport default { apply() {}, inject: [], root: createRoot }\n`,
      ),
    ).rejects.toThrow(/client graph authority.*react-dom/s)
  })

  it('allows the explicit inline allowlist through a real build', async () => {
    // clsx is deliberately bundled (CLIENT_INLINE_PACKAGES): it carries no
    // shell-shared identity, so one copy inside the artifact is correct.
    const result = await authorityBuild(
      `import clsx from 'clsx'\nexport default { apply() {}, inject: [], clsx }\n`,
    )
    const violations = clientGraphViolations(result.metafile.inputs)
    expect(violations).toEqual([])
  })

  it('allows the real client Remote contribution graph', async () => {
    const result = await authorityBuild(
      `import { ZOTERO_REMOTE } from './remote.ts'\nexport default { apply() {}, inject: [], remote: ZOTERO_REMOTE }\n`,
    )
    const violations = clientGraphViolations(result.metafile.inputs)
    expect(violations).toEqual([])
    const keys = Object.keys(result.metafile.inputs).map((key) => key.replaceAll('\\', '/'))
    expect(keys.some((key) => /src\/client\/remote\.(ts|js)$/.test(key))).toBe(true)
  })

  it('allows an inline-safe harness subpath through a real build', async () => {
    const result = await authorityBuild(
      `import { selectSessionDirectory } from '@deepseek-ai/dsh-api-session-controller/client/directories'\nexport default { apply() {}, inject: [], selectSessionDirectory }\n`,
    )
    const keys = Object.keys(result.metafile.inputs).map((key) => key.replaceAll('\\', '/'))
    expect(keys.some((key) => /dsh-api-session-controller\/.*\/directories\.js$/.test(key))).toBe(
      true,
    )
    expect(
      clientGraphViolations(
        result.metafile.inputs,
        new Set(['@deepseek-ai/dsh-api-session-controller']),
      ),
    ).toEqual([])
  })

  it('classifies harness specifiers by external or inline-safe arms, not by package', () => {
    expect(isAllowedHarnessClientSpecifier('@deepseek-ai/cordis')).toBe(true)
    expect(isAllowedHarnessClientSpecifier('@deepseek-ai/dsh-client-ui-primitives/client')).toBe(
      true,
    )
    expect(
      isAllowedHarnessClientSpecifier('@deepseek-ai/dsh-api-session-controller/client/directories'),
    ).toBe(true)
    expect(isAllowedHarnessClientSpecifier('@deepseek-ai/dsh-api-session-controller/client')).toBe(
      false,
    )
  })

  it('rejects a non-inline-safe harness subpath even beside an allowed subpath of the same package', async () => {
    await expect(
      authorityBuild(
        `import { selectSessionDirectory } from '@deepseek-ai/dsh-api-session-controller/client/directories'\n` +
          `import '@deepseek-ai/dsh-api-session-controller/client'\n` +
          `export default { apply() {}, inject: [], selectSessionDirectory }\n`,
      ),
    ).rejects.toThrow(/client graph.*@deepseek-ai\/dsh-api-session-controller\/client/i)
  })
})

describe('pinned harness inline-safe table', () => {
  it('accepts the pinned package names and rejects the retired agent-presets arm', () => {
    expect(isInlineSafeHarness('@deepseek-ai/dsh-agent-preset-registry/display')).toBe(true)
    expect(isInlineSafeHarness('@deepseek-ai/dsh-agent-presets/display')).toBe(false)
  })

  it('covers the full pinned INLINE_SAFE arms', () => {
    for (const specifier of [
      '@deepseek-ai/dsh-file-reference',
      '@deepseek-ai/dsh-session/client',
      '@deepseek-ai/dsh-llm',
      '@deepseek-ai/dsh-tools/types',
      '@deepseek-ai/dsh-brand',
      '@deepseek-ai/dsh-official-bundles',
      '@deepseek-ai/dsh-deque',
      '@deepseek-ai/dsh-output-retention',
      '@deepseek-ai/dsh-typert-protocol',
      '@deepseek-ai/dsh-util-crypto',
      '@deepseek-ai/dsh-util-time',
      '@deepseek-ai/dsh-util-values',
      '@deepseek-ai/dsh-util-workspace-path',
      '@deepseek-ai/dsh-util-file-drag',
      '@deepseek-ai/dsh-token-meter/client',
      '@deepseek-ai/dsh-commands/builtin',
      '@deepseek-ai/dsh-native-command/types',
      '@deepseek-ai/dsh-host-open-in-app/shared',
      '@deepseek-ai/dsh-plugin-manager/registry',
      '@deepseek-ai/dsh-agent-preset-registry/display',
      '@deepseek-ai/dsh-api-workspace-controller/default-workspace',
      '@deepseek-ai/dsh-spill-policy/notice',
      '@deepseek-ai/dsh-anything/remote',
      '@deepseek-ai/cosmokit',
      '@deepseek-ai/schemastery/utils',
      '@deepseek-ai/cordis-plugin-timer',
    ]) {
      expect(isInlineSafeHarness(specifier), specifier).toBe(true)
    }
  })

  it('rejects platform / host packages that must stay external or host-only', () => {
    for (const specifier of [
      '@deepseek-ai/dsh-client-ui-chat',
      '@deepseek-ai/dsh-client-store',
      '@deepseek-ai/dsh-client-ui-primitives',
      'react',
      'zod',
    ]) {
      expect(isInlineSafeHarness(specifier), specifier).toBe(false)
    }
  })
})

describe('the mirror matches the pin tag snapshot', () => {
  it('carries the exact regex sources extracted from the pinned harness tag', () => {
    // The fixture is extracted from
    // `git show dsh-v<pin>:packages/client/tsdown.client.ts` and committed so
    // the guard runs where no sibling checkout exists (CI). A harness bump
    // re-extracts it alongside the mirror itself; the failure messages name
    // the extraction command.
    const fixture = JSON.parse(
      readFileSync(join(repoRoot, 'tests/fixtures/harness-client-graph-pin.json'), 'utf8'),
    ) as {
      pin: string
      inlineSafe: { source: string; flags: string }
      generatedRemote: { source: string; flags: string }
      vendoredLibrary: { source: string; flags: string }
    }
    const hint = `re-extract with: git -C ../deepseek-harness show ${fixture.pin}:packages/client/tsdown.client.ts`
    expect(
      { source: INLINE_SAFE.source, flags: INLINE_SAFE.flags },
      `INLINE_SAFE vs ${fixture.pin}: ${hint}`,
    ).toEqual(fixture.inlineSafe)
    expect(
      { source: GENERATED_REMOTE.source, flags: GENERATED_REMOTE.flags },
      `GENERATED_REMOTE vs ${fixture.pin}: ${hint}`,
    ).toEqual(fixture.generatedRemote)
    expect(
      { source: VENDORED_LIBRARY.source, flags: VENDORED_LIBRARY.flags },
      `VENDORED_LIBRARY vs ${fixture.pin}: ${hint}`,
    ).toEqual(fixture.vendoredLibrary)
  })

  it('names the pin this repository actually declares', () => {
    // The fixture is the guard in a registry-only checkout. A pin bump that
    // forgets to re-extract it would otherwise compare the mirror against a
    // generation the manifest no longer names, and pass.
    const fixture = JSON.parse(
      readFileSync(join(repoRoot, 'tests/fixtures/harness-client-graph-pin.json'), 'utf8'),
    ) as { pin: string }
    const manifest = JSON.parse(readFileSync(join(repoRoot, 'package.json'), 'utf8'))
    expect(fixture.pin).toBe(`dsh-v${pinnedHarness(manifest)}`)
  })
})

describe('immutable regex semantics', () => {
  const source = (flags = '') => `
    const INLINE_SAFE = /${INLINE_SAFE.source}/${flags}
    const GENERATED_REMOTE = /${GENERATED_REMOTE.source}/${GENERATED_REMOTE.flags}
    const VENDORED_LIBRARY = /${VENDORED_LIBRARY.source}/${VENDORED_LIBRARY.flags}
  `
  it('accepts the exact patterns and flags', () => {
    expect(clientMirrorProblems(source())).toEqual([])
  })
  it('rejects flag-only drift even when the pattern is identical', () => {
    expect(clientMirrorProblems(source('i'))).toEqual([expect.stringContaining('INLINE_SAFE')])
  })
  it('rejects absent or dynamic declarations explicitly', () => {
    expect(clientMirrorProblems('const INLINE_SAFE = new RegExp("dynamic")')).toHaveLength(3)
  })
})
