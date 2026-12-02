// @vitest-environment jsdom
import 'fake-indexeddb/auto'
import { afterEach, expect, it, vi } from 'vitest'
import {
  cancelParsedTranslationJob,
  clearParsedTranslationJobs,
  findParsedTranslationJob,
  parsedTranslationJobSnapshot,
  startParsedTranslationJob,
  subscribeParsedTranslationJobs,
} from '../../../src/client/components/library/parsed-translation-jobs.ts'
import { loadParsedTranslation } from '../../../src/client/components/library/parsed-translation-storage.ts'

afterEach(() => {
  clearParsedTranslationJobs()
  window.localStorage.clear()
})

it('keeps translating after its originating view is gone and stores the result', async () => {
  let resolve!: (result: { text: string; segments: [] }) => void
  const result = new Promise<{ text: string; segments: [] }>((done) => {
    resolve = done
  })
  let updates = 0
  const settled = vi.fn()
  const stop = subscribeParsedTranslationJobs(() => (updates += 1))
  startParsedTranslationJob({
    sessionId: 'session',
    artifactId: 'paper',
    fingerprint: 'version',
    target: 'en',
    engine: 'model',
    title: 'Paper',
    onSettled: settled,
    run: async (_signal, update) => {
      update.progress(1, 3)
      return result
    },
  })
  expect(findParsedTranslationJob('paper', 'version')?.status).toBe('running')
  expect(findParsedTranslationJob('paper', 'version')?.done).toBe(1)
  expect(updates).toBeGreaterThan(0)
  resolve({ text: 'Translated', segments: [] })
  await expect.poll(() => findParsedTranslationJob('paper', 'version')?.status).toBe('completed')
  await expect.poll(() => settled.mock.calls.length).toBe(1)
  expect(settled).toHaveBeenCalledExactlyOnceWith('completed')
  stop()
  expect(findParsedTranslationJob('paper', 'version')?.persisted).toBe('saved')
  expect(
    (await loadParsedTranslation({ artifactId: 'paper', fingerprint: 'version', target: 'en' }))
      ?.text,
  ).toBe('Translated')
})

it('marks a cancelled job instead of leaving it running', () => {
  let seen: AbortSignal | undefined
  const job = startParsedTranslationJob({
    sessionId: 'session',
    artifactId: 'paper',
    fingerprint: 'version',
    target: 'zh',
    engine: 'browser',
    title: 'Paper',
    run: (_signal, update) => {
      seen = _signal
      update.download(42)
      return new Promise(() => {})
    },
  })
  expect(findParsedTranslationJob('paper', 'version')?.download).toBe(42)
  cancelParsedTranslationJob(job.id)
  expect(seen?.aborted).toBe(true)
  expect(findParsedTranslationJob('paper', 'version')?.status).toBe('cancelled')
  expect(parsedTranslationJobSnapshot()).toHaveLength(1)
})
