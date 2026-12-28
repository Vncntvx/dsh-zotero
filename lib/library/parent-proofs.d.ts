/**
 * Short-lived, peer-scoped proofs that a parent read was current when it was
 * minted. A child page may skip the parent existence check only while its
 * proof belongs to the same peer and ref, has not expired, and no library
 * change touched the parent since the read.
 */
/** The Peer fields a proof binds to. */
export interface ParentProofPeer {
    readonly id: string;
    /** Aborted once the Peer is disposed. */
    readonly signal: AbortSignal;
}
/** How long a proof stays usable before the caller must re-read its parent. */
export declare const PARENT_PROOF_TTL_MS: number;
/** The most proofs one service keeps before evicting the oldest. */
export declare const PARENT_PROOF_LIMIT = 256;
export declare class ParentProofs {
    private readonly now;
    private readonly ttlMs;
    private readonly limit;
    private readonly entries;
    private readonly watched;
    constructor(now?: () => number, ttlMs?: number, limit?: number);
    mint(peer: ParentProofPeer, ref: string, revision: number): string;
    /**
     * The revision a usable proof vouches for, or undefined when the proof is
     * unknown, belongs to another peer or ref, or has expired. A proof stays
     * reusable until it expires: one parent read feeds several child kinds and
     * further pages without re-reading the parent.
     */
    lookup(proof: string, peerId: string, ref: string): {
        readonly revision: number;
    } | undefined;
    clearPeer(peerId: string): void;
    clear(): void;
    get size(): number;
    private prune;
    private watch;
}
//# sourceMappingURL=parent-proofs.d.ts.map