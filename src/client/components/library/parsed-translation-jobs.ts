import { saveParsedTranslation } from './parsed-translation-storage.ts'
import type { ParsedTranslationPersistenceResult } from './parsed-translation-storage.ts'
import type { MarkdownTranslationSegment } from '../../parsed-translation.ts'
import type { ReaderTranslationEngine } from '../../../reader/config.ts'
import { ZOTERO_READER_TRANSLATION_LANGUAGES } from '../../../constants.ts'
import { randomUUID } from '@deepseek-ai/dsh-util-crypto'

type ParsedTranslationTarget = (typeof ZOTERO_READER_TRANSLATION_LANGUAGES)[number]

/**
 * One whole-document translation running outside a parsed-document tab.
 * Browser and model translations both live here so closing the tab only
 * detaches its view; the translator keeps going and stores its result.
 * @module dsh-zotero/client/components/library/parsed-translation-jobs
 */
export type ParsedTranslationJobStatus = 'running' | 'completed' | 'failed' | 'cancelled'

export interface ParsedTranslationJobResult {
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

interface ParsedTranslationJobRegistry {
  jobs: Map<string, JobRecord>
  listeners: Set<() => void>
  sequence: number
  snapshot: readonly ParsedTranslationJobView[]
  snapshotDirty: boolean
}

/**
 * The parsed-document and parsed-manager surfaces load as separate chunks.
 * Keeping the registry on globalThis makes them share one job map instead of
 * each chunk owning a private module instance.
 */
const registryKey = '__dshZoteroParsedTranslationJobs'
const host = globalThis as typeof globalThis & {
  [registryKey]?: ParsedTranslationJobRegistry
}
const registry: ParsedTranslationJobRegistry = (host[registryKey] ??= {
  jobs: new Map(),
  listeners: new Set(),
  sequence: 0,
  snapshot: [],
  snapshotDirty: true,
})
const MAX_SETTLED_JOBS = 12

function notify() {
  registry.snapshotDirty = true
  for (const listener of registry.listeners) listener()
}

function copy(job: JobRecord): ParsedTranslationJobView {
  const { abort: _abort, ...view } = job
  return { ...view }
}

function keyOf(artifactId: string, fingerprint: string | undefined) {
  return `${artifactId}:${fingerprint ?? ''}`
}

function prune() {
  const settled = Array.from(registry.jobs.values())
    .filter((job) => job.status !== 'running')
    .sort((left, right) => (right.finishedAt ?? 0) - (left.finishedAt ?? 0))
  for (const job of settled.slice(MAX_SETTLED_JOBS)) registry.jobs.delete(job.id)
}

export function subscribeParsedTranslationJobs(listener: () => void): () => void {
  registry.listeners.add(listener)
  return () => registry.listeners.delete(listener)
}

export function parsedTranslationJobSnapshot(): readonly ParsedTranslationJobView[] {
  if (registry.snapshotDirty) {
    registry.snapshot = Array.from(registry.jobs.values())
      .sort((left, right) => right.startedAt - left.startedAt)
      .map(copy)
    registry.snapshotDirty = false
  }
  return registry.snapshot
}

/** The running job wins; otherwise the newest settled result for this document. */
export function findParsedTranslationJob(
  artifactId: string,
  fingerprint?: string,
  revision?: string,
): ParsedTranslationJobView | undefined {
  let newest: JobRecord | undefined
  for (const job of registry.jobs.values()) {
    if (job.artifactId !== artifactId || (fingerprint ?? '') !== (job.fingerprint ?? '')) continue
    if (revision && job.revision !== revision) continue
    if (job.status === 'running') return copy(job)
    if (newest === undefined || job.startedAt > newest.startedAt) newest = job
  }
  return newest === undefined ? undefined : copy(newest)
}

export function startParsedTranslationJob(
  request: ParsedTranslationJobRequest,
): ParsedTranslationJobView {
  const key = keyOf(request.artifactId, request.fingerprint)
  for (const job of registry.jobs.values())
    if (job.status === 'running' && keyOf(job.artifactId, job.fingerprint) === key)
      cancelParsedTranslationJob(job.id)
  const abort = new AbortController()
  const record: JobRecord = {
    id: `translation-${Date.now()}-${(registry.sequence += 1)}`,
    revision: randomUUID(),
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
  notify()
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
      Object.assign(record, {
        status: 'completed',
        result,
        done: record.total,
        finishedAt: Date.now(),
      })
      notify()
      void saveParsedTranslation({
        artifactId: record.artifactId,
        ...(record.fingerprint === undefined ? {} : { fingerprint: record.fingerprint }),
        target: record.target,
        engine: record.engine,
        revision: record.revision,
        text: result.text,
        segments: result.segments,
      })
        .catch((): ParsedTranslationPersistenceResult => 'unavailable')
        .then((persisted) => {
          Object.assign(record, { persisted })
          prune()
          notify()
          request.onSettled?.('completed')
        })
    },
    () => {
      if (record.status !== 'running') return
      Object.assign(record, { status: 'failed', finishedAt: Date.now() })
      prune()
      notify()
      request.onSettled?.('failed')
    },
  )
  return copy(record)
}

export function cancelParsedTranslationJob(id: string): void {
  const job = registry.jobs.get(id)
  if (job === undefined || job.status !== 'running') return
  job.abort.abort()
  Object.assign(job, { status: 'cancelled', finishedAt: Date.now() })
  notify()
}

export function cancelParsedTranslationForDocument(artifactId: string, fingerprint?: string): void {
  for (const job of registry.jobs.values())
    if (
      job.status === 'running' &&
      job.artifactId === artifactId &&
      (job.fingerprint ?? '') === (fingerprint ?? '')
    )
      cancelParsedTranslationJob(job.id)
}

/** Drop detached jobs when their document is discarded or a test ends. */
export function clearParsedTranslationJobs(): void {
  for (const job of registry.jobs.values()) {
    if (job.status !== 'running') continue
    // Mark cancelled before abort so the rejection handler cannot mark a
    // cleared job as failed.
    Object.assign(job, { status: 'cancelled', finishedAt: Date.now() })
    job.abort.abort()
  }
  registry.jobs.clear()
  notify()
}
