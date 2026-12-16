/**
 * The parsed index directory contract.
 *
 * A `ParsedArtifactStore` names one canonical output directory
 * (`docs/architecture.en.md`), and the index opens its database only under the
 * directory the production resolver returns for that root. A root that names
 * another directory — a symlink, or any other spelling the resolver rewrites —
 * is refused instead of being silently redirected, so the index never lives
 * somewhere the caller did not name.
 */
import { mkdir, symlink } from 'node:fs/promises'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { ParsedArtifactStore } from '../../src/enrichment/artifact-store.ts'
import { ParsedIndex } from '../../src/enrichment/parsed-index.ts'
import { ZOTERO_FILE_UNREADABLE } from '../../src/errors.ts'
import { withTempDir } from '../helpers/temp-dir.ts'

it('resolves the index under the canonical store root', async () => {
  await withTempDir(async (root) => {
    const store = new ParsedArtifactStore(join(root, 'artifacts'))
    const index = new ParsedIndex()
    try {
      await expect(index.status(store, new AbortController().signal)).resolves.toMatchObject({
        indexed: 0,
        total: 0,
      })
    } finally {
      await index.close()
    }
  })
})

it('refuses a store root that is not the canonical output directory', async () => {
  await withTempDir(async (root) => {
    const canonical = join(root, 'artifacts')
    await mkdir(canonical, { recursive: true })
    const alias = join(root, 'alias')
    await symlink(canonical, alias)
    const store = new ParsedArtifactStore(alias)
    const index = new ParsedIndex()
    try {
      await expect(index.status(store, new AbortController().signal)).rejects.toMatchObject({
        code: ZOTERO_FILE_UNREADABLE,
        message: 'The parsed output directory changed.',
      })
    } finally {
      await index.close()
    }
  })
})
