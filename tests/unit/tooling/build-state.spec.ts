/** A file existing is not evidence that it was built from current inputs. */
import { execFileSync } from 'node:child_process'
import { mkdir, writeFile, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  assertBuildFresh,
  buildFreshness,
  fullBuildSatisfied,
  writeBuildState,
} from '../../../scripts/build-state.mjs'
import { withTempDir } from '../../helpers/temp-dir.js'

async function built(root: string): Promise<void> {
  await mkdir(join(root, 'src'))
  await mkdir(join(root, 'lib'))
  await writeFile(join(root, 'package.json'), '{"name":"build-fixture"}')
  await writeFile(join(root, 'src/index.ts'), 'export const answer = 42')
  await writeFile(join(root, 'lib/index.js'), 'export const answer = 42')
  await writeFile(join(root, 'lib/index.d.ts'), 'export declare const answer: 42')
  await writeBuildState(root)
}

describe('build provenance', () => {
  it('accepts only the stamped source and complete emitted bytes', async () => {
    await withTempDir(async (root) => {
      await built(root)
      expect(assertBuildFresh(root).commit).toBe('no-vcs')
      expect(assertBuildFresh(root).outputs.files['lib/index.d.ts']).toMatch(/^[a-f0-9]{64}$/)
      await writeFile(join(root, 'src/index.ts'), 'export const answer = 43')
      expect(() => assertBuildFresh(root)).toThrow('stale or modified')
    })
  })
  it.each(['lib/index.js', 'lib/index.d.ts'])(
    'rejects a missing emitted artifact: %s',
    async (file) => {
      await withTempDir(async (root) => {
        await built(root)
        await rm(join(root, file))
        expect(() => assertBuildFresh(root)).toThrow('stale or modified')
      })
    },
  )
  it('records HEAD for a package that is its own Git worktree', async () => {
    await withTempDir(async (root) => {
      execFileSync('git', ['init', '--quiet', root])
      execFileSync('git', [
        '-C',
        root,
        '-c',
        'user.name=fixture',
        '-c',
        'user.email=fixture@example.invalid',
        'commit',
        '--quiet',
        '--allow-empty',
        '-m',
        'fixture',
      ])
      await built(root)
      expect(assertBuildFresh(root).commit).toMatch(/^[0-9a-f]{40,64}$/)
    })
  })
  it('branches on missing and stale provenance but refuses a corrupt marker', async () => {
    await withTempDir(async (root) => {
      expect(buildFreshness(root)).toEqual({ kind: 'missing' })
      await built(root)
      expect(buildFreshness(root)).toEqual({ kind: 'fresh' })
      await writeFile(join(root, 'src/index.ts'), 'export const answer = 43')
      expect(buildFreshness(root)).toEqual({ kind: 'stale' })
      await writeFile(join(root, 'lib/.build-state.json'), '{')
      expect(() => buildFreshness(root)).toThrow('corrupt')
    })
  })
  it('rejects an artifact modified after the build', async () => {
    await withTempDir(async (root) => {
      await built(root)
      await writeFile(join(root, 'lib/index.js'), 'modified')
      expect(() => assertBuildFresh(root)).toThrow('stale or modified')
    })
  })
  it('lets --force recover a corrupt marker that blocks an ordinary build', async () => {
    await withTempDir(async (root) => {
      await built(root)
      await writeFile(join(root, 'lib/.build-state.json'), '{')
      // An ordinary build refuses a corrupt marker rather than passing it for
      // stale, and names the recovery entry.
      expect(() => buildFreshness(root)).toThrow(/corrupt.*--force/)
      expect(() => fullBuildSatisfied(false, ['lib/index.js'], root)).toThrow(/corrupt/)
      // `--force` skips the freshness check entirely, so the damaged marker
      // cannot block the rebuild that would replace it.
      expect(fullBuildSatisfied(true, ['lib/index.js'], root)).toBe(false)
    })
  })
  it('keeps a current build only when the marker is fresh and every output exists', async () => {
    await withTempDir(async (root) => {
      expect(fullBuildSatisfied(false, ['lib/index.js'], root)).toBe(false)
      await built(root)
      expect(fullBuildSatisfied(false, ['lib/index.js'], root)).toBe(true)
      expect(fullBuildSatisfied(false, ['lib/missing.js'], root)).toBe(false)
      expect(fullBuildSatisfied(true, ['lib/index.js'], root)).toBe(false)
    })
  })
})
