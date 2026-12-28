/**
 * The host-side event fold of the literature trail: a compact, JSON-only
 * record of the session's Zotero tool outcomes, consumed by the incremental
 * source projection.
 *
 * State holds arguments and presentation facts. Only exports and valid durable
 * receipts retain content blocks; other tool bodies already live in the
 * session event log. The incremental workspace index owns aggregation.
 */
import type { SessionEvent } from '@deepseek-ai/dsh-session/types';
import type { JsonValue } from '@deepseek-ai/dsh-util-values';
import { type ChunkedList } from '@deepseek-ai/dsh-chunked-list';
import type { SettledToolBlock, ToolBlockLike } from './block-types.js';
import { type ResearchBudget } from './research-budget.js';
/** One settled Zotero outcome as pure JSON. */
interface LedgerBlockFact {
    readonly callId: string;
    readonly seq: number;
    readonly callSeq?: number | undefined;
    readonly time: number;
    readonly location?: SettledToolBlock['location'];
    readonly name: string;
    readonly argsRaw: string;
    readonly callTime: number;
    readonly content: readonly JsonValue[];
    readonly isError: boolean;
    readonly error?: {
        readonly name: string;
        readonly code: string;
        readonly reason?: string;
    };
    readonly meta?: JsonValue;
    readonly tracked?: true;
}
/** One call whose result has not landed yet. */
interface LedgerPendingCall {
    readonly callId: string;
    readonly name: string;
    readonly argsRaw: string;
    readonly seq: number;
    readonly time: number;
}
/** The fold state: settled facts in transcript order plus unsettled calls. */
export interface SourceLedgerState {
    /**
     * Settled facts in transcript order, as the harness chunked list: an append
     * copies at most one 64-value chunk and shares every older one, and the
     * recursive zod schema validates checkpointed shapes (absent = empty).
     */
    readonly blockChunks?: ChunkedList<LedgerBlockFact> | undefined;
    readonly researchBudget?: ResearchBudget;
    readonly researchJobs?: Readonly<Record<string, {
        callId: string;
        owner: string;
        kind: string;
    }>>;
    readonly pending: Readonly<Record<string, LedgerPendingCall>>;
}
/** The projection state: the complete durable fold. */
export interface SourceLedgerProjectionState {
    readonly ledger: SourceLedgerState;
    readonly session?: {
        readonly id: string;
        readonly formatVersion: number;
        readonly inherited: number;
    };
}
export declare function emptyLedgerState(): SourceLedgerState;
type FactChunk = ChunkedList<LedgerBlockFact>;
/** Per-projection/caller cache for chunk counts and tracked-call sets. */
export interface EventLedgerCache {
    chunkCounts: WeakMap<FactChunk, number>;
    dispatchesByHead: WeakMap<FactChunk, Set<string>>;
}
export declare function createEventLedgerCache(): EventLedgerCache;
/** Get the fact count from the closest counted chunk, including after checkpoint restore. */
export declare function blockCountOf(state: SourceLedgerState, cache?: EventLedgerCache): number;
/** Return settled facts in transcript order for restoration and branch forks. */
export declare function factsOf(state: SourceLedgerState): readonly LedgerBlockFact[];
/** Return the fact a fold event appended when it settles a new outcome. */
export declare function appendedFactOf(previous: SourceLedgerState, next: SourceLedgerState): LedgerBlockFact | undefined;
/** Build the settled block a fact replays as. */
export declare function settledBlockOf(fact: LedgerBlockFact): SettledToolBlock;
/**
 * Fold one committed session event into the ledger.
 *
 * Unrelated events return the same state reference. Malformed payloads are
 * skipped rather than thrown: a throwing `apply` would fail every later read of
 * the Session's projections.
 * @param state - the current fold state.
 * @param event - the committed session event.
 * @returns the next state, or the same reference when nothing changed.
 */
export declare function foldLedgerEvent(state: SourceLedgerState, event: SessionEvent): SourceLedgerState;
export declare function foldLocatedLedgerEvent(state: SourceLedgerState, event: SessionEvent, location?: SettledToolBlock['location'], cache?: EventLedgerCache): SourceLedgerState;
/**
 * The calls still waiting for their result, as the running blocks the
 * workspace reducer counts as running operations. They always follow every
 * settled block: a call without a result has no transcript position yet.
 * @param state - the fold state.
 * @returns the running blocks, in first-seen order.
 */
export declare function pendingBlocksOf(state: SourceLedgerState): readonly ToolBlockLike[];
export {};
//# sourceMappingURL=event-ledger.d.ts.map