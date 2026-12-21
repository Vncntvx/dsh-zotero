import { randomUUID } from 'node:crypto'

/**
 * Short-lived, peer-scoped proofs that a parent read was current when it was
 * minted. A child page may skip the parent existence check only while its
 * proof belongs to the same peer and ref, has not expired, and no library
 * change touched the parent since the read.
 */

/** The Peer fields a proof binds to. */
export interface ParentProofPeer {
  readonly id: string
  /** Aborted once the Peer is disposed. */
  readonly signal: AbortSignal
}

interface Entry {
  readonly ref: string
  readonly peer: string
  readonly revision: number
  readonly expiresAt: number
}

/** How long a proof stays usable before the caller must re-read its parent. */
export const PARENT_PROOF_TTL_MS = 5 * 60_000
/** The most proofs one service keeps before evicting the oldest. */
export const PARENT_PROOF_LIMIT = 256

export class ParentProofs {
  private readonly entries = new Map<string, Entry>()
  private readonly watched = new Set<string>()

  constructor(
    private readonly now: () => number = Date.now,
    private readonly ttlMs: number = PARENT_PROOF_TTL_MS,
    private readonly limit: number = PARENT_PROOF_LIMIT,
  ) {}

  mint(peer: ParentProofPeer, ref: string, revision: number): string {
    this.watch(peer)
    this.prune()
    const proof = randomUUID()
    this.entries.set(proof, {
      ref,
      peer: peer.id,
      revision,
      expiresAt: this.now() + this.ttlMs,
    })
    while (this.entries.size > this.limit) {
      const oldest = this.entries.keys().next().value
      if (oldest === undefined) break
      this.entries.delete(oldest)
    }
    return proof
  }

  /**
   * The revision a usable proof vouches for, or undefined when the proof is
   * unknown, belongs to another peer or ref, or has expired. A proof stays
   * reusable until it expires: one parent read feeds several child kinds and
   * further pages without re-reading the parent.
   */
  lookup(proof: string, peerId: string, ref: string): { readonly revision: number } | undefined {
    const entry = this.entries.get(proof)
    if (entry === undefined) return undefined
    if (entry.peer !== peerId || entry.ref !== ref) return undefined
    if (entry.expiresAt <= this.now()) {
      this.entries.delete(proof)
      return undefined
    }
    return { revision: entry.revision }
  }

  clearPeer(peerId: string): void {
    this.watched.delete(peerId)
    for (const [proof, entry] of this.entries) if (entry.peer === peerId) this.entries.delete(proof)
  }

  clear(): void {
    this.entries.clear()
    this.watched.clear()
  }

  get size(): number {
    return this.entries.size
  }

  private prune(): void {
    const now = this.now()
    for (const [proof, entry] of this.entries)
      if (entry.expiresAt <= now) this.entries.delete(proof)
  }

  private watch(peer: ParentProofPeer): void {
    if (this.watched.has(peer.id)) return
    this.watched.add(peer.id)
    if (peer.signal.aborted) {
      this.clearPeer(peer.id)
      return
    }
    peer.signal.addEventListener('abort', () => this.clearPeer(peer.id), { once: true })
  }
}
