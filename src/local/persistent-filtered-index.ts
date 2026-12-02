import { lstat, mkdir, open, realpath, rm } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { isObjectKey } from '../json.js'
import type { FilteredIndex } from './search-index.js'
import type { ZoteroSearchRequest } from '../types.js'

interface ListingRevision {
  serverId: string
  libraryVersion: number
  fetchedAt: number
}

const MAX_SNAPSHOTS = 8
const MAX_CANDIDATES = 1_000_000
const CANDIDATE_WRITE_BATCH = 256

/** Persist filtered index snapshots with the server id and library revision that produced them. */
export class FilteredSearchIndexStore {
  constructor(private readonly root: string) {}

  private async withDatabase<T>(use: (db: DatabaseSync) => T): Promise<T> {
    await mkdir(this.root, { recursive: true, mode: 0o700 })
    if ((await realpath(this.root)) !== resolve(this.root))
      throw new Error('Unsafe filtered search cache directory')
    const path = join(this.root, 'search.sqlite')
    try {
      await this.prepareFile(path)
      return this.useDatabase(path, use)
    } catch (error) {
      const code = (error as { errcode?: number }).errcode
      if (code === undefined || ![11, 26].includes(code & 0xff)) throw error
      await rm(path, { force: true })
      await this.prepareFile(path)
      return this.useDatabase(path, use)
    }
  }

  private async prepareFile(path: string): Promise<void> {
    try {
      await (await open(path, 'wx', 0o600)).close()
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error
    }
    const stat = await lstat(path)
    if (!stat.isFile() || stat.nlink !== 1 || (stat.mode & 0o077) !== 0)
      throw new Error('Unsafe filtered search cache database')
  }

  private useDatabase<T>(path: string, use: (db: DatabaseSync) => T): T {
    const db = new DatabaseSync(path)
    try {
      db.exec(`
        PRAGMA trusted_schema=OFF;
        PRAGMA temp_store=MEMORY;
        CREATE TABLE IF NOT EXISTS listing (
          signature TEXT PRIMARY KEY, server_id TEXT NOT NULL,
          library_version INTEGER NOT NULL, fetched_at INTEGER NOT NULL, row_count INTEGER NOT NULL
        ) STRICT;
        CREATE TABLE IF NOT EXISTS candidate (
          signature TEXT NOT NULL REFERENCES listing(signature) ON DELETE CASCADE,
          listing_order INTEGER NOT NULL, item_key TEXT NOT NULL,
          year INTEGER, has_attachment INTEGER CHECK(has_attachment IN (0, 1)),
          PRIMARY KEY(signature, listing_order)
        ) STRICT, WITHOUT ROWID;
        CREATE TABLE IF NOT EXISTS snapshot (
          kind TEXT NOT NULL, signature TEXT NOT NULL, touched INTEGER NOT NULL, payload TEXT NOT NULL,
          PRIMARY KEY(kind, signature)
        ) STRICT, WITHOUT ROWID;
      `)
      return use(db)
    } finally {
      db.close()
    }
  }

  async readPage(
    key: string,
    expected: ListingRevision,
    request: Pick<
      ZoteroSearchRequest,
      'yearFrom' | 'yearTo' | 'hasAttachment' | 'limit' | 'offset'
    >,
  ): Promise<{ keys: string[]; total: number } | undefined> {
    return await this.withDatabase((db) => {
      db.exec('BEGIN')
      try {
        const listing = db
          .prepare(
            'SELECT row_count FROM listing WHERE signature=? AND server_id=? AND library_version=? AND fetched_at=?',
          )
          .get(key, expected.serverId, expected.libraryVersion, expected.fetchedAt)
        if (
          typeof listing?.row_count !== 'number' ||
          listing.row_count < 0 ||
          listing.row_count > MAX_CANDIDATES
        )
          return undefined

        const condition =
          [
            ...(request.yearFrom === undefined ? [] : ['year >= ?']),
            ...(request.yearTo === undefined ? [] : ['year <= ?']),
            ...(request.hasAttachment === undefined ? [] : ['has_attachment = ?']),
          ].join(' AND ') || '1'
        const filters = [
          ...(request.yearFrom === undefined ? [] : [request.yearFrom]),
          ...(request.yearTo === undefined ? [] : [request.yearTo]),
          ...(request.hasAttachment === undefined ? [] : [Number(request.hasAttachment)]),
        ]
        const counts = db
          .prepare(
            `
          SELECT COUNT(*) AS scanned, COUNT(CASE WHEN ${condition} THEN 1 END) AS total,
            COUNT(CASE WHEN length(item_key) <> 8 OR item_key GLOB '*[^A-Z0-9]*' THEN 1 END) AS invalid
          FROM candidate WHERE signature=?
        `,
          )
          .get(...filters, key)
        if (
          counts?.scanned !== listing.row_count ||
          counts.invalid !== 0 ||
          typeof counts.total !== 'number'
        )
          return undefined
        const rows = db
          .prepare(
            `
          SELECT item_key FROM candidate WHERE signature=? AND (${condition})
          ORDER BY listing_order LIMIT ? OFFSET ?
        `,
          )
          .all(key, ...filters, request.limit, request.offset)
        const keys = rows.map(({ item_key }) => item_key)
        if (
          !keys.every((value): value is string => typeof value === 'string' && isObjectKey(value))
        )
          return undefined
        return { keys, total: counts.total }
      } finally {
        db.exec('ROLLBACK')
      }
    })
  }

  async readRevision(key: string): Promise<ListingRevision | undefined> {
    return await this.withDatabase((db) => {
      const row = db
        .prepare('SELECT server_id, library_version, fetched_at FROM listing WHERE signature = ?')
        .get(key)
      if (
        typeof row?.server_id !== 'string' ||
        typeof row.library_version !== 'number' ||
        !Number.isSafeInteger(row.library_version) ||
        typeof row.fetched_at !== 'number'
      )
        return undefined
      return {
        serverId: row.server_id,
        libraryVersion: row.library_version,
        fetchedAt: row.fetched_at,
      }
    })
  }

  async write(key: string, value: FilteredIndex): Promise<void> {
    const { serverId, libraryVersion, fetchedAt, candidates } = value
    if (
      serverId === undefined ||
      libraryVersion === undefined ||
      candidates.length > MAX_CANDIDATES
    )
      return
    await this.withDatabase((db) => {
      db.exec('BEGIN IMMEDIATE')
      try {
        const current = db
          .prepare('SELECT server_id, library_version FROM listing WHERE signature = ?')
          .get(key)
        if (
          current?.server_id === serverId &&
          typeof current.library_version === 'number' &&
          current.library_version > libraryVersion
        ) {
          db.exec('ROLLBACK')
          return
        }
        db.prepare('DELETE FROM listing WHERE signature = ?').run(key)
        db.prepare('INSERT INTO listing VALUES (?, ?, ?, ?, ?)').run(
          key,
          serverId,
          libraryVersion,
          fetchedAt,
          candidates.length,
        )
        const insert = (rowCount: number) =>
          db.prepare(
            `INSERT INTO candidate VALUES ${Array<string>(rowCount).fill('(?, ?, ?, ?, ?)').join(',')}`,
          )
        const fullBatch = insert(CANDIDATE_WRITE_BATCH)
        for (let start = 0; start < candidates.length; start += CANDIDATE_WRITE_BATCH) {
          const batch = candidates.slice(start, start + CANDIDATE_WRITE_BATCH)
          const statement =
            batch.length === CANDIDATE_WRITE_BATCH ? fullBatch : insert(batch.length)
          statement.run(
            ...batch.flatMap((candidate, index) => [
              key,
              start + index,
              candidate.key,
              candidate.year ?? null,
              candidate.hasAttachment === undefined ? null : Number(candidate.hasAttachment),
            ]),
          )
        }
        db.prepare(
          `
          DELETE FROM listing WHERE signature IN (
            SELECT signature FROM listing ORDER BY fetched_at DESC, signature LIMIT -1 OFFSET ?
          )
        `,
        ).run(MAX_SNAPSHOTS)
        db.exec('COMMIT')
      } catch (error) {
        db.exec('ROLLBACK')
        throw error
      }
    })
  }

  async readSnapshot(kind: string, key: string): Promise<unknown> {
    return await this.withDatabase((db) => {
      const row = db
        .prepare('SELECT payload FROM snapshot WHERE kind = ? AND signature = ?')
        .get(kind, key)
      return typeof row?.payload === 'string' ? JSON.parse(row.payload) : undefined
    })
  }

  async deleteSnapshot(kind: string, key: string): Promise<void> {
    await this.withDatabase((db) => {
      db.prepare('DELETE FROM snapshot WHERE kind = ? AND signature = ?').run(kind, key)
    })
  }

  async writeSnapshot(kind: string, key: string, value: unknown): Promise<void> {
    const payload = JSON.stringify(value)
    if (Buffer.byteLength(payload) > 32 * 1024 * 1024) return
    await this.withDatabase((db) => {
      db.exec('BEGIN IMMEDIATE')
      try {
        db.prepare('INSERT OR REPLACE INTO snapshot VALUES (?, ?, ?, ?)').run(
          kind,
          key,
          Date.now(),
          payload,
        )
        db.prepare(
          `
          DELETE FROM snapshot WHERE kind = ? AND signature IN (
            SELECT signature FROM snapshot WHERE kind = ? ORDER BY touched DESC, signature LIMIT -1 OFFSET ?
          )
        `,
        ).run(kind, kind, MAX_SNAPSHOTS)
        db.exec('COMMIT')
      } catch (error) {
        db.exec('ROLLBACK')
        throw error
      }
    })
  }
}
