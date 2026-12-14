/** The worker's SQLite operations against real files, including rejected state transitions. */
import { chmod, readFile, symlink, writeFile } from 'node:fs/promises'
import { DatabaseSync } from 'node:sqlite'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { openParsedIndex, type IndexOperation } from '../../src/enrichment/parsed-index-worker.ts'
import { withTempDir } from '../helpers/temp-dir.ts'

const partition = 'a'.repeat(128)
const document = { artifactId: 'artifact', sourceId: 'source', generation: '1', digest: 'first' }
const replacement = { ...document, generation: '2', digest: 'second' }
const lookup = { kind: 'known', partition } as const
const match = {
  kind: 'match',
  partition,
  allowed: [document],
  variants: [['o’clock'], ['洪峰']],
  limit: 3,
  isolate: false,
} satisfies IndexOperation

it('reuses a restricted materialization across reopen and drops it with its artifact', async () => {
  await withTempDir(async (root) => {
    const path = join(root, 'index.db')
    const scope = { ...match, scopeKey: 'b'.repeat(128), isolate: true }
    const markdown = '洪峰 at o’clock'
    {
      using db = openParsedIndex(path)
      db.execute({ kind: 'put', partition, document, markdown })
      expect(db.execute(scope)).toMatchObject([{ artifactId: document.artifactId }])
    }
    using db = openParsedIndex(path)
    expect(db.execute(scope)).toMatchObject([{ artifactId: document.artifactId }])
    using inspect = new DatabaseSync(path)
    expect(inspect.prepare('SELECT rowCount FROM parsed_scopes').all()).toEqual([{ rowCount: 1 }])
    db.execute({ kind: 'discard', root: partition.slice(0, 64), artifactId: document.artifactId })
    expect(inspect.prepare('SELECT rowCount FROM parsed_scopes').all()).toEqual([])
  })
})

it('evicts the least recently used materialization and rolls back a failed match', async () => {
  await withTempDir(async (root) => {
    const path = join(root, 'index.db')
    using db = openParsedIndex(path)
    using inspect = new DatabaseSync(path)
    db.execute({ kind: 'put', partition, document, markdown: '洪峰 at o’clock' })
    const search = (scope: number, limit = 1) =>
      db.execute({
        ...match,
        scopeKey: scope.toString(16).padStart(128, '0'),
        isolate: true,
        limit,
      })
    const scopes = () => inspect.prepare('SELECT name FROM parsed_scopes ORDER BY lastUsed').all()
    for (let scope = 0; scope < 8; scope++) search(scope)
    const original = scopes()
    expect(original).toHaveLength(8)
    expect(() => search(8, 1.5)).toThrow('datatype mismatch')
    expect(scopes()).toEqual(original)
    search(0)
    expect(search(8)).toMatchObject([{ artifactId: document.artifactId }])
    expect(scopes().slice(0, 7)).toEqual([...original.slice(2), original[0]])
    expect(scopes()).toHaveLength(8)
    expect(
      inspect.prepare('SELECT 1 FROM sqlite_schema WHERE name = ?').get(`${original[1]?.name}_fts`),
    ).toBeUndefined()
  })
})

it('rolls back every write in a failed reconciliation batch', async () => {
  await withTempDir(async (root) => {
    using db = openParsedIndex(join(root, 'index.db'))
    db.execute({ kind: 'put', partition, document, markdown: 'Original' })
    const invalid = { ...replacement, artifactId: null as unknown as string }
    expect(() =>
      db.execute({
        kind: 'putMany',
        partition,
        documents: [
          { document: replacement, markdown: 'Replacement' },
          { document: invalid, markdown: 'Invalid' },
        ],
      }),
    ).toThrow('NOT NULL')
    expect(db.execute(lookup)).toEqual([document])
  })
})

it('publishes staged additions and pruning together, or leaves the old generation on cancellation', async () => {
  await withTempDir(async (root) => {
    const staging = join(root, 'incoming.db')
    await writeFile(staging, '', { mode: 0o600 })
    using db = openParsedIndex(join(root, 'index.db'))
    const deleted = { ...document, artifactId: 'deleted', sourceId: 'deleted' }
    db.execute({ kind: 'put', partition, document, markdown: 'Original reservoir' })
    db.execute({ kind: 'put', partition, document: deleted, markdown: 'Deleted reservoir' })
    db.execute({ kind: 'reconcile-start', path: staging })
    db.execute({
      kind: 'reconcile-stage',
      documents: [{ document: replacement, markdown: 'Updated reservoir' }],
    })
    const cancelled = new Int32Array(new SharedArrayBuffer(4))
    const commit = { kind: 'reconcile-commit', partition, stale: [deleted], cancelled } as const
    Atomics.store(cancelled, 0, 1)
    expect(() => db.execute(commit)).toThrow('reconciliation cancelled')
    expect(db.execute(lookup)).toEqual([document, deleted])
    Atomics.store(cancelled, 0, 0)
    db.execute(commit)
    db.execute({ kind: 'reconcile-drop' })
    expect(db.execute(lookup)).toEqual([replacement])
    expect(
      db.execute({
        ...match,
        allowed: [document, deleted, replacement],
        variants: [['reservoir']],
      }),
    ).toMatchObject([{ artifactId: replacement.artifactId, generation: replacement.generation }])
  })
})

it('isolates full-scope ranking when the index contains an unauthorized generation', async () => {
  await withTempDir(async (root) => {
    using db = openParsedIndex(join(root, 'index.db'))
    const second = { ...document, artifactId: 'second', sourceId: 'second' }
    const foreign = { ...document, artifactId: 'foreign', sourceId: 'foreign' }
    const search = { ...match, allowed: [document, second], variants: [['flood', 'aquifer']] }
    db.execute({ kind: 'put', partition, document, markdown: 'Flood flood' })
    db.execute({ kind: 'put', partition, document: second, markdown: 'Aquifer aquifer' })
    const isolated = db.execute(search)
    db.execute({ kind: 'put', partition, document: foreign, markdown: 'Flood flood flood' })
    expect(
      db.execute({ ...search, allowed: [document, second, { ...foreign, generation: 'stale' }] }),
    ).toEqual(isolated)
  })
})

it('replaces a complete generation and fences stale pruning and matching', async () => {
  await withTempDir(async (root) => {
    const path = join(root, 'index.db')
    {
      using db = openParsedIndex(path)
      expect(db.execute(lookup)).toEqual([])
      const markdown = '# Model\n\n## Calibration\n\n洪峰 at o’clock.'
      db.execute({ kind: 'put', partition, document, markdown })
      db.execute({ kind: 'put', partition, document, markdown: 'ignored' })
      expect(db.execute(match)).toEqual([
        {
          artifactId: 'artifact',
          generation: '1',
          start: markdown.indexOf('Calibration'),
          end: markdown.lastIndexOf('.'),
          heading: 'Model / Calibration',
        },
      ])
      db.execute({ kind: 'put', partition, document: replacement, markdown: '# Seismic' })
      db.execute({ kind: 'prune', partition, stale: [document] })
      expect(db.execute(lookup)).toEqual([replacement])
      expect(db.execute(match)).toEqual([])
    }
    using reopened = openParsedIndex(path)
    expect(
      reopened.execute({ ...match, allowed: [replacement], variants: [['seismic']] }),
    ).toMatchObject([{ generation: '2', heading: 'Seismic' }])
    expect(reopened.execute({ ...match, allowed: [] })).toEqual([])
    expect(reopened.execute({ ...match, variants: [] })).toEqual([])
    expect(reopened.execute({ ...match, variants: [[]] })).toEqual([])
    reopened.execute({ kind: 'prune', partition, stale: [replacement] })
    expect(reopened.execute(lookup)).toEqual([])
  })
})

it('discards every indexed copy in the same root and preserves other roots', async () => {
  await withTempDir(async (root) => {
    using db = openParsedIndex(join(root, 'index.db'))
    const partitions = [partition, partition.slice(0, 64) + 'b'.repeat(64), 'b'.repeat(128)]
    for (const partition of partitions)
      db.execute({ kind: 'put', partition, document, markdown: 'Flood' })
    db.execute({ kind: 'discard', root: partition.slice(0, 64), artifactId: document.artifactId })
    expect(partitions.map((partition) => db.execute({ kind: 'known', partition }))).toEqual([
      [],
      [],
      [document],
    ])
    expect(() => db.execute({ ...lookup, partition: 'invalid' })).toThrow('Invalid parsed index')
    expect(() =>
      db.execute({ kind: 'discard', root: 'invalid', artifactId: document.artifactId }),
    ).toThrow('Invalid parsed artifact root')
  })
})

it('rejects foreign sqlite objects and leaves their data intact', async () => {
  await withTempDir(async (root) => {
    const path = join(root, 'index.db')
    {
      using db = openParsedIndex(path)
      db.execute(lookup)
    }
    {
      using db = new DatabaseSync(path)
      db.exec("CREATE TABLE original (value TEXT); INSERT INTO original VALUES ('keep')")
    }
    expect(() => openParsedIndex(path)).toThrow('foreign SQL objects')
    using db = new DatabaseSync(path, { readOnly: true })
    expect(db.prepare('SELECT value FROM original').get()?.value).toBe('keep')
  })
})

it.runIf(process.platform !== 'win32')(
  'rejects public databases and linked side files',
  async () => {
    await withTempDir(async (root) => {
      const path = join(root, 'index.db')
      openParsedIndex(path)[Symbol.dispose]()
      await chmod(path, 0o644)
      expect(() => openParsedIndex(path)).toThrow('private regular file')
      await chmod(path, 0o600)
      await symlink(join(root, 'elsewhere'), path + '-shm')
      expect(() => openParsedIndex(path)).toThrow('private regular file')
    })
  },
)

it.each([
  ['PRAGMA user_version=4', 'unsupported schema version'],
  ['PRAGMA user_version=2', 'unsupported schema version'],
  ["INSERT INTO parsed_partitions VALUES ('bad')", 'invalid partition'],
  [`DROP INDEX parsed_${partition}_artifact`, 'unexpected partition schema'],
])('rejects mismatched persisted catalog state: %s', async (mutation, message) => {
  await withTempDir(async (root) => {
    const path = join(root, 'index.db')
    {
      using db = openParsedIndex(path)
      db.execute(lookup)
    }
    {
      using sqlite = new DatabaseSync(path)
      sqlite.exec(mutation)
    }
    expect(() => openParsedIndex(path)).toThrow(message)
  })
})

it('rejects a retired v1 index without migrating or writing to the file', async () => {
  await withTempDir(async (root) => {
    const path = join(root, 'index.db')
    {
      using db = openParsedIndex(path)
      db.execute(lookup)
    }
    {
      using sqlite = new DatabaseSync(path)
      sqlite.exec('DROP TABLE parsed_scopes; PRAGMA user_version=1')
    }
    const before = await readFile(path)
    expect(() => openParsedIndex(path)).toThrow('rebuild the parsed index to replace it')
    expect(await readFile(path)).toEqual(before)
    using sqlite = new DatabaseSync(path, { readOnly: true })
    expect(sqlite.prepare('PRAGMA user_version').get()?.user_version).toBe(1)
    expect(
      sqlite.prepare("SELECT name FROM sqlite_schema WHERE name = 'parsed_scopes'").get(),
    ).toBeUndefined()
  })
})

it('indexes evidence beyond a window boundary and preserves UTF-16 offsets', async () => {
  await withTempDir(async (root) => {
    using db = openParsedIndex(join(root, 'index.db'))
    const markdown =
      'x'.repeat(8191) +
      '😀 calibration\n\n' +
      'periodic flow\n'.repeat(1100) +
      '## Last section\n\nFinal aquifer measurement.'
    db.execute({ kind: 'put', partition, document, markdown })
    const hits = db.execute({
      ...match,
      variants: [['calibration'], ['aquifer']],
    }) as readonly { start: number; end: number }[]
    const texts = hits.map(({ start, end }) => markdown.slice(start, end))
    expect(texts.some((text) => text.includes('calibration'))).toBe(true)
    expect(texts.some((text) => text.includes('Final aquifer measurement'))).toBe(true)
    expect(texts.every((text) => !/\p{Surrogate}/u.test(text))).toBe(true)
  })
})

it('records a committed document with no indexable terms without fabricating a hit', async () => {
  await withTempDir(async (root) => {
    using db = openParsedIndex(join(root, 'index.db'))
    db.execute({ kind: 'put', partition, document, markdown: '… … — — 🟦' })
    expect(db.execute(lookup)).toEqual([document])
    expect(db.execute(match)).toEqual([])
  })
})
