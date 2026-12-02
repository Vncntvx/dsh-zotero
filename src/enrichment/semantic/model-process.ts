/** Own the ONNX Worker in a child process so process exit releases its WASM heap. */
import { setEnvironmentData, Worker } from 'node:worker_threads'
import type { SemanticModelEntry } from '../../enrichment-model-catalog.js'

interface ModelLaunch {
  readonly entry: string
  readonly bootstrap: string
  readonly spec: SemanticModelEntry
  readonly dir: string
  readonly profile: Parameters<typeof setEnvironmentData>[1]
}

const send = process.send?.bind(process)
if (send === undefined) throw new Error('Semantic model process requires an owned IPC channel')

// The host may exit abruptly while ONNX is executing. IPC disconnect
// terminates this process and all of its threads even if inference is busy.
process.once('disconnect', () => process.exit(0))
process.once('message', (launch: ModelLaunch) => {
  const { entry, profile, ...workerData } = launch
  setEnvironmentData('@deepseek-ai/dsh-app-boot/profile-resolution', profile)
  const worker = new Worker(new URL(entry), {
    workerData,
    execArgv: [],
    resourceLimits: { maxOldGenerationSizeMb: 1024, maxYoungGenerationSizeMb: 64, stackSizeMb: 8 },
  })
  const scored = new Map<number, Int32Array>()
  worker.on('message', (message: { type: string; id?: number }) => {
    if (message.id !== undefined) scored.delete(message.id)
    send(message, (error) => {
      if (error !== null) process.exit(1)
    })
  })
  worker.on('error', (error) => send({ type: 'fatal', message: error.message }))
  worker.on('exit', (code) => process.exit(code === 0 ? 1 : code))
  process.on('message', (message: { op: string; id: number }) => {
    if (message.op === 'score') {
      // Shared memory crosses only the process's local worker boundary.
      const cancelled = new Int32Array(new SharedArrayBuffer(Int32Array.BYTES_PER_ELEMENT))
      scored.set(message.id, cancelled)
      worker.postMessage({ ...message, cancelled })
      return
    }
    if (message.op === 'cancel') {
      const cancelled = scored.get(message.id)
      if (cancelled !== undefined) Atomics.store(cancelled, 0, 1)
    }
    worker.postMessage(message)
  })
})
