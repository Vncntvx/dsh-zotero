/** Runs the synchronous vector database behind an owned process IPC boundary. */
import { registerHooks } from 'node:module'

if (import.meta.url.endsWith('.ts')) {
  registerHooks({
    resolve(specifier, context, nextResolve) {
      if (
        context.parentURL?.endsWith('.ts') &&
        specifier.startsWith('.') &&
        specifier.endsWith('.js')
      )
        return nextResolve(`${specifier.slice(0, -3)}.ts`, context)
      return nextResolve(specifier, context)
    },
  })
}

interface StoreRequest {
  readonly op: 'read' | 'write'
  readonly id: number
  readonly keys: readonly string[]
  readonly vectors?: readonly Float32Array[]
}

interface StoreDatabase {
  read(
    keys: readonly string[],
    cancelled: Int32Array,
  ): Promise<readonly (Float32Array | undefined)[]>
  write(
    keys: readonly string[],
    vectors: readonly Float32Array[],
    cancelled: Int32Array,
  ): Promise<void>
}

const send = process.send?.bind(process)
if (send === undefined) throw new Error('Persistent vector process requires an owned IPC channel')

process.once('disconnect', () => process.exit(0))
process.once('message', async (value: unknown) => {
  if (
    typeof value !== 'object' ||
    value === null ||
    !('op' in value) ||
    value.op !== 'init' ||
    !('root' in value) ||
    typeof value.root !== 'string'
  )
    throw new Error('Invalid persistent vector process initialization')
  const extension = import.meta.url.endsWith('.ts') ? 'ts' : 'js'
  const databaseUrl = new URL(`./persistent-vector-database.${extension}`, import.meta.url)
  const { createPersistentVectorDatabase } = (await import(databaseUrl.href)) as {
    createPersistentVectorDatabase(root: string): StoreDatabase
  }
  const database = createPersistentVectorDatabase(value.root)
  send({ type: 'ready' })
  process.on('message', (request: StoreRequest) => {
    const cancelled = new Int32Array(1)
    const operation =
      request.op === 'read'
        ? database.read(request.keys, cancelled).then((vectors) => ({ vectors }))
        : database.write(request.keys, request.vectors ?? [], cancelled).then(() => ({}))
    void operation.then(
      (result) => send({ type: 'result', id: request.id, ...result }),
      (error: unknown) =>
        send({
          type: 'error',
          id: request.id,
          message: error instanceof Error ? error.message : String(error),
          ...(typeof error === 'object' &&
          error !== null &&
          'code' in error &&
          typeof error.code === 'string'
            ? { code: error.code }
            : {}),
        }),
    )
  })
})
