// @vitest-environment jsdom
import 'fake-indexeddb/auto'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { createParsedTranslationJobs } from '../../../src/client/components/library/parsed-translation-jobs.ts'
import { loadParsedTranslation } from '../../../src/client/components/library/parsed-translation-storage.ts'
import { createIndexedDbPersistence } from '../../../src/client/components/library/parsed-translation-indexeddb.ts'

let jobs: ReturnType<typeof createParsedTranslationJobs>
beforeEach(() => {
  jobs = createParsedTranslationJobs()
})
const startParsedTranslationJob: typeof jobs.start = (request) => jobs.start(request)
const findParsedTranslationJob = (artifactId: string, fingerprint?: string, revision?: string) =>
  jobs.find('session', artifactId, fingerprint, revision)
const cancelParsedTranslationForDocument = (artifactId: string, fingerprint?: string) =>
  jobs.cancelDocument('session', artifactId, fingerprint)
const cancelParsedTranslationJob = (id: string) => jobs.cancel('session', id)
const parsedTranslationJobSnapshot = () => jobs.getSnapshot()
const subscribeParsedTranslationJobs = (listener: () => void) => jobs.subscribe(listener)

afterEach(() => {
  jobs.dispose()
  window.localStorage.clear()
})

it('keeps active translations and stop commands scoped to their originating session', () => {
  const run = vi.fn((_signal: AbortSignal) => new Promise<never>(() => {}))
  const request = {
    artifactId: 'paper',
    title: 'Paper',
    fingerprint: 'version',
    target: 'en',
    engine: 'browser',
    run,
  } as const
  const a = jobs.start({ ...request, sessionId: 'a' })
  const b = jobs.start({ ...request, sessionId: 'b' })
  expect(jobs.find('a', 'paper', 'version')?.id).toBe(a.id)
  expect(jobs.find('b', 'paper', 'version')?.id).toBe(b.id)
  expect(jobs.cancel('b', a.id)).toBe(false)
  expect(run.mock.calls[0]?.[0].aborted).toBe(false)
  expect(jobs.cancel('a', a.id)).toBe(true)
  expect(run.mock.calls[0]?.[0].aborted).toBe(true)
  expect(run.mock.calls[1]?.[0].aborted).toBe(false)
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
  const saved = await loadParsedTranslation(
    {
      artifactId: 'paper',
      fingerprint: 'version',
      target: 'en',
    },
    createIndexedDbPersistence(),
  )
  expect(saved.kind === 'saved' ? saved.translation.text : undefined).toBe('Translated')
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

it('replaces a running job for the same document version and leaves other versions alone', () => {
  let firstSignal: AbortSignal | undefined
  const first = startParsedTranslationJob({
    sessionId: 'session',
    artifactId: 'paper',
    fingerprint: 'version',
    target: 'en',
    engine: 'model',
    title: 'Paper',
    run: (signal) => {
      firstSignal = signal
      return new Promise(() => {})
    },
  })
  const other = startParsedTranslationJob({
    sessionId: 'session',
    artifactId: 'paper',
    fingerprint: 'other',
    target: 'en',
    engine: 'model',
    title: 'Paper',
    run: () => new Promise(() => {}),
  })
  const second = startParsedTranslationJob({
    sessionId: 'session',
    artifactId: 'paper',
    fingerprint: 'version',
    target: 'zh',
    engine: 'browser',
    title: 'Paper',
    run: () => new Promise(() => {}),
  })

  expect(firstSignal?.aborted).toBe(true)
  expect(findParsedTranslationJob('paper', 'version')).toMatchObject({
    id: second.id,
    target: 'zh',
  })
  expect(findParsedTranslationJob('paper', 'other')?.id).toBe(other.id)
  expect(findParsedTranslationJob('paper', 'version')?.id).not.toBe(first.id)
})

it('selects a job by artifact version and revision', () => {
  const first = startParsedTranslationJob({
    sessionId: 'session',
    artifactId: 'paper',
    fingerprint: 'version',
    target: 'en',
    engine: 'model',
    title: 'Paper',
    run: () => new Promise(() => {}),
  })
  const second = startParsedTranslationJob({
    sessionId: 'session',
    artifactId: 'paper',
    fingerprint: 'version',
    target: 'zh',
    engine: 'model',
    title: 'Paper',
    run: () => new Promise(() => {}),
  })

  expect(findParsedTranslationJob('paper', 'version', first.revision)?.id).toBe(first.id)
  expect(findParsedTranslationJob('paper', 'version', second.revision)?.id).toBe(second.id)
  expect(findParsedTranslationJob('paper', 'missing', first.revision)).toBeUndefined()
})

it('ignores progress, downloads and results that arrive after cancellation', async () => {
  let resolve!: (result: { text: string; segments: [] }) => void
  let update!: {
    progress(done: number, total: number): void
    download(percent: number | undefined): void
  }
  const settled = vi.fn()
  const job = startParsedTranslationJob({
    sessionId: 'session',
    artifactId: 'paper',
    fingerprint: 'version',
    target: 'en',
    engine: 'model',
    title: 'Paper',
    onSettled: settled,
    run: (_signal, next) => {
      update = next
      return new Promise((done) => {
        resolve = done
      })
    },
  })
  cancelParsedTranslationJob(job.id)
  update.progress(2, 4)
  update.download(80)
  resolve({ text: 'Late', segments: [] })
  await vi.waitFor(() =>
    expect(findParsedTranslationJob('paper', 'version')).toMatchObject({
      status: 'cancelled',
      done: 0,
      total: 0,
    }),
  )
  expect(findParsedTranslationJob('paper', 'version')?.download).toBeUndefined()
  expect(settled).not.toHaveBeenCalled()
})

it('records a runner that throws before returning a promise as failed', async () => {
  const settled = vi.fn()
  startParsedTranslationJob({
    sessionId: 'session',
    artifactId: 'paper',
    fingerprint: 'version',
    target: 'en',
    engine: 'model',
    title: 'Paper',
    onSettled: settled,
    run: () => {
      throw new Error('The browser translator could not start.')
    },
  })
  await expect.poll(() => findParsedTranslationJob('paper', 'version')?.status).toBe('failed')
  expect(settled).toHaveBeenCalledExactlyOnceWith('failed')
  expect(findParsedTranslationJob('paper', 'version')?.persisted).toBeUndefined()
})

it('cancels only the running job that matches the document version', () => {
  const first = startParsedTranslationJob({
    sessionId: 'session',
    artifactId: 'paper',
    fingerprint: 'version',
    target: 'en',
    engine: 'model',
    title: 'Paper',
    run: () => new Promise(() => {}),
  })
  const second = startParsedTranslationJob({
    sessionId: 'session',
    artifactId: 'paper',
    fingerprint: 'other',
    target: 'en',
    engine: 'model',
    title: 'Paper',
    run: () => new Promise(() => {}),
  })

  cancelParsedTranslationForDocument('paper', 'version')
  expect(findParsedTranslationJob('paper', 'version')?.status).toBe('cancelled')
  expect(findParsedTranslationJob('paper', 'other')?.status).toBe('running')
  cancelParsedTranslationForDocument('paper', 'missing')
  cancelParsedTranslationJob('translation-unknown')
  cancelParsedTranslationJob(first.id)
  cancelParsedTranslationJob(second.id)
  expect(findParsedTranslationJob('paper', 'other')?.status).toBe('cancelled')
})

it('keeps at most twelve settled jobs and orders the snapshot newest first', async () => {
  for (let index = 0; index < 13; index += 1)
    startParsedTranslationJob({
      sessionId: 'session',
      artifactId: `paper-${index}`,
      fingerprint: 'version',
      target: 'en',
      engine: 'model',
      title: 'Paper',
      run: async () => ({ text: `Translated ${index}`, segments: [] }),
    })
  await expect.poll(() => parsedTranslationJobSnapshot().length).toBe(12)
  const snapshot = parsedTranslationJobSnapshot()
  expect(snapshot).toHaveLength(12)
  expect(snapshot[0]!.startedAt).toBeGreaterThanOrEqual(snapshot.at(-1)!.startedAt)
})

it('finds no job for an unknown artifact or version', () => {
  startParsedTranslationJob({
    sessionId: 'session',
    artifactId: 'paper',
    fingerprint: undefined,
    target: 'en',
    engine: 'model',
    title: 'Paper',
    run: () => new Promise(() => {}),
  })
  expect(findParsedTranslationJob('other')).toBeUndefined()
  expect(findParsedTranslationJob('paper', 'version')).toBeUndefined()
  expect(findParsedTranslationJob('paper')).toBeDefined()
})

it('isolates throwing translation subscribers', () => {
  const errorLog = vi.spyOn(console, 'error').mockImplementation(() => {})
  try {
    jobs.subscribe(() => {
      throw new Error('translation subscriber boom')
    })
    const seen = vi.fn()
    jobs.subscribe(seen)
    jobs.start({
      sessionId: 's',
      artifactId: 'a',
      title: 'Paper',
      target: 'en',
      engine: 'browser',
      run: () => new Promise<never>(() => {}),
    })
    expect(seen).toHaveBeenCalled()
    expect(errorLog).toHaveBeenCalled()
  } finally {
    errorLog.mockRestore()
  }
})
