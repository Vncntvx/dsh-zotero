/** The active model pointer refuses symlinks and non-canonical release paths. */
import { mkdir, realpath, symlink, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { activeModelReleaseOf } from '../../src/enrichment/model-active.ts'
import { withTempDir } from '../helpers/temp-dir.ts'

const RELEASE = `r-${'a'.repeat(32)}`

async function writePointer(physicalDir: string): Promise<void> {
  await writeFile(
    join(physicalDir, 'active.json'),
    JSON.stringify({ version: 1, release: RELEASE }),
  )
}

it('returns the active release when the release directory is canonical', async () => {
  await withTempDir(async (root) => {
    const physical = await realpath(root)
    await mkdir(join(physical, 'releases', RELEASE), { recursive: true })
    await writePointer(physical)
    await expect(activeModelReleaseOf(physical)).resolves.toBe(RELEASE)
  })
})

it('refuses an active release reached through a symlinked releases ancestor', async () => {
  await withTempDir(async (root) => {
    const physical = await realpath(root)
    const outside = join(physical, 'outside')
    await mkdir(join(outside, RELEASE), { recursive: true })
    await symlink(outside, join(physical, 'releases'))
    await writePointer(physical)
    await expect(activeModelReleaseOf(physical)).rejects.toThrow(
      'The active model release path is not canonical.',
    )
  })
})

it('refuses an active release directory that is itself a symlink', async () => {
  await withTempDir(async (root) => {
    const physical = await realpath(root)
    const outside = join(physical, 'outside')
    await mkdir(join(physical, 'releases'), { recursive: true })
    await mkdir(outside, { recursive: true })
    await symlink(outside, join(physical, 'releases', RELEASE))
    await writePointer(physical)
    await expect(activeModelReleaseOf(physical)).rejects.toThrow(
      'The active model release is not a regular directory.',
    )
  })
})
