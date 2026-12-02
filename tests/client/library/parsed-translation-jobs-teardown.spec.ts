import { expect, it } from 'vitest'
import {
  clearParsedTranslationJobs,
  parsedTranslationJobSnapshot,
  startParsedTranslationJob,
  subscribeParsedTranslationJobs,
} from '../../../src/client/components/library/parsed-translation-jobs.ts'

it('settles in-flight jobs as cancelled on teardown without a late failure notice', async () => {
  let signal: AbortSignal | undefined
  let settled = 0
  let updates = 0
  const stop = subscribeParsedTranslationJobs(() => (updates += 1))
  startParsedTranslationJob({
    sessionId: 'session',
    artifactId: 'paper',
    fingerprint: 'version',
    target: 'en',
    engine: 'model',
    title: 'Paper',
    onSettled: () => (settled += 1),
    run: (runSignal) =>
      new Promise<never>((_resolve, reject) => {
        signal = runSignal
        runSignal.addEventListener('abort', () => reject(runSignal.reason), { once: true })
      }),
  })
  clearParsedTranslationJobs()
  const notified = updates
  await Promise.resolve()
  await new Promise((resolve) => setTimeout(resolve, 0))
  expect(signal?.aborted).toBe(true)
  expect(parsedTranslationJobSnapshot()).toEqual([])
  expect(settled).toBe(0)
  // The abort rejection handler must see `cancelled`, not `running`, so it
  // does not publish a `failed` record after the registry was cleared.
  expect(updates).toBe(notified)
  stop()
})
