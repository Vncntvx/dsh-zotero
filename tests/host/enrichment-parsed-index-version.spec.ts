/** A retired index schema fails loudly and an explicit rebuild replaces it. */
import { readdir } from 'node:fs/promises'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { expect, it, vi } from 'vitest'
import { ParsedArtifactStore } from '../../src/enrichment/artifact-store.ts'
import { ARTIFACT, CACHE_KEY, parsedIndexOf as indexOf } from './support/enrichment-artifacts.ts'
import { withTempDir } from '../helpers/temp-dir.ts'

it('replaces an index at a retired schema version and preserves its bytes', async () => {
  await withTempDir(async (root) => {
    const store = new ParsedArtifactStore(join(root, 'artifacts'))
    await store.put(CACHE_KEY, ARTIFACT)
    const first = indexOf()
    try {
      await first.publish(store, CACHE_KEY)
    } finally {
      await first.close()
    }
    {
      using db = new DatabaseSync(join(store.root, 'index.db'))
      db.exec('DROP TABLE parsed_scopes; PRAGMA user_version=1')
    }
    const index = indexOf()
    const signal = new AbortController().signal
    try {
      await index.rebuild(store, signal, vi.fn())
      expect(await index.status(store, signal)).toMatchObject({ indexed: 1, total: 1 })
    } finally {
      await index.close()
    }
    const quarantined = (await readdir(store.root)).filter((name) =>
      name.startsWith('index-invalid-'),
    )
    expect(quarantined).toHaveLength(1)
    using old = new DatabaseSync(join(store.root, quarantined[0]!, 'index.db'), { readOnly: true })
    expect(old.prepare('PRAGMA user_version').get()?.user_version).toBe(1)
  })
})
