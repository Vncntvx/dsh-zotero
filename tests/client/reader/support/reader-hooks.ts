import { useSyncExternalStore } from 'react'
import { createSnapshotStore, type SnapshotStore } from '@deepseek-ai/dsh-client-store'
import type { SessionId } from '@deepseek-ai/dsh-session/types'
import {
  EMPTY_REVIEW_SOURCES,
  updateReviewMap,
  type ReaderReviewSource,
} from '../../../../src/client/reader/ReaderQuote.tsx'
import type { HistoryEntry } from '../../../../src/client/reader/reading-history.ts'

/** A source that never carries a value; the keyed hook falls back to it. */
const absentSource = {
  getSnapshot: () => undefined,
  subscribe: () => () => {},
}

/** The published visits of one store, read the way the slot root reads them. */
export function useVisitsSnapshot(
  store: Pick<SnapshotStore<readonly HistoryEntry[]>, 'subscribe' | 'getSnapshot'>,
): readonly HistoryEntry[] {
  return useSyncExternalStore(store.subscribe, store.getSnapshot)
}

/**
 * A selector hook over a snapshot store, shaped like the one the slot
 * renderer binds for a `hooks` compartment member.
 */
export function selectorHook<T>(store: Pick<SnapshotStore<T>, 'subscribe' | 'getSnapshot'>) {
  return <S>(sel: (value: T) => S): S => {
    const snapshot = useSyncExternalStore(store.subscribe, store.getSnapshot)
    return sel(snapshot)
  }
}

/**
 * A keyed selector hook over a source family, shaped like the one the slot
 * renderer binds for a `keyedHooks` compartment member.
 */
export function keyedSelectorHook<T>(
  resolve: (key: string) => Pick<SnapshotStore<T>, 'subscribe' | 'getSnapshot'> | undefined,
) {
  return <S>(key: string, sel?: (value: T | undefined) => S): S => {
    const source = resolve(key) ?? absentSource
    const snapshot = useSyncExternalStore(source.subscribe, source.getSnapshot)
    return (sel ?? ((value: T | undefined) => value as S))(snapshot)
  }
}

export interface ReviewFixture {
  readonly store: SnapshotStore<ReadonlyMap<SessionId, readonly ReaderReviewSource[]>>
  readonly addReview: (
    sessionId: SessionId,
    change: (entries: readonly ReaderReviewSource[]) => readonly ReaderReviewSource[],
  ) => void
}

export function reviewFixture(
  initial: ReadonlyMap<SessionId, readonly ReaderReviewSource[]> = new Map(),
): ReviewFixture {
  const store = createSnapshotStore<ReadonlyMap<SessionId, readonly ReaderReviewSource[]>>(initial)
  const addReview = (
    sessionId: SessionId,
    change: (entries: readonly ReaderReviewSource[]) => readonly ReaderReviewSource[],
  ) => {
    store.set(updateReviewMap(store.getSnapshot(), sessionId, change))
  }
  return { store, addReview }
}

/**
 * The review sources of one session, read the way the slot root reads them
 * through the bound keyed hook.
 */
export function useReviews(
  review: ReviewFixture,
  sessionId: SessionId,
): readonly ReaderReviewSource[] {
  const snapshot = useSyncExternalStore(review.store.subscribe, review.store.getSnapshot)
  return snapshot.get(sessionId) ?? EMPTY_REVIEW_SOURCES
}
