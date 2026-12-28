import { randomBytes } from 'node:crypto';
import { LRUCache } from 'lru-cache';
import { ZoteroError, ZOTERO_FULLTEXT_SNAPSHOT_EXPIRED } from '../errors.js';
import { detachUtf16 } from '../json.js';
import { formatRef, parseSupportedRef } from '../refs.js';
const TTL = 10 * 60_000;
const MAX_PER_SESSION = 4;
const MAX_BYTES = 32 * 1024 * 1024;
export function snapshotExpired() {
    return new ZoteroError('This fulltext snapshot has expired. Restart the snapshot at start=0.', ZOTERO_FULLTEXT_SNAPSHOT_EXPIRED);
}
function sourceKeyOf(source) {
    return source.kind === 'artifactId'
        ? `artifact:${source.artifactId}`
        : formatRef(parseSupportedRef(source.ref, ['attachment']));
}
export class FulltextSnapshots {
    generation = 0;
    entries = new LRUCache({
        max: 16,
        maxSize: MAX_BYTES,
        sizeCalculation: ({ bytes }) => bytes,
        ttl: TTL,
        ttlAutopurge: true,
        ttlResolution: 0,
    });
    capture() {
        const generation = this.generation;
        return () => this.generation === generation;
    }
    clear() {
        this.generation++;
        this.entries.clear();
    }
    open(access, source, input, valid) {
        const { text, ...metadata } = input;
        const bytes = 2 * (text.length + JSON.stringify(metadata).length) + 512;
        if (!access.current() || bytes > MAX_BYTES)
            throw snapshotExpired();
        const owned = [...this.entries.entries()].filter(([, row]) => row.sessionId === access.sessionId);
        if (owned.length >= MAX_PER_SESSION)
            this.entries.delete(owned.at(-1)[0]);
        const token = randomBytes(32).toString('base64url');
        this.entries.set(token, {
            sessionId: access.sessionId,
            source: sourceKeyOf(source),
            document: { ...metadata, text: detachUtf16(text) },
            bytes,
            valid,
        });
        return token;
    }
    async read(access, source, token, signal) {
        if (!access.current() || !/^[A-Za-z0-9_-]{43}$/.test(token))
            throw snapshotExpired();
        const row = this.entries.peek(token);
        if (row === undefined ||
            row.sessionId !== access.sessionId ||
            row.source !== sourceKeyOf(source))
            throw snapshotExpired();
        const valid = this.entries.getRemainingTTL(token) > 0 && (await row.valid(signal));
        signal?.throwIfAborted();
        if (!valid ||
            !access.current() ||
            this.entries.peek(token) !== row ||
            this.entries.getRemainingTTL(token) <= 0) {
            this.entries.delete(token);
            throw snapshotExpired();
        }
        this.entries.get(token);
        return row.document;
    }
}
//# sourceMappingURL=fulltext-snapshots.js.map