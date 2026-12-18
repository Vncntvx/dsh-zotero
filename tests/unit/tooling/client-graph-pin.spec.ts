/**
 * Pinned client-graph mirror: the INLINE_SAFE/GENERATED_REMOTE/VENDORED_LIBRARY
 * regexes copied from `packages/client/tsdown.client.ts` at the harness pin,
 * compared against the committed snapshot fixture and immutable semantics.
 */

import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import {
  clientMirrorProblems,
  GENERATED_REMOTE,
  INLINE_SAFE,
  VENDORED_LIBRARY,
} from '../../../scripts/client-graph-authority.mjs'
import { pinnedHarness } from '../../../scripts/style-tokens.mjs'

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), '../../..')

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
