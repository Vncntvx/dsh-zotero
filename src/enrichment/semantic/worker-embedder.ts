/** Hard model-open and inference deadlines terminate the entire owned WASM runtime. */
import { spawn } from 'node:child_process'
import { EventEmitter } from 'node:events'
import { getEnvironmentData } from 'node:worker_threads'
import { scrubbedEnvironment } from '../../environment.js'
import { asRecord } from '../../json.js'
import type { SemanticModelEntry } from '../../enrichment-model-catalog.js'
import type { Embedder } from './session.js'
import type { BundleSnapshot } from '../model-installation.js'
import { workerEntryUrl } from '../worker-bootstrap.js'
import { SemanticBundleFailure } from './bundle-failure.js'

export const SEMANTIC_OPEN_DEADLINE_MS = 180_000
export const SEMANTIC_RUN_DEADLINE_MS = 120_000
interface SemanticWorker {
  postMessage(message: object): void
  terminate(): Promise<unknown>
  on(event: 'message', listener: (message: unknown) => void): unknown
  on(event: 'error', listener: (error: unknown) => void): unknown
  on(event: 'exit', listener: (code: number | null) => void): unknown
  removeAllListeners(event?: string): unknown
}

export type SemanticWorkerFactory = (spec: SemanticModelEntry, dir: string) => SemanticWorker

const SEMANTIC_WORKER_BOOTSTRAP = '@deepseek-ai/dsh-app-boot/worker/profile-resolution-bootstrap'
const PROFILE_RESOLUTION_KEY = '@deepseek-ai/dsh-app-boot/profile-resolution'
const spawnSemanticWorker: SemanticWorkerFactory = (spec, dir) => {
  const entry = workerEntryUrl(new URL('./model-worker.js', import.meta.url))
  const bootstrap = import.meta.resolve(SEMANTIC_WORKER_BOOTSTRAP)
  const processEntry = workerEntryUrl(new URL('./model-process.js', import.meta.url))
  const child = spawn(
    process.execPath,
    ['--input-type=module', '--eval', `await import(${JSON.stringify(processEntry.href)})`],
    {
      env: scrubbedEnvironment(),
      serialization: 'advanced',
      stdio: ['ignore', 'ignore', 'inherit', 'ipc'],
    },
  )
  const events = new EventEmitter()
  let exited = false
  const completed = new Promise<void>((resolve) => {
    child.once('close', (code) => {
      exited = true
      resolve()
      events.emit('exit', code)
    })
  })
  const send = (message: object) => {
    child.send(message, (error) => {
      if (error !== null && !exited && events.listenerCount('error') > 0)
        events.emit('error', error)
    })
  }
  child.on('error', (error) => {
    if (events.listenerCount('error') > 0) events.emit('error', error)
  })
  child.on('message', (message) => events.emit('message', message))
  // Worker environment data is inherited by threads but not by Node processes.
  send({
    entry: entry.href,
    bootstrap,
    spec,
    dir,
    profile: getEnvironmentData(PROFILE_RESOLUTION_KEY),
  })
  return Object.assign(events, {
    postMessage: send,
    async terminate() {
      if (!exited) child.kill('SIGKILL')
      await completed
    },
  })
}

interface Pending {
  readonly resultType: 'result' | 'scores'
  readonly rows: number
  readonly columns: number
  readonly finish: (error: unknown, vectors?: (Float32Array | Float64Array)[]) => void
  readonly cleanup: () => void
}

export async function openWorkerEmbedder(
  spec: SemanticModelEntry,
  dir: string,
  factory: SemanticWorkerFactory = spawnSemanticWorker,
  signal?: AbortSignal,
): Promise<Embedder> {
  signal?.throwIfAborted()
  const worker = factory(spec, dir)
  const pending = new Map<number, Pending>()
  let nextId = 1,
    ready = false,
    closed = false
  let termination: Promise<void> | undefined
  let openResolve: (embedder: Embedder) => void = () => {}
  let openReject: (error: unknown) => void = () => {}
  const opening = new Promise<Embedder>((resolve, reject) => {
    openResolve = resolve
    openReject = reject
  })
  const stop = (
    reason: unknown = new Error('The semantic model worker has been terminated'),
  ): Promise<void> => {
    if (termination !== undefined) return termination
    closed = true
    signal?.removeEventListener('abort', abortOpening)
    clearTimeout(openTimer)
    const interrupted = [...pending.values()]
    for (const request of interrupted) request.cleanup()
    pending.clear()
    worker.removeAllListeners('message')
    termination = worker
      .terminate()
      .then(() => {})
      .finally(() => {
        worker.removeAllListeners()
        for (const request of interrupted) request.finish(reason)
      })
    return termination
  }
  const fail = (error: unknown): void => {
    // A serialized model switch can advance only after its predecessor has exited.
    void stop(error).then(
      () => openReject(error),
      () => openReject(error),
    )
  }
  const openTimer = setTimeout(
    () => fail(new Error('Semantic model opening exceeded its 180-second deadline')),
    SEMANTIC_OPEN_DEADLINE_MS,
  )
  const abortOpening = (): void => fail(signal!.reason)
  signal?.addEventListener('abort', abortOpening, { once: true })
  async function request<Row extends Float32Array | Float64Array>(
    payload: { op: 'embed' | 'score' },
    resultType: Pending['resultType'],
    rows: number,
    columns: number,
    signal?: AbortSignal,
  ): Promise<Row[]> {
    signal?.throwIfAborted()
    if (closed) throw new Error('The semantic model worker is unavailable')
    const id = nextId++
    return await new Promise<Row[]>((resolve, reject) => {
      let settled = false
      const finish: Pending['finish'] = (error, vectors) => {
        if (settled) return
        settled = true
        if (error !== undefined) reject(error)
        else resolve(vectors as Row[])
      }
      const abort = (): void => {
        finish(signal!.reason)
        try {
          worker.postMessage({ op: 'cancel', id })
        } catch (error) {
          fail(error)
        }
      }
      const timer = setTimeout(
        () => fail(new Error('Semantic inference exceeded its 120-second deadline')),
        SEMANTIC_RUN_DEADLINE_MS,
      )
      const cleanup = (): void => {
        clearTimeout(timer)
        signal?.removeEventListener('abort', abort)
      }
      pending.set(id, { resultType, rows, columns, finish, cleanup })
      signal?.addEventListener('abort', abort, { once: true })
      try {
        worker.postMessage({ ...payload, id })
      } catch (error) {
        pending.delete(id)
        cleanup()
        finish(error)
        fail(error)
      }
    })
  }
  const embedder: Embedder = {
    dimension: spec.dimension,
    get unavailable() {
      return closed
    },
    embed(texts, side, signal) {
      const payload = { op: 'embed' as const, texts: [...texts], side }
      return request<Float32Array>(payload, 'result', texts.length, spec.dimension, signal)
    },
    score(queries, documents, signal) {
      const payload = { op: 'score' as const, queries, documents }
      return request<Float64Array>(payload, 'scores', queries.length, documents.length, signal)
    },
    dispose: async () => await stop(),
  }
  worker.on('error', fail)
  worker.on('exit', (code) => {
    if (!closed) fail(new Error(`Semantic model worker exited unexpectedly (${code})`))
  })
  worker.on('message', (message: unknown) => {
    const row = asRecord(message)
    if (row?.type === 'ready' && !ready && row.dimension === spec.dimension) {
      ready = true
      signal?.removeEventListener('abort', abortOpening)
      clearTimeout(openTimer)
      openResolve(embedder)
      return
    }
    if (row?.type === 'fatal') {
      const message = typeof row.message === 'string' ? row.message : 'Semantic worker failed'
      const bundle = asRecord(row.bundle)
      const snapshot = asRecord(bundle?.snapshot)
      fail(
        !ready &&
          (bundle?.kind === 'missing' || bundle?.kind === 'corrupt') &&
          typeof snapshot?.dir === 'string' &&
          typeof snapshot.catalogFingerprint === 'string' &&
          typeof snapshot.identityFingerprint === 'string'
          ? new SemanticBundleFailure(message, bundle.kind, bundle.snapshot as BundleSnapshot)
          : new Error(message),
      )
      return
    }
    const request = typeof row?.id === 'number' ? pending.get(row.id) : undefined
    if (!ready || request === undefined) {
      fail(new Error('Semantic model worker returned an invalid response'))
      return
    }
    pending.delete(row!.id as number)
    request.cleanup()
    if (row?.type === 'error' && typeof row.message === 'string') {
      request.finish(new Error(row.message))
      return
    }
    const vectors = request.resultType === 'result' ? row?.vectors : row?.rows
    const VectorType = request.resultType === 'result' ? Float32Array : Float64Array
    if (
      row?.type !== request.resultType ||
      !Array.isArray(vectors) ||
      vectors.length !== request.rows ||
      vectors.some(
        (vector) =>
          !(vector instanceof VectorType) ||
          vector.length !== request.columns ||
          !vector.every(Number.isFinite),
      )
    ) {
      const error = new Error('Semantic model worker returned invalid embedding vectors')
      request.finish(error)
      fail(error)
      return
    }
    request.finish(undefined, vectors)
  })
  if (signal?.aborted) abortOpening()
  return await opening
}
