import { LRUCache } from 'lru-cache';
import { assertCanonicalDirectory } from '../fs-guards.js';
import { lstat, mkdir, open, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { errnoCodeOf } from '../errors.js';
import { isObjectKey } from '../json.js';
const MAX_SNAPSHOTS = 8;
const MAX_CANDIDATES = 1_000_000;
const CANDIDATE_WRITE_BATCH = 256;
function fileRevision(file) {
    return [file.dev, file.ino, file.size, file.mtimeNs, file.ctimeNs].join(':');
}
/** Persist filtered index snapshots with the server id and library revision that produced them. */
export class FilteredSearchIndexStore {
    root;
    counts = new LRUCache({ max: 64 });
    constructor(root) {
        this.root = root;
    }
    async withDatabase(use) {
        await mkdir(this.root, { recursive: true, mode: 0o700 });
        await assertCanonicalDirectory(this.root, () => {
            throw new Error('Unsafe filtered search cache directory');
        });
        const path = join(this.root, 'search.sqlite');
        try {
            return this.useDatabase(path, await this.prepareFile(path), use);
        }
        catch (error) {
            const code = error.errcode;
            if (code === undefined || ![11, 26].includes(code & 0xff))
                throw error;
            await rm(path, { force: true });
            return this.useDatabase(path, await this.prepareFile(path), use);
        }
    }
    async prepareFile(path) {
        try {
            await (await open(path, 'wx', 0o600)).close();
        }
        catch (error) {
            if (error.code !== 'EEXIST')
                throw error;
        }
        const stat = await lstat(path, { bigint: true });
        if (!stat.isFile() || stat.nlink !== 1n || (stat.mode & 63n) !== 0n)
            throw new Error('Unsafe filtered search cache database');
        return stat;
    }
    useDatabase(path, stat, use) {
        const db = new DatabaseSync(path);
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
      `);
            return use(db, stat);
        }
        finally {
            db.close();
        }
    }
    async matchesKeys(key, expected, keys) {
        return await this.withDatabase((db) => {
            const rows = db
                .prepare(`
        SELECT c.item_key FROM listing AS l JOIN candidate AS c ON c.signature = l.signature
        WHERE l.signature=? AND l.server_id=? AND l.library_version=? AND l.fetched_at=?
        ORDER BY c.listing_order
      `)
                .iterate(key, expected.serverId, expected.libraryVersion, expected.fetchedAt);
            let position = 0;
            for (const { item_key } of rows)
                if (keys[position++] !== item_key)
                    return false;
            return position === keys.length;
        });
    }
    async readPage(key, expected, request) {
        const result = await this.withDatabase((db, stat) => {
            const revision = fileRevision(stat);
            db.exec('BEGIN');
            try {
                const listing = db
                    .prepare('SELECT row_count FROM listing WHERE signature=? AND server_id=? AND library_version=? AND fetched_at=?')
                    .get(key, expected.serverId, expected.libraryVersion, expected.fetchedAt);
                if (typeof listing?.row_count !== 'number' ||
                    listing.row_count < 0 ||
                    listing.row_count > MAX_CANDIDATES)
                    return undefined;
                const condition = [
                    ...(request.yearFrom === undefined ? [] : ['year >= ?']),
                    ...(request.yearTo === undefined ? [] : ['year <= ?']),
                    ...(request.hasAttachment === undefined ? [] : ['has_attachment = ?']),
                ].join(' AND ') || '1';
                const filters = [
                    ...(request.yearFrom === undefined ? [] : [request.yearFrom]),
                    ...(request.yearTo === undefined ? [] : [request.yearTo]),
                    ...(request.hasAttachment === undefined ? [] : [Number(request.hasAttachment)]),
                ];
                const identity = JSON.stringify([
                    key,
                    expected,
                    listing.row_count,
                    filters,
                    request.yearFrom !== undefined,
                    request.yearTo !== undefined,
                    request.hasAttachment !== undefined,
                    revision,
                ]);
                const cached = this.counts.get(identity);
                let total = cached;
                if (total === undefined) {
                    const counts = db
                        .prepare(`
          SELECT COUNT(*) AS scanned, COUNT(DISTINCT item_key) AS distinct_keys,
            COUNT(CASE WHEN ${condition} THEN 1 END) AS total,
            COUNT(CASE WHEN length(item_key) <> 8 OR item_key GLOB '*[^A-Z0-9]*' THEN 1 END) AS invalid
          FROM candidate WHERE signature=?
        `)
                        .get(...filters, key);
                    if (counts?.scanned !== listing.row_count ||
                        counts.distinct_keys !== listing.row_count ||
                        counts.invalid !== 0 ||
                        typeof counts.total !== 'number')
                        return undefined;
                    total = counts.total;
                }
                const rows = db
                    .prepare(`
          SELECT item_key FROM candidate WHERE signature=? AND (${condition})
          ORDER BY listing_order LIMIT ? OFFSET ?
        `)
                    .all(key, ...filters, request.limit, request.offset);
                const keys = rows.map(({ item_key }) => item_key);
                if (!keys.every((value) => typeof value === 'string' && isObjectKey(value)))
                    return undefined;
                const expectedPageSize = Math.min(request.limit, Math.max(0, total - request.offset));
                if (keys.length !== expectedPageSize || new Set(keys).size !== keys.length)
                    return undefined;
                return { page: { keys, total }, identity, revision, reused: cached !== undefined };
            }
            finally {
                db.exec('ROLLBACK');
            }
        });
        if (result === undefined)
            return undefined;
        const stat = await lstat(join(this.root, 'search.sqlite'), { bigint: true }).catch((error) => {
            if (errnoCodeOf(error) === 'ENOENT')
                return undefined;
            throw error;
        });
        // A cached count must still describe the file that supplied the page.
        // A freshly counted page already validated both inside one transaction.
        if (stat === undefined || fileRevision(stat) !== result.revision)
            return result.reused ? undefined : result.page;
        if (!result.reused)
            this.counts.set(result.identity, result.page.total);
        return result.page;
    }
    async readRevision(key) {
        return await this.withDatabase((db) => {
            const row = db
                .prepare('SELECT server_id, library_version, fetched_at FROM listing WHERE signature = ?')
                .get(key);
            if (typeof row?.server_id !== 'string' ||
                typeof row.library_version !== 'number' ||
                !Number.isSafeInteger(row.library_version) ||
                typeof row.fetched_at !== 'number')
                return undefined;
            return {
                serverId: row.server_id,
                libraryVersion: row.library_version,
                fetchedAt: row.fetched_at,
            };
        });
    }
    async write(key, value) {
        const { serverId, libraryVersion, fetchedAt, candidates } = value;
        if (serverId === undefined ||
            libraryVersion === undefined ||
            candidates.length > MAX_CANDIDATES)
            return;
        await this.withDatabase((db) => {
            db.exec('BEGIN IMMEDIATE');
            try {
                const current = db
                    .prepare('SELECT server_id, library_version FROM listing WHERE signature = ?')
                    .get(key);
                if (current?.server_id === serverId &&
                    typeof current.library_version === 'number' &&
                    current.library_version > libraryVersion) {
                    db.exec('ROLLBACK');
                    return;
                }
                db.prepare('DELETE FROM listing WHERE signature = ?').run(key);
                db.prepare('INSERT INTO listing VALUES (?, ?, ?, ?, ?)').run(key, serverId, libraryVersion, fetchedAt, candidates.length);
                const insert = (rowCount) => db.prepare(`INSERT INTO candidate VALUES ${Array(rowCount).fill('(?, ?, ?, ?, ?)').join(',')}`);
                const fullBatch = insert(CANDIDATE_WRITE_BATCH);
                for (let start = 0; start < candidates.length; start += CANDIDATE_WRITE_BATCH) {
                    const batch = candidates.slice(start, start + CANDIDATE_WRITE_BATCH);
                    const statement = batch.length === CANDIDATE_WRITE_BATCH ? fullBatch : insert(batch.length);
                    statement.run(...batch.flatMap((candidate, index) => [
                        key,
                        start + index,
                        candidate.key,
                        candidate.year ?? null,
                        candidate.hasAttachment === undefined ? null : Number(candidate.hasAttachment),
                    ]));
                }
                db.prepare(`
          DELETE FROM listing WHERE signature IN (
            SELECT signature FROM listing ORDER BY fetched_at DESC, signature LIMIT -1 OFFSET ?
          )
        `).run(MAX_SNAPSHOTS);
                db.exec('COMMIT');
            }
            catch (error) {
                db.exec('ROLLBACK');
                throw error;
            }
        });
    }
    async readSnapshot(kind, key) {
        return await this.withDatabase((db) => {
            const row = db
                .prepare('SELECT payload FROM snapshot WHERE kind = ? AND signature = ?')
                .get(kind, key);
            return typeof row?.payload === 'string' ? JSON.parse(row.payload) : undefined;
        });
    }
    async deleteSnapshot(kind, key) {
        await this.withDatabase((db) => {
            db.prepare('DELETE FROM snapshot WHERE kind = ? AND signature = ?').run(kind, key);
        });
    }
    async writeSnapshot(kind, key, value, revision) {
        const payload = JSON.stringify(value);
        if (Buffer.byteLength(payload) > 32 * 1024 * 1024)
            return;
        await this.withDatabase((db) => {
            db.exec('BEGIN IMMEDIATE');
            try {
                if (revision !== undefined) {
                    const newer = db
                        .prepare(`SELECT 1 FROM snapshot WHERE kind=? AND signature=? AND CASE WHEN json_valid(payload) THEN
              json_extract(payload, '$.serverId') = ? AND json_extract(payload, '$.libraryVersion') > ? END`)
                        .get(kind, key, revision.serverId, revision.libraryVersion);
                    if (newer !== undefined) {
                        db.exec('ROLLBACK');
                        return;
                    }
                }
                db.prepare('INSERT OR REPLACE INTO snapshot VALUES (?, ?, ?, ?)').run(kind, key, Date.now(), payload);
                db.prepare(`
          DELETE FROM snapshot WHERE kind = ? AND signature IN (
            SELECT signature FROM snapshot WHERE kind = ? ORDER BY touched DESC, signature LIMIT -1 OFFSET ?
          )
        `).run(kind, kind, MAX_SNAPSHOTS);
                db.exec('COMMIT');
            }
            catch (error) {
                db.exec('ROLLBACK');
                throw error;
            }
        });
    }
}
//# sourceMappingURL=persistent-filtered-index.js.map