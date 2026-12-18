/** Enrichment-owned SQLite worker. Every write transaction publishes a complete generation. */
import { createHash } from 'node:crypto'
import { closeSync, lstatSync, openSync } from 'node:fs'
import { DatabaseSync } from 'node:sqlite'
import { parentPort, workerData } from 'node:worker_threads'
import { chunkText, tokenize } from '../evidence.js'
import { markdownHeadingsOf } from '../parsed-title.js'

export interface IndexedDocument {
  readonly artifactId: string
  readonly sourceId: string
  readonly generation: string
  readonly digest: string
}

export interface IndexedPassage {
  readonly artifactId: string
  readonly generation: string
  readonly start: number
  readonly end: number
  readonly heading: string
}

export type IndexOperation =
  | { kind: 'known'; partition: string }
  | { kind: 'inspect'; partition: string }
  | { kind: 'rebuild-start'; path: string }
  | { kind: 'rebuild-drop' }
  | { kind: 'rebuild-stage'; document: IndexedDocument; markdown: string }
  | { kind: 'rebuild-commit'; partition: string; cancelled: Int32Array }
  | { kind: 'put'; partition: string; document: IndexedDocument; markdown: string }
  | {
      kind: 'putMany'
      partition: string
      documents: readonly { document: IndexedDocument; markdown: string }[]
      stale?: readonly IndexedDocument[]
    }
  | { kind: 'prune'; partition: string; stale: readonly IndexedDocument[]; cancelled?: Int32Array }
  | { kind: 'reconcile-start'; path: string }
  | { kind: 'reconcile-drop' }
  | {
      kind: 'reconcile-stage'
      documents: readonly { document: IndexedDocument; markdown: string }[]
    }
  | {
      kind: 'reconcile-commit'
      partition: string
      stale: readonly IndexedDocument[]
      cancelled: Int32Array
    }
  | {
      kind: 'discard'
      root: string
      artifactId: string
      expected?: { generation: string; digest: string }
    }
  | {
      kind: 'match'
      partition: string
      allowed: readonly IndexedDocument[]
      variants: readonly (readonly string[])[]
      limit: number
      isolate: boolean
      scopeKey?: string
      cancelled?: Int32Array
    }

type WithoutCancellation<T> = T extends unknown ? Omit<T, 'cancelled'> : never
export type IndexRequest = WithoutCancellation<IndexOperation>
export type IndexWorkerReply = { id: number } & (
  { ok: true; value: unknown } | { ok: false; message: string }
)

const APP_ID = 0x44535a50
const SCHEMA_VERSION = 3
/**
 * Exact token carried across the worker boundary for a retired or foreign
 * index schema; callers compare it for equality.
 */
export const PARSED_INDEX_SCHEMA_ERROR = 'PARSED_INDEX_SCHEMA_UNSUPPORTED'
/** Human-facing catalog/diagnostic wording for the schema token. */
export const PARSED_INDEX_SCHEMA_ERROR_DETAIL =
  'The parsed index has an unsupported schema version; rebuild the parsed index to replace it.'
const PARTITION_CATALOG = 'CREATE TABLE parsed_partitions (name TEXT PRIMARY KEY) STRICT'
const SCOPE_CATALOG =
  'CREATE TABLE parsed_scopes (name TEXT PRIMARY KEY, scopeKey TEXT UNIQUE NOT NULL, rowCount INTEGER NOT NULL, lastUsed INTEGER NOT NULL) STRICT'
const CATALOG = `${PARTITION_CATALOG}; ${SCOPE_CATALOG}`
const TABLE_PREFIX = 'parsed_'
const TOKEN_SETTINGS = "tokenize='unicode61 remove_diacritics 0'"
const schemaOf = (name: string) => ({
  documents: `CREATE TABLE ${name}_doc (artifactId TEXT PRIMARY KEY, sourceId TEXT NOT NULL, generation TEXT NOT NULL, digest TEXT NOT NULL) STRICT`,
  passages: `CREATE TABLE ${name}_passage (id INTEGER PRIMARY KEY, artifactId TEXT NOT NULL, sourceId TEXT NOT NULL, start INTEGER NOT NULL, end INTEGER NOT NULL, heading TEXT NOT NULL, terms TEXT NOT NULL, FOREIGN KEY (artifactId) REFERENCES ${name}_doc(artifactId) ON DELETE CASCADE) STRICT`,
  byArtifact: `CREATE INDEX ${name}_artifact ON ${name}_passage (artifactId)`,
  fts: `CREATE VIRTUAL TABLE ${name}_fts USING fts5(terms, ${TOKEN_SETTINGS}, content='', contentless_delete=1)`,
})

function ensureRegularFile(path: string): boolean {
  try {
    const stat = lstatSync(path)
    if (
      !stat.isFile() ||
      stat.nlink !== 1 ||
      (process.getuid !== undefined && (stat.uid !== process.getuid() || (stat.mode & 0o077) !== 0))
    )
      throw new Error('The parsed index path is not a private regular file.')
    return true
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return false
    throw error
  }
}

function transaction<T>(db: DatabaseSync, write: () => T): T {
  db.exec('BEGIN IMMEDIATE')
  try {
    const value = write()
    db.exec('COMMIT')
    return value
  } catch (error) {
    db.exec('ROLLBACK')
    throw error
  }
}

function openIndex(path: string): DatabaseSync {
  const exists = ensureRegularFile(path)
  for (const suffix of ['-wal', '-shm', '-journal']) ensureRegularFile(path + suffix)
  if (!exists) {
    try {
      closeSync(openSync(path, 'wx', 0o600))
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error
    }
    if (!ensureRegularFile(path)) throw new Error('The parsed index disappeared during opening.')
  }
  const db = new DatabaseSync(path, { enableForeignKeyConstraints: true, timeout: 5000 })
  try {
    db.exec('PRAGMA trusted_schema=OFF; PRAGMA temp_store=MEMORY')
    transaction(db, () => {
      const id = db.prepare('PRAGMA application_id').get()?.application_id
      const version = db.prepare('PRAGMA user_version').get()?.user_version
      const objects = db.prepare('SELECT name, sql FROM sqlite_schema WHERE sql IS NOT NULL').all()
      if (id === 0 && version === 0 && objects.length === 0) {
        db.exec(
          `${CATALOG}; PRAGMA application_id=${APP_ID}; PRAGMA user_version=${SCHEMA_VERSION}`,
        )
        return
      }
      const definitions = new Map(objects.map(({ name, sql }) => [name, sql]))
      // Foreign and retired-schema indexes require an explicit rebuild.
      if (id !== APP_ID || version !== SCHEMA_VERSION) throw new Error(PARSED_INDEX_SCHEMA_ERROR)
      if (definitions.get('parsed_partitions') !== PARTITION_CATALOG)
        throw new Error('The parsed index has an unexpected partition catalog.')
      definitions.delete('parsed_partitions')
      if (definitions.get('parsed_scopes') !== SCOPE_CATALOG)
        throw new Error('The parsed index has an unexpected scope catalog.')
      definitions.delete('parsed_scopes')
      for (const { name } of db
        .prepare(
          'SELECT name FROM parsed_partitions WHERE name NOT IN (SELECT name FROM parsed_scopes)',
        )
        .all()) {
        if (typeof name !== 'string' || !/^parsed_[a-f0-9]{128}$/.test(name))
          throw new Error('The parsed index has an invalid partition.')
        const schema = schemaOf(name)
        for (const [key, suffix] of [
          ['documents', '_doc'],
          ['passages', '_passage'],
          ['byArtifact', '_artifact'],
          ['fts', '_fts'],
        ] as const) {
          if (definitions.get(name + suffix) !== schema[key])
            throw new Error('The parsed index has an unexpected partition schema.')
          definitions.delete(name + suffix)
        }
        for (const suffix of ['_data', '_idx', '_docsize', '_config'])
          definitions.delete(name + '_fts' + suffix)
      }
      for (const { name } of db.prepare('SELECT name FROM parsed_scopes').all()) {
        if (typeof name !== 'string' || !/^parsed_[a-f0-9]{128}$/.test(name))
          throw new Error('The parsed index has an invalid scope materialization.')
        const schema = schemaOf(name)
        for (const [key, suffix] of [
          ['documents', '_doc'],
          ['passages', '_passage'],
          ['byArtifact', '_artifact'],
          ['fts', '_fts'],
        ] as const) {
          if (definitions.get(name + suffix) !== schema[key])
            throw new Error('The parsed index has an unexpected scope schema.')
          definitions.delete(name + suffix)
        }
        for (const suffix of ['_data', '_idx', '_docsize', '_config'])
          definitions.delete(name + '_fts' + suffix)
      }
      if (definitions.size !== 0) throw new Error('The parsed index contains foreign SQL objects.')
    })
    db.exec('PRAGMA journal_mode=WAL; PRAGMA synchronous=NORMAL')
    return db
  } catch (error) {
    db.close()
    throw error
  }
}

function ensurePartition(db: DatabaseSync, partition: string): string {
  if (!/^[a-f0-9]{128}$/.test(partition)) throw new Error('Invalid parsed index partition.')
  const name = TABLE_PREFIX + partition
  if (db.prepare('SELECT 1 FROM parsed_partitions WHERE name = ?').get(name)) return name
  transaction(db, () => {
    if (db.prepare('SELECT 1 FROM parsed_partitions WHERE name = ?').get(name)) return
    db.exec(Object.values(schemaOf(name)).join(';'))
    db.prepare('INSERT INTO parsed_partitions VALUES (?)').run(name)
  })
  return name
}

// Encode each ICU token as one FTS token, even when it contains an apostrophe;
// match queries encode identically.
const encoded = (term: string) => 'x' + Buffer.from(term).toString('hex')

function* markdownWindows(markdown: string, start: number, end: number) {
  while (start < end) {
    let stop = Math.min(start + 8192, end)
    if (stop < end) {
      const lastBreak = markdown.lastIndexOf('\n', stop - 1)
      if (lastBreak - start >= 4096) stop = lastBreak + 1
      else if (/[\uD800-\uDBFF]/u.test(markdown[stop - 1]!)) stop--
    }
    yield { start, text: markdown.slice(start, stop) }
    start = stop
  }
}

function insertDocument(
  db: DatabaseSync,
  name: string,
  document: IndexedDocument,
  markdown: string,
  staged = false,
) {
  const headings = markdownHeadingsOf(markdown)
  const sections = [{ start: 0, title: '', level: 0 }, ...headings]
  db.prepare(`INSERT INTO ${name}_doc VALUES (?,?,?,?)`).run(
    document.artifactId,
    document.sourceId,
    document.generation,
    document.digest,
  )
  const passage = db.prepare(`INSERT INTO ${name}_passage
      (artifactId,sourceId,start,end,heading,terms) VALUES (?,?,?,?,?,?)`)
  const index = staged
    ? undefined
    : db.prepare(`INSERT INTO ${name}_fts (rowid,terms) VALUES (?,?)`)
  const path: { readonly title: string; readonly level: number }[] = []
  for (let i = 0; i < sections.length; i++) {
    const section = sections[i]!
    while (path.length > 0 && path.at(-1)!.level >= section.level) path.pop()
    if (section.title !== '') path.push(section)
    const heading = path
      .map(({ title }) => title)
      .join(' / ')
      .slice(0, 1024)
    const end = sections[i + 1]?.start ?? markdown.length
    for (const window of markdownWindows(markdown, section.start, end)) {
      for (const chunk of chunkText(window.text, 180, 1800)) {
        const terms = tokenize(chunk.text).map(encoded).join(' ')
        if (terms === '') continue
        const row = passage.run(
          document.artifactId,
          document.sourceId,
          window.start + chunk.start!,
          window.start + chunk.end!,
          heading,
          terms,
        )
        index?.run(row.lastInsertRowid, terms)
      }
    }
  }
}

function discard(
  db: DatabaseSync,
  name: string,
  artifactId: string,
  expected?: { generation: string; digest: string },
) {
  if (expected !== undefined) {
    const current = db
      .prepare(`SELECT generation,digest FROM ${name}_doc WHERE artifactId=?`)
      .get(artifactId) as { generation: string; digest: string } | undefined
    if (current?.generation !== expected.generation || current.digest !== expected.digest) return
  }
  db.prepare(
    `DELETE FROM ${name}_fts WHERE rowid IN (
    SELECT id FROM ${name}_passage WHERE artifactId = ?
  )`,
  ).run(artifactId)
  db.prepare(`DELETE FROM ${name}_doc WHERE artifactId=?`).run(artifactId)
}

function putDocument(
  db: DatabaseSync,
  name: string,
  document: IndexedDocument,
  markdown: string,
): void {
  const present = db
    .prepare(`SELECT generation,digest FROM ${name}_doc WHERE artifactId=?`)
    .get(document.artifactId)
  if (present?.generation === document.generation && present.digest === document.digest) return
  if (present !== undefined) dropScopesFor(db, document.artifactId)
  discard(db, name, document.artifactId)
  insertDocument(db, name, document, markdown)
}

function match(
  db: DatabaseSync,
  name: string,
  operation: Extract<IndexOperation, { kind: 'match' }>,
) {
  if (operation.allowed.length === 0 || operation.variants.length === 0) return []
  const variants = operation.variants.filter((terms) => terms.length > 0)
  if (variants.length === 0) return []
  const check = () => {
    if (operation.cancelled !== undefined && Atomics.load(operation.cancelled, 0) !== 0)
      throw new Error('Parsed search cancelled.')
  }
  check()
  const query = (corpus: string) => {
    const fts = corpus + '_fts'
    const args = variants.map((terms) => terms.map(encoded).join(' OR '))
    const hits = variants.map(
      () => `SELECT rowid AS id,
      1.0/(60 + ROW_NUMBER() OVER (ORDER BY rank,rowid)) AS vote
      FROM ${fts} WHERE ${fts} MATCH ?`,
    )
    const result = db
      .prepare(
        `WITH votes AS (${hits.join(' UNION ALL ')}),
      scores AS (SELECT id,SUM(vote) AS score FROM votes GROUP BY id),
      ordered AS (
        SELECT p.artifactId,d.generation,p.start,p.end,p.heading,p.id,s.score,
          ROW_NUMBER() OVER (PARTITION BY p.sourceId ORDER BY s.score DESC,p.id) AS passageRank
        FROM scores s JOIN ${corpus}_passage p ON p.id=s.id
        JOIN ${corpus}_doc d ON d.artifactId=p.artifactId
      )
      SELECT artifactId,generation,start,end,heading FROM ordered WHERE passageRank<=3
      ORDER BY score DESC,id LIMIT ?`,
      )
      .all(...args, operation.limit)
    check()
    return result
  }
  if (
    operation.isolate !== (operation.scopeKey !== undefined) ||
    (operation.scopeKey !== undefined && !/^[a-f0-9]{128}$/.test(operation.scopeKey))
  )
    throw new Error('Invalid parsed search scope.')
  return transaction(db, () => {
    const published = db.prepare(`SELECT artifactId,generation,digest FROM ${name}_doc`).all()
    const authorized = new Map(operation.allowed.map((document) => [document.artifactId, document]))
    const allowed = published.flatMap(({ artifactId, generation, digest }) => {
      const document = authorized.get(String(artifactId))
      return document?.generation === generation && document?.digest === digest ? [document!] : []
    })
    check()
    if (allowed.length === 0) return []
    if (!operation.isolate && allowed.length === published.length) return query(name)
    // FTS5 ranks with corpus-wide statistics, so restricted queries read a
    // materialized table holding only the allowed generations.
    const fingerprint = createHash('sha512')
      .update(JSON.stringify([name, operation.scopeKey, allowed]))
      .digest('hex')
    return query(ensureScope(db, name, fingerprint, allowed, check))
  })
}

function ensureScope(
  db: DatabaseSync,
  partitionName: string,
  scopeKey: string,
  allowed: readonly IndexedDocument[],
  check: () => void,
): string {
  const name = TABLE_PREFIX + scopeKey
  const lastUsed = db.prepare('SELECT MAX(lastUsed) AS time FROM parsed_scopes').get()?.time
  const touched = Math.max(Date.now(), (typeof lastUsed === 'number' ? lastUsed : 0) + 1)
  if (
    db
      .prepare('UPDATE parsed_scopes SET lastUsed=? WHERE name=? AND scopeKey=?')
      .run(touched, name, scopeKey).changes !== 0
  )
    return name
  db.exec(Object.values(schemaOf(name)).join(';'))
  const insertDocument = db.prepare(
    `INSERT INTO ${name}_doc SELECT d.* FROM ${partitionName}_doc d WHERE d.artifactId=? AND d.generation=? AND d.digest=?`,
  )
  for (const document of allowed) {
    check()
    if (insertDocument.run(document.artifactId, document.generation, document.digest).changes !== 1)
      throw new Error('A parsed artifact changed before scope materialization.')
  }
  db.exec(
    `INSERT INTO ${name}_passage SELECT p.* FROM ${partitionName}_passage p JOIN ${name}_doc d ON d.artifactId=p.artifactId;
       INSERT INTO ${name}_fts (rowid,terms) SELECT id,terms FROM ${name}_passage;`,
  )
  const count = db.prepare(`SELECT COUNT(*) AS count FROM ${name}_passage`).get()!.count
  db.prepare('INSERT INTO parsed_scopes VALUES (?,?,?,?)').run(name, scopeKey, count!, touched)
  const old = db
    .prepare(
      `
      SELECT name FROM parsed_scopes WHERE name <> ? ORDER BY lastUsed DESC, name LIMIT -1 OFFSET 7
    `,
    )
    .all(name)
  for (const { name: oldName } of old) dropScope(db, oldName)
  return name
}

function dropScope(db: DatabaseSync, name: unknown): void {
  if (typeof name !== 'string' || !/^parsed_[a-f0-9]{128}$/.test(name))
    throw new Error('Invalid parsed search scope partition.')
  db.exec(`DROP TABLE ${name}_fts; DROP TABLE ${name}_passage; DROP TABLE ${name}_doc`)
  db.prepare('DELETE FROM parsed_scopes WHERE name=?').run(name)
}

function dropScopesFor(db: DatabaseSync, artifactId?: string): void {
  for (const { name } of db.prepare('SELECT name FROM parsed_scopes').all()) {
    if (typeof name !== 'string' || !/^parsed_[a-f0-9]{128}$/.test(name))
      throw new Error('Invalid parsed search scope partition.')
    if (
      artifactId === undefined ||
      db.prepare(`SELECT 1 FROM ${name}_doc WHERE artifactId=?`).get(artifactId)
    )
      dropScope(db, name)
  }
}

function prune(
  db: DatabaseSync,
  name: string,
  stale: readonly IndexedDocument[],
  check?: () => void,
): void {
  const lookup = db.prepare(`SELECT generation,digest FROM ${name}_doc WHERE artifactId=?`)
  for (const doc of stale) {
    check?.()
    const row = lookup.get(doc.artifactId)
    if (doc.generation === row?.generation && doc.digest === row.digest) {
      discard(db, name, doc.artifactId)
      dropScopesFor(db, doc.artifactId)
    }
  }
}

function execute(db: DatabaseSync, operation: IndexOperation): unknown {
  const staging = schemaOf('rebuild')
  if (operation.kind === 'reconcile-start') {
    if (!ensureRegularFile(operation.path)) throw new Error('Missing prepared reconcile file.')
    db.prepare('ATTACH DATABASE ? AS reconcile').run(operation.path)
    try {
      const schema = schemaOf('incoming')
      db.exec(`PRAGMA reconcile.journal_mode=MEMORY;
        ${schema.documents.replace('CREATE TABLE ', 'CREATE TABLE reconcile.')};
        ${schema.passages.replace('CREATE TABLE ', 'CREATE TABLE reconcile.')};
        CREATE INDEX reconcile.incoming_artifact ON incoming_passage (artifactId)`)
    } catch (error) {
      db.exec('DETACH DATABASE reconcile')
      throw error
    }
    return
  }
  if (operation.kind === 'reconcile-drop') {
    db.exec('DETACH DATABASE reconcile')
    return
  }
  if (operation.kind === 'reconcile-stage') {
    transaction(db, () => {
      for (const { document, markdown } of operation.documents)
        insertDocument(db, 'reconcile.incoming', document, markdown, true)
    })
    return
  }
  if (operation.kind === 'rebuild-start') {
    if (!ensureRegularFile(operation.path)) throw new Error('Missing prepared rebuild file.')
    db.prepare('ATTACH DATABASE ? AS stage').run(operation.path)
    try {
      db.exec(`PRAGMA stage.journal_mode=MEMORY; PRAGMA stage.synchronous=OFF;
        ${staging.documents.replace('CREATE TABLE ', 'CREATE TABLE stage.')};
        ${staging.passages.replace('CREATE TABLE ', 'CREATE TABLE stage.')}`)
    } catch (error) {
      db.exec('DETACH DATABASE stage')
      throw error
    }
    return
  }
  if (operation.kind === 'rebuild-drop') {
    db.exec('DETACH DATABASE stage')
    return
  }
  if (operation.kind === 'rebuild-stage') {
    db.exec('BEGIN')
    try {
      insertDocument(db, 'stage.rebuild', operation.document, operation.markdown, true)
      db.exec('COMMIT')
    } catch (error) {
      db.exec('ROLLBACK')
      throw error
    }
    return
  }
  if (operation.kind === 'discard') {
    if (!/^[a-f0-9]{64}$/.test(operation.root)) throw new Error('Invalid parsed artifact root.')
    transaction(db, () => {
      const partitions = db
        .prepare('SELECT name FROM parsed_partitions WHERE name GLOB ?')
        .all(TABLE_PREFIX + operation.root + '*')
      for (const { name } of partitions)
        discard(db, String(name), operation.artifactId, operation.expected)
      dropScopesFor(db, operation.artifactId)
    })
    return
  }
  if (!('partition' in operation)) throw new Error('Unknown parsed index operation.')
  if (operation.kind === 'inspect') {
    const name = TABLE_PREFIX + operation.partition
    if (!db.prepare('SELECT 1 FROM parsed_partitions WHERE name = ?').get(name)) return []
    if (!/^parsed_[a-f0-9]{128}$/.test(name)) throw new Error('Invalid parsed index partition.')
    return db.prepare(`SELECT artifactId,sourceId,generation,digest FROM ${name}_doc`).all()
  }
  const name = ensurePartition(db, operation.partition)
  switch (operation.kind) {
    case 'known':
      return db.prepare(`SELECT artifactId,sourceId,generation,digest FROM ${name}_doc`).all()
    case 'put':
      transaction(db, () => {
        const { document, markdown } = operation
        putDocument(db, name, document, markdown)
      })
      return
    case 'putMany':
      transaction(db, () => {
        for (const { document, markdown } of operation.documents)
          putDocument(db, name, document, markdown)
        if (operation.stale !== undefined) prune(db, name, operation.stale)
      })
      return
    case 'rebuild-commit':
      transaction(db, () => {
        const check = () => {
          if (Atomics.load(operation.cancelled, 0)) throw new Error('Index rebuild cancelled.')
        }
        check()
        dropScopesFor(db)
        db.exec(`DROP TABLE ${name}_fts;
          ${schemaOf(name).fts};
          DELETE FROM ${name}_doc;
          INSERT INTO ${name}_doc SELECT * FROM stage.rebuild_doc;
          INSERT INTO ${name}_passage SELECT * FROM stage.rebuild_passage;
          INSERT INTO ${name}_fts (rowid,terms) SELECT id,terms FROM ${name}_passage;`)
        check()
      })
      return
    case 'reconcile-commit':
      transaction(db, () => {
        const check = () => {
          if (Atomics.load(operation.cancelled, 0))
            throw new Error('Parsed index reconciliation cancelled.')
        }
        check()
        const addDocument = db.prepare(`INSERT INTO ${name}_doc
          SELECT * FROM reconcile.incoming_doc WHERE artifactId=?`)
        const addPassages =
          db.prepare(`INSERT INTO ${name}_passage (artifactId,sourceId,start,end,heading,terms)
          SELECT artifactId,sourceId,start,end,heading,terms FROM reconcile.incoming_passage WHERE artifactId=? ORDER BY id`)
        const addTerms = db.prepare(`INSERT INTO ${name}_fts (rowid,terms)
          SELECT id,terms FROM ${name}_passage WHERE artifactId=?`)
        const changed = db
          .prepare(
            `SELECT incoming.artifactId FROM reconcile.incoming_doc incoming
          LEFT JOIN ${name}_doc current ON incoming.artifactId=current.artifactId
          AND incoming.generation=current.generation AND incoming.digest=current.digest
          WHERE current.artifactId IS NULL ORDER BY incoming.rowid`,
          )
          .all()
        for (const row of changed) {
          check()
          const artifactId = String(row.artifactId)
          dropScopesFor(db, artifactId)
          discard(db, name, artifactId)
          addDocument.run(artifactId)
          addPassages.run(artifactId)
          addTerms.run(artifactId)
        }
        prune(db, name, operation.stale, check)
        check()
      })
      return
    case 'prune':
      transaction(db, () => {
        const check = () => {
          if (operation.cancelled !== undefined && Atomics.load(operation.cancelled, 0))
            throw new Error('Parsed index pruning cancelled.')
        }
        prune(db, name, operation.stale, check)
        check()
      })
      return
    case 'match':
      return match(db, name, operation)
  }
}

export function openParsedIndex(path: string) {
  try {
    const db = openIndex(path)
    return {
      execute: (operation: IndexOperation) => execute(db, operation),
      [Symbol.dispose]: () => db.close(),
    }
  } catch (error) {
    if (error instanceof Error && error.message === PARSED_INDEX_SCHEMA_ERROR)
      throw new Error(PARSED_INDEX_SCHEMA_ERROR_DETAIL, { cause: error })
    throw error
  }
}

if (parentPort !== null) {
  const port = parentPort
  // The worker reports the exact schema token to the main thread; the detail
  // wording is applied only at the UI boundary.
  const db = openIndex(workerData as string)
  port.on('message', (message: { id: number; operation: IndexOperation } | { close: true }) => {
    if ('close' in message) {
      port.close()
      return
    }
    const { id, operation } = message
    try {
      port.postMessage({ id, ok: true, value: execute(db, operation) })
    } catch (error) {
      port.postMessage({
        id,
        ok: false,
        message: error instanceof Error ? error.message : String(error),
      })
    }
  })
  port.once('close', () => db.close())
}
