import { saveParsedTranslation } from './parsed-translation-storage.ts'
import { createIndexedDbPersistence } from './parsed-translation-indexeddb.ts'
import type { ParsedTranslationPersistenceResult } from './parsed-translation-storage.ts'
import type { MarkdownTranslationSegment } from '../../parsed-translation.ts'
import type { ReaderTranslationEngine } from '../../../contract.ts'
import { ZOTERO_READER_TRANSLATION_LANGUAGES } from '../../../constants.ts'
import { randomUUID } from '@deepseek-ai/dsh-util-crypto'
import { notifySubscribers } from '@deepseek-ai/dsh-client-store'

type ParsedTranslationTarget = (typeof ZOTERO_READER_TRANSLATION_LANGUAGES)[number]

/**
 * One whole-document translation running outside a parsed-document tab.
 * Browser and model translations both live here so closing the tab only
 * detaches its view; the translator keeps going and stores its result.
 */
type ParsedTranslationJobStatus = 'running' | 'completed' | 'failed' | 'cancelled'

interface ParsedTranslationJobResult {
  readonly text: string
  readonly segments: readonly MarkdownTranslationSegment[]
}

export interface ParsedTranslationJobView {
  readonly id: string
  readonly revision: string
  readonly sessionId: string
  readonly artifactId: string
  readonly fingerprint?: string
  readonly target: ParsedTranslationTarget
  readonly engine: ReaderTranslationEngine
  readonly title: string
  readonly status: ParsedTranslationJobStatus
  readonly done: number
  readonly total: number
  readonly download?: number
  readonly startedAt: number
  readonly finishedAt?: number
  readonly result?: ParsedTranslationJobResult
  /** Set once the completed result's save attempt settled. */
  readonly persisted?: ParsedTranslationPersistenceResult
}

interface JobRecord extends Omit<ParsedTranslationJobView, 'result'> {
  readonly abort: AbortController
  result?: ParsedTranslationJobResult
}
export interface ParsedTranslationJobRequest {
  readonly sessionId: string
  readonly artifactId: string
  readonly fingerprint?: string
  readonly target: ParsedTranslationTarget
  readonly engine: ReaderTranslationEngine
  readonly title: string
  readonly run: (
    signal: AbortSignal,
    update: {
      progress(done: number, total: number): void
      download(percent: number | undefined): void
    },
  ) => Promise<ParsedTranslationJobResult>
  /** Called after the result is stored, even when no view is attached. */
  readonly onSettled?: (status: 'completed' | 'failed') => void
}

const MAX_SETTLED_JOBS = 12

export type ParsedTranslationJobs = ReturnType<typeof createParsedTranslationJobs>

export function createParsedTranslationJobs(
  watchAccess?: (job: ParsedTranslationJobRequest, invalidate: () => void) => () => void,
) {
  const registry = {
    jobs: new Map<string, JobRecord>(),
    listeners: new Set<() => void>(),
    snapshot: [] as readonly ParsedTranslationJobView[],
    snapshotDirty: true,
  }
  const access = new Map<string, () => void>()
  const persistence = createIndexedDbPersistence()
  let disposed = false

  function notify() {
    registry.snapshotDirty = true
    notifySubscribers(registry.listeners, '[zotero-parsed-translation-jobs]')
  }

  function copy(job: JobRecord): ParsedTranslationJobView {
    const { abort: _abort, ...view } = job
    return { ...view }
  }

  function sameDocument(
    job: ParsedTranslationJobView,
    sessionId: string,
    artifactId: string,
    fingerprint: string | undefined,
  ) {
    return (
      job.sessionId === sessionId &&
      job.artifactId === artifactId &&
      (job.fingerprint ?? '') === (fingerprint ?? '')
    )
  }

  function prune() {
    const settled = Array.from(registry.jobs.values())
      .filter((job) => job.status !== 'running')
      .reverse()
      .sort((left, right) => (right.finishedAt ?? 0) - (left.finishedAt ?? 0))
    for (const job of settled.slice(MAX_SETTLED_JOBS)) registry.jobs.delete(job.id)
  }

  function subscribe(listener: () => void): () => void {
    registry.listeners.add(listener)
    return () => registry.listeners.delete(listener)
  }

  function getSnapshot(): readonly ParsedTranslationJobView[] {
    if (registry.snapshotDirty) {
      registry.snapshot = Array.from(registry.jobs.values())
        .reverse()
        .sort((left, right) => right.startedAt - left.startedAt)
        .map(copy)
      registry.snapshotDirty = false
    }
    return registry.snapshot
  }

  /** The running job wins; otherwise the newest settled result for this document. */
  function find(
    sessionId: string,
    artifactId: string,
    fingerprint?: string,
    revision?: string,
  ): ParsedTranslationJobView | undefined {
    let newest: JobRecord | undefined
    for (const job of registry.jobs.values()) {
      if (!sameDocument(job, sessionId, artifactId, fingerprint)) continue
      if (revision && job.revision !== revision) continue
      if (job.status === 'running') return copy(job)
      if (newest === undefined || job.startedAt >= newest.startedAt) newest = job
    }
    return newest === undefined ? undefined : copy(newest)
  }

  function start(request: ParsedTranslationJobRequest): ParsedTranslationJobView {
    if (disposed) throw new Error('The parsed translation service is closed.')
    for (const job of registry.jobs.values())
      if (
        job.status === 'running' &&
        sameDocument(job, request.sessionId, request.artifactId, request.fingerprint)
      )
        stop(job)
    const abort = new AbortController()
    const revision = randomUUID()
    const record: JobRecord = {
      id: `translation-${revision}`,
      revision,
      sessionId: request.sessionId,
      artifactId: request.artifactId,
      ...(request.fingerprint === undefined ? {} : { fingerprint: request.fingerprint }),
      target: request.target,
      engine: request.engine,
      title: request.title,
      status: 'running',
      done: 0,
      total: 0,
      startedAt: Date.now(),
      abort,
    }
    registry.jobs.set(record.id, record)
    prune()
    const release = watchAccess?.(request, () => retire((job) => job === record))
    if (release !== undefined) {
      if (record.status === 'running') access.set(record.id, release)
      else release()
    }
    notify()
    if (record.status !== 'running') return copy(record)
    const update = {
      progress(done: number, total: number) {
        if (record.status !== 'running') return
        Object.assign(record, { done, total })
        notify()
      },
      download(percent: number | undefined) {
        if (record.status !== 'running') return
        Object.assign(record, { download: percent })
        notify()
      },
    }
    let running: Promise<ParsedTranslationJobResult>
    try {
      // Called synchronously so a browser translator can use the click's user gesture.
      running = request.run(abort.signal, update)
    } catch {
      running = Promise.reject(new Error('The translation runner failed to start.'))
    }
    void running.then(
      (result) => {
        if (record.status !== 'running') return
        releaseAccess(record.id)
        Object.assign(record, {
          status: 'completed',
          result,
          done: record.total,
          finishedAt: Date.now(),
        })
        notify()
        void saveParsedTranslation(
          {
            artifactId: record.artifactId,
            ...(record.fingerprint === undefined ? {} : { fingerprint: record.fingerprint }),
            target: record.target,
            engine: record.engine,
            revision: record.revision,
            text: result.text,
            segments: result.segments,
          },
          persistence,
        )
          .catch((): ParsedTranslationPersistenceResult => 'unavailable')
          .then((persisted) => {
            if (disposed || registry.jobs.get(record.id) !== record) return
            Object.assign(record, { persisted })
            prune()
            notify()
            request.onSettled?.('completed')
          })
      },
      () => {
        if (record.status !== 'running') return
        releaseAccess(record.id)
        Object.assign(record, { status: 'failed', finishedAt: Date.now() })
        prune()
        notify()
        request.onSettled?.('failed')
      },
    )
    return copy(record)
  }

  function releaseAccess(id: string): void {
    const release = access.get(id)
    access.delete(id)
    release?.()
  }

  function stop(job: JobRecord): void {
    Object.assign(job, { status: 'cancelled', finishedAt: Date.now() })
    releaseAccess(job.id)
    job.abort.abort()
  }

  function cancel(sessionId: string, id: string): boolean {
    const job = registry.jobs.get(id)
    if (job?.sessionId !== sessionId || job.status !== 'running') return false
    stop(job)
    prune()
    notify()
    return true
  }

  function cancelDocument(sessionId: string, artifactId: string, fingerprint?: string): void {
    for (const job of registry.jobs.values())
      if (sameDocument(job, sessionId, artifactId, fingerprint)) cancel(sessionId, job.id)
  }

  function retire(matches: (job: ParsedTranslationJobView) => boolean): void {
    let changed = false
    for (const job of registry.jobs.values()) {
      if (!matches(job)) continue
      registry.jobs.delete(job.id)
      if (job.status === 'running') stop(job)
      changed = true
    }
    if (changed) notify()
  }

  function dispose(): void {
    disposed = true
    retire(() => true)
    registry.listeners.clear()
  }

  return { subscribe, getSnapshot, find, start, cancel, cancelDocument, retire, dispose }
}
