import { mkdir, realpath, symlink, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import {
  assertCanonicalDirectory,
  isSameCanonicalPath,
  type CanonicalDirectoryRefusal,
} from '../../src/fs-guards.ts'
import { withTempDir } from '../helpers/temp-dir.ts'

const refuse = (reason: CanonicalDirectoryRefusal): never => {
  throw new Error(reason)
}

it('accepts a canonical directory and lets a missing target throw ENOENT', async () => {
  await withTempDir(async (root) => {
    const canonical = await realpath(root)
    const dir = join(canonical, 'dir')
    await mkdir(dir)
    await expect(assertCanonicalDirectory(dir, refuse)).resolves.toBeUndefined()
    await expect(assertCanonicalDirectory(join(canonical, 'missing'), refuse)).rejects.toThrow(
      'ENOENT',
    )
  })
})

it('refuses symlinks and non-directories', async () => {
  await withTempDir(async (root) => {
    const canonical = await realpath(root)
    const real = join(canonical, 'real')
    await mkdir(real)
    const link = join(canonical, 'link')
    await symlink(real, link)
    await expect(assertCanonicalDirectory(link, refuse)).rejects.toThrow('not-directory')
    const file = join(canonical, 'file')
    await writeFile(file, 'x')
    await expect(assertCanonicalDirectory(file, refuse)).rejects.toThrow('not-directory')
  })
})

it('refuses a directory reached through a symlinked ancestor', async () => {
  await withTempDir(async (root) => {
    const canonical = await realpath(root)
    const real = join(canonical, 'real')
    const nested = join(real, 'nested')
    await mkdir(nested, { recursive: true })
    const link = join(canonical, 'link')
    await symlink(real, link)
    await expect(assertCanonicalDirectory(join(link, 'nested'), refuse)).rejects.toThrow(
      'not-canonical',
    )
  })
})

it('compares canonical spellings after resolution', () => {
  expect(isSameCanonicalPath('/a/b', '/a/b/../b')).toBe(true)
  expect(isSameCanonicalPath('/a/b', '/a/c')).toBe(false)
})
