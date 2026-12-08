/**
 * The child process's SQLite store for semantic vectors: strict key fields,
 * one row per artifact/generation/model/digest, and retention bounded by
 * artifact count, text count, and total bytes.
 */
import { mkdir, open, realpath, lstat, rm } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
const MAX_ARTIFACTS = 128;
const MAX_TEXTS_PER_ARTIFACT = 2048;
const MAX_BYTES = 96 * 1024 * 1024;
const MAX_VECTOR_BYTES = 16_384;
function fieldsOf(key) {
    const [model, side, digest, artifact, generation] = key.split('|');
    if (side !== 'document' ||
        model === undefined ||
        digest === undefined ||
        artifact === undefined ||
        generation === undefined ||
        ![model, digest, artifact].every((value) => /^[a-f0-9]{64}$/.test(value)) ||
        !/^[a-f0-9-]{36}$/i.test(generation))
        throw new Error('Invalid persistent semantic vector key.');
    return { model, digest, artifact, generation };
}
function check(cancelled) {
    if (Atomics.load(cancelled, 0) !== 0)
        throw new Error('Persistent vector operation cancelled');
}
export function createPersistentVectorDatabase(root) {
    const directory = resolve(root, '.semantic-vectors');
    const path = join(directory, 'vectors-v2.sqlite');
    const legacyPath = join(directory, 'vectors.sqlite');
    let legacyRemoved = false;
    async function use(operation, cancelled) {
        check(cancelled);
        await mkdir(directory, { recursive: true, mode: 0o700 });
        if ((await realpath(directory)) !== directory)
            throw new Error('Unsafe semantic vector directory');
        if (!legacyRemoved) {
            legacyRemoved = true;
            // v1 used the same four-field key with an unused `position` column, so
            // removing the old file only costs a cold cache.
            await rm(legacyPath, { force: true });
        }
        try {
            await (await open(path, 'wx', 0o600)).close();
        }
        catch (error) {
            if (error.code !== 'EEXIST')
                throw error;
        }
        const stat = await lstat(path);
        if (!stat.isFile() || stat.nlink !== 1 || (stat.mode & 0o077) !== 0)
            throw new Error('Unsafe semantic vector database');
        check(cancelled);
        const db = new DatabaseSync(path);
        try {
            db.exec(`
        PRAGMA trusted_schema=OFF;
        PRAGMA temp_store=MEMORY;
        PRAGMA busy_timeout=5000;
        PRAGMA max_page_count=32768;
        CREATE TABLE IF NOT EXISTS vectors (
          artifact TEXT NOT NULL, generation TEXT NOT NULL, model TEXT NOT NULL,
          digest TEXT NOT NULL, data BLOB NOT NULL, touched INTEGER NOT NULL,
          PRIMARY KEY (artifact, generation, model, digest)
        ) STRICT, WITHOUT ROWID;
        CREATE INDEX IF NOT EXISTS vectors_recent ON vectors (touched);
      `);
            return operation(db, cancelled);
        }
        finally {
            db.close();
        }
    }
    return {
        read(keys, cancelled) {
            return use((db, signal) => {
                const statement = db.prepare(`
          SELECT data FROM vectors WHERE artifact=? AND generation=? AND model=? AND digest=?
          AND length(data) BETWEEN 4 AND ?
        `);
                const touch = db.prepare('UPDATE vectors SET touched=? WHERE artifact=? AND generation=? AND model=? AND digest=?');
                const now = Date.now();
                db.exec('BEGIN IMMEDIATE');
                try {
                    const vectors = keys.map((key) => {
                        check(signal);
                        const { artifact, generation, model, digest } = fieldsOf(key);
                        const row = statement.get(artifact, generation, model, digest, MAX_VECTOR_BYTES);
                        const bytes = row?.data;
                        if (!(bytes instanceof Uint8Array) ||
                            bytes.byteLength % Float32Array.BYTES_PER_ELEMENT !== 0)
                            return undefined;
                        const vector = new Float32Array(Uint8Array.from(bytes).buffer);
                        if (!vector.every(Number.isFinite))
                            return undefined;
                        touch.run(now, artifact, generation, model, digest);
                        return vector;
                    });
                    db.exec('COMMIT');
                    return vectors;
                }
                catch (error) {
                    db.exec('ROLLBACK');
                    throw error;
                }
            }, cancelled);
        },
        write(keys, vectors, cancelled) {
            if (keys.length !== vectors.length)
                throw new Error('Vector persistence batch lengths differ.');
            return use((db, signal) => {
                db.exec('BEGIN IMMEDIATE');
                try {
                    const insert = db.prepare('INSERT OR REPLACE INTO vectors VALUES (?,?,?,?,?,?)');
                    const now = Date.now();
                    for (const [index, key] of keys.entries()) {
                        check(signal);
                        const { artifact, generation, model, digest } = fieldsOf(key);
                        const vector = vectors[index];
                        if (vector.byteLength > MAX_VECTOR_BYTES)
                            continue;
                        insert.run(artifact, generation, model, digest, new Uint8Array(vector.buffer, vector.byteOffset, vector.byteLength), now);
                    }
                    db.prepare(`DELETE FROM vectors WHERE artifact IN (
              SELECT artifact FROM vectors GROUP BY artifact ORDER BY MAX(touched) DESC, artifact LIMIT -1 OFFSET ?
            )`).run(MAX_ARTIFACTS);
                    db.prepare(`DELETE FROM vectors WHERE (artifact,generation,model,digest) IN (
              SELECT artifact,generation,model,digest FROM (
                SELECT artifact,generation,model,digest,
                  SUM(length(data)) OVER (ORDER BY touched DESC, artifact, generation, model, digest) AS bytes,
                  ROW_NUMBER() OVER (PARTITION BY artifact ORDER BY touched DESC, generation, model, digest) AS texts
                FROM vectors
              ) WHERE bytes > ? OR texts > ?
            )`).run(MAX_BYTES, MAX_TEXTS_PER_ARTIFACT);
                    check(signal);
                    db.exec('COMMIT');
                }
                catch (error) {
                    db.exec('ROLLBACK');
                    throw error;
                }
            }, cancelled);
        },
    };
}
//# sourceMappingURL=persistent-vector-database.js.map