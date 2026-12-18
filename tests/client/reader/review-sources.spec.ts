// @vitest-environment jsdom
/** The quote-review hook resolver keeps per-session sources stable and bounded. */
import { createSnapshotStore } from '@deepseek-ai/dsh-client-store'
import type { SessionId } from '@deepseek-ai/dsh-session/types'
import { expect, it } from 'vitest'
import { READER_REVIEW_SESSIONS } from '../../../src/client/reader/ReaderQuote.tsx'
import type { ReaderReviewSource } from '../../../src/client/reader/ReaderQuote.tsx'
import { reviewSourcesOf } from '../../../src/client/reader/register.ts'

const session = (index: number): SessionId => `review-session-${index}` as SessionId

const quote = (excerpt: string): ReaderReviewSource => ({
  provenance: {
    attachmentRef: 'zotero://user/0/attachment/ABCD1234?server=instance-a',
    libraryRef: 'zotero://user/0/',
    fingerprint: 'copy-1',
    title: 'Paper',
  },
  label: 'p. 1',
  excerpt,
})

const newStore = () =>
  createSnapshotStore<ReadonlyMap<SessionId, readonly ReaderReviewSource[]>>(new Map())

it('returns a stable source per session and reads its live review entries', () => {
  const store = newStore()
  const resolve = reviewSourcesOf(store)
  const id = session(0)
  const first = resolve(String(id))
  expect(first).toBeDefined()
  expect(resolve(String(id))).toBe(first)
  expect(first?.getSnapshot()).toEqual([])

  const entry = quote('Quote')
  store.set(new Map([[id, [entry]]]))
  expect(first?.getSnapshot()).toEqual([entry])
})

it('bounds cached sources to the review session limit and evicts the least recently resolved key', () => {
  const store = newStore()
  const resolve = reviewSourcesOf(store)
  const sessions = Array.from({ length: READER_REVIEW_SESSIONS + 1 }, (_, index) => session(index))
  const refs = sessions.slice(0, READER_REVIEW_SESSIONS).map((id) => resolve(String(id)))
  expect(new Set(refs).size).toBe(READER_REVIEW_SESSIONS)

  // Refresh session 0 so session 1 becomes the least recently resolved key.
  expect(resolve(String(sessions[0]))).toBe(refs[0])
  const newest = resolve(String(sessions[READER_REVIEW_SESSIONS]))
  expect(resolve(String(sessions[0]))).toBe(refs[0])
  expect(resolve(String(sessions[2]))).toBe(refs[2])
  expect(resolve(String(sessions[1]))).not.toBe(refs[1])

  const entry = quote('Kept')
  store.set(new Map([[sessions[1]!, [entry]]]))
  expect(resolve(String(sessions[1]))?.getSnapshot()).toEqual([entry])
  expect(resolve(String(sessions[READER_REVIEW_SESSIONS]))).toBe(newest)
})
