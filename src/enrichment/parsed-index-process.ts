/** Keep synchronous SQLite in a Worker inside a process with an enforceable stop deadline. */
import { Worker } from 'node:worker_threads'
import type { IndexOperation, IndexRequest, IndexWorkerReply } from './parsed-index-worker.js'
import { workerEntryUrl } from './worker-bootstrap.js'

type Request = { id: number; operation: IndexRequest } | { cancel: number } | { close: true }

function startParsedIndexProcess(): void {
  const send = process.send?.bind(process)
  if (send === undefined) throw new Error('Parsed index process requires an owned IPC channel')

  let worker: Worker | undefined
  let closing = false
  const close = () => {
    if (closing) return
    closing = true
    worker?.postMessage({ close: true })
    setTimeout(() => process.exit(0), 1000).unref()
  }
  process.once('disconnect', close)
  process.once('message', (path: string) => {
    const thread = new Worker(
      workerEntryUrl(new URL('./parsed-index-worker.js', import.meta.url)),
      {
        workerData: path,
        execArgv: [],
      },
    )
    worker = thread
    const active = new Map<number, Int32Array>()
    thread.on('message', (reply: IndexWorkerReply) => {
      active.delete(reply.id)
      send(reply, (error) => {
        if (error !== null) process.exit(1)
      })
    })
    const onExit = (code: number) => process.exit(closing ? code : 1)
    thread.once('exit', onExit)
    thread.once('error', (error) => {
      // A failed Worker also emits exit; drop the exit handler so the fatal reply can finish sending.
      thread.off('exit', onExit)
      if (process.connected) send({ fatal: error.message }, () => process.exit(1))
      else process.exit(1)
    })
    process.on('message', (request: Request) => {
      if ('close' in request) return close()
      if ('cancel' in request) {
        const cancelled = active.get(request.cancel)
        if (cancelled !== undefined) Atomics.store(cancelled, 0, 1)
        return
      }
      const { id, operation } = request
      let payload: IndexOperation
      if (
        operation.kind === 'match' ||
        operation.kind === 'rebuild-commit' ||
        operation.kind === 'reconcile-commit' ||
        operation.kind === 'prune'
      ) {
        const cancelled = new Int32Array(new SharedArrayBuffer(Int32Array.BYTES_PER_ELEMENT))
        active.set(id, cancelled)
        payload = { ...operation, cancelled }
      } else payload = operation
      thread.postMessage({ id, operation: payload })
    })
  })
}

startParsedIndexProcess()
