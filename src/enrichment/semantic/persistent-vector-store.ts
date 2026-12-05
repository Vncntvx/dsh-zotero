/**
 * Persistent semantic vectors behind a child process: the host serializes
 * requests over IPC while the child owns the synchronous SQLite database.
 */
import { spawn, type ChildProcess } from 'node:child_process'
import { resolve } from 'node:path'
import { scrubbedEnvironment } from '../../environment.js'

export interface VectorArtifact {
  readonly artifactId: string
  readonly generation: string
  readonly chunkIndex: number
}

export interface PersistentVectorStore {
  read(
    keys: readonly string[],
    signal?: AbortSignal,
  ): Promise<readonly (Float32Array | undefined)[]>
  write(
    keys: readonly string[],
    vectors: readonly Float32Array[],
    signal?: AbortSignal,
  ): Promise<void>
  close(): Promise<void>
}

interface Pending {
  readonly finish: (error?: Error, vectors?: readonly (Float32Array | undefined)[]) => void
  readonly cleanup: () => void
}

interface ProcessState {
  readonly child: ChildProcess
  readonly ready: Promise<void>
  readonly exited: Promise<void>
  readonly pending: Map<number, Pending>
  nextId: number
  closed: boolean
}

interface StoreMessage {
  readonly id?: number
  readonly type?: string
  readonly vectors?: readonly (Float32Array | undefined)[]
  readonly message?: string
  readonly code?: string
}

const REQUEST_DEADLINE_MS = 30_000

function processEntry(): URL {
  const extension = import.meta.url.endsWith('.ts') ? 'ts' : 'js'
  return new URL(`./persistent-vector-store-process.${extension}`, import.meta.url)
}

function errorOf(message: StoreMessage): Error {
  return Object.assign(new Error(message.message ?? 'Persistent vector store failed'), {
    ...(message.code === undefined ? {} : { code: message.code }),
  })
}

export function createPersistentVectorStore(root: string): PersistentVectorStore {
  const directory = resolve(root)
  let state: ProcessState | undefined
  let closed = false

  function fail(current: ProcessState, error: Error): void {
    if (current.closed) return
    current.closed = true
    current.child.kill('SIGKILL')
    for (const request of current.pending.values()) {
      request.cleanup()
      request.finish(error)
    }
    current.pending.clear()
  }

  function start(): ProcessState {
    const entry = processEntry()
    const child = spawn(
      process.execPath,
      [
        ...(entry.pathname.endsWith('.ts') ? ['--experimental-strip-types'] : []),
        '--input-type=module',
        '--eval',
        `await import(${JSON.stringify(entry.href)})`,
      ],
      {
        env: scrubbedEnvironment(),
        serialization: 'advanced',
        stdio: ['ignore', 'ignore', 'inherit', 'ipc'],
      },
    )
    let readyResolve: () => void = () => undefined
    let readyReject: (error: Error) => void = () => undefined
    const ready = new Promise<void>((resolveReady, rejectReady) => {
      readyResolve = resolveReady
      readyReject = rejectReady
    })
    // An IPC channel disconnected by the parent can emit exit without close.
    const exited = new Promise<void>((resolveExit) => {
      child.once('exit', () => resolveExit())
      child.once('close', () => resolveExit())
    })
    const current: ProcessState = {
      child,
      ready,
      exited,
      pending: new Map(),
      nextId: 1,
      closed: false,
    }
    const startupTimer = setTimeout(() => {
      const error = new Error('Persistent vector process exceeded its 30-second startup deadline')
      readyReject(error)
      fail(current, error)
    }, REQUEST_DEADLINE_MS)
    void ready.then(
      () => clearTimeout(startupTimer),
      () => clearTimeout(startupTimer),
    )
    child.on('message', (value: unknown) => {
      if (typeof value !== 'object' || value === null) {
        fail(current, new Error('Invalid persistent vector process response'))
        return
      }
      const message = value as StoreMessage
      if (message.type === 'ready') {
        readyResolve()
        return
      }
      if (typeof message.id !== 'number') {
        fail(current, new Error('Invalid persistent vector process response'))
        return
      }
      const request = current.pending.get(message.id)
      if (request === undefined) return
      current.pending.delete(message.id)
      request.cleanup()
      if (message.type === 'error') request.finish(errorOf(message))
      else if (message.type === 'result') request.finish(undefined, message.vectors ?? [])
      else {
        const error = new Error('Invalid persistent vector process response')
        request.finish(error)
        fail(current, error)
      }
    })
    child.on('error', (error) => {
      readyReject(error)
      fail(current, error)
    })
    child.once('exit', (code) => {
      const error = new Error(`Persistent vector process exited (${code})`)
      readyReject(error)
      fail(current, error)
    })
    child.send({ op: 'init', root: directory }, (error) => {
      if (error !== null) {
        readyReject(error)
        fail(current, error)
      }
    })
    return current
  }

  function ensureProcess(): ProcessState {
    if (closed) throw new Error('Persistent vector store is closed')
    if (state === undefined || state.closed) state = start()
    return state
  }

  async function request(
    op: 'read' | 'write',
    keys: readonly string[],
    vectors: readonly Float32Array[] | undefined,
    signal?: AbortSignal,
  ): Promise<readonly (Float32Array | undefined)[]> {
    signal?.throwIfAborted()
    const current = ensureProcess()
    await current.ready
    signal?.throwIfAborted()
    if (closed || current.closed) throw new Error('Persistent vector process is unavailable')
    const id = current.nextId++
    return await new Promise((resolveRequest, rejectRequest) => {
      let settled = false
      const finish: Pending['finish'] = (error, result) => {
        if (settled) return
        settled = true
        if (error !== undefined) rejectRequest(error)
        else resolveRequest(result ?? [])
      }
      const abort = () => {
        const error =
          signal?.reason instanceof Error
            ? signal.reason
            : new Error('Persistent vector operation cancelled')
        finish(error)
        fail(current, error)
      }
      const timer = setTimeout(() => {
        const error = new Error('Persistent vector operation exceeded its 30-second deadline')
        finish(error)
        fail(current, error)
      }, REQUEST_DEADLINE_MS)
      const cleanup = () => {
        clearTimeout(timer)
        signal?.removeEventListener('abort', abort)
      }
      current.pending.set(id, { finish, cleanup })
      signal?.addEventListener('abort', abort, { once: true })
      try {
        current.child.send({ op, id, keys, vectors }, (error) => error && fail(current, error))
      } catch (error) {
        current.pending.delete(id)
        cleanup()
        finish(error instanceof Error ? error : new Error(String(error)))
        fail(current, error instanceof Error ? error : new Error(String(error)))
      }
    })
  }

  return {
    async read(keys, signal) {
      const result = await request('read', keys, undefined, signal)
      if (
        result.length !== keys.length ||
        result.some((vector) => vector !== undefined && !(vector instanceof Float32Array))
      )
        throw new Error('Persistent vector process returned invalid vectors')
      return result
    },
    async write(keys, vectors, signal) {
      if (keys.length !== vectors.length)
        throw new Error('Vector persistence batch lengths differ.')
      await request('write', keys, vectors, signal)
    },
    async close() {
      closed = true
      const current = state
      if (current === undefined) return
      if (!current.closed) {
        if (current.pending.size > 0) {
          fail(current, new Error('Persistent vector store is closed'))
        } else {
          await current.ready.catch(() => undefined)
          if (!current.closed && current.child.connected) {
            current.closed = true
            current.child.disconnect()
          }
        }
      }
      await current.exited
    },
  }
}
