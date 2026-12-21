import { expect, it, vi } from 'vitest'
import { createParsedTranslationJobs } from '../../../src/client/components/library/parsed-translation-jobs.ts'

it('settles in-flight jobs as cancelled on teardown without a late failure notice', async () => {
  let signal: AbortSignal | undefined
  let settled = 0
  let updates = 0
  const jobs = createParsedTranslationJobs()
  const stop = jobs.subscribe(() => (updates += 1))
  jobs.start({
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
  jobs.dispose()
  const notified = updates
  await vi.waitFor(() => {
    expect(signal?.aborted).toBe(true)
    expect(jobs.getSnapshot()).toEqual([])
  })
  expect(settled).toBe(0)
  // The abort rejection handler must see `cancelled`, not `running`, so it
  // does not publish a `failed` record after the registry was cleared.
  expect(updates).toBe(notified)
  stop()
})
