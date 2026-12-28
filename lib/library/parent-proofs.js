import { randomUUID } from 'node:crypto';
/** How long a proof stays usable before the caller must re-read its parent. */
export const PARENT_PROOF_TTL_MS = 5 * 60_000;
/** The most proofs one service keeps before evicting the oldest. */
export const PARENT_PROOF_LIMIT = 256;
export class ParentProofs {
    now;
    ttlMs;
    limit;
    entries = new Map();
    watched = new Set();
    constructor(now = Date.now, ttlMs = PARENT_PROOF_TTL_MS, limit = PARENT_PROOF_LIMIT) {
        this.now = now;
        this.ttlMs = ttlMs;
        this.limit = limit;
    }
    mint(peer, ref, revision) {
        this.watch(peer);
        this.prune();
        const proof = randomUUID();
        this.entries.set(proof, {
            ref,
            peer: peer.id,
            revision,
            expiresAt: this.now() + this.ttlMs,
        });
        while (this.entries.size > this.limit) {
            const oldest = this.entries.keys().next().value;
            if (oldest === undefined)
                break;
            this.entries.delete(oldest);
        }
        return proof;
    }
    /**
     * The revision a usable proof vouches for, or undefined when the proof is
     * unknown, belongs to another peer or ref, or has expired. A proof stays
     * reusable until it expires: one parent read feeds several child kinds and
     * further pages without re-reading the parent.
     */
    lookup(proof, peerId, ref) {
        const entry = this.entries.get(proof);
        if (entry === undefined)
            return undefined;
        if (entry.peer !== peerId || entry.ref !== ref)
            return undefined;
        if (entry.expiresAt <= this.now()) {
            this.entries.delete(proof);
            return undefined;
        }
        return { revision: entry.revision };
    }
    clearPeer(peerId) {
        this.watched.delete(peerId);
        for (const [proof, entry] of this.entries)
            if (entry.peer === peerId)
                this.entries.delete(proof);
    }
    clear() {
        this.entries.clear();
        this.watched.clear();
    }
    get size() {
        return this.entries.size;
    }
    prune() {
        const now = this.now();
        for (const [proof, entry] of this.entries)
            if (entry.expiresAt <= now)
                this.entries.delete(proof);
    }
    watch(peer) {
        if (this.watched.has(peer.id))
            return;
        this.watched.add(peer.id);
        if (peer.signal.aborted) {
            this.clearPeer(peer.id);
            return;
        }
        peer.signal.addEventListener('abort', () => this.clearPeer(peer.id), { once: true });
    }
}
//# sourceMappingURL=parent-proofs.js.map