import type { ConnectionHandle } from '@deepseek-ai/dsh-client-connection/client'
import type { ZoteroLibraryChangeView, ZoteroRemoteContract } from '../../../contract.ts'

export type SubscribeLibraryChanges = (
  receive: (frame: ZoteroLibraryChangeView) => void,
) => () => void

/** One logical stream per usable Connection generation. */
export function followLibraryChanges(
  connection: Pick<ConnectionHandle, 'generation'>,
  follow: ZoteroRemoteContract['libraryChanges'],
  receive: (frame: ZoteroLibraryChangeView) => void,
  report: (error: unknown) => void,
): () => void {
  let current: AbortController | undefined
  let generation: number | undefined
  const update = () => {
    const nextGeneration = connection.generation.getSnapshot()?.id
    if (generation === nextGeneration) return
    current?.abort()
    generation = nextGeneration
    if (generation === undefined) {
      receive({ kind: 'resync', sequence: 0 })
      return
    }
    const owned = (current = new AbortController())
    void (async () => {
      let sequence: number | undefined
      const stream = follow({}, owned.signal)
      try {
        for await (const frame of stream) {
          if (owned.signal.aborted) return
          if (sequence === undefined && frame.kind !== 'baseline')
            throw new Error('The Zotero changes stream is missing its baseline.')
          if (sequence !== undefined && (frame.kind === 'baseline' || frame.sequence <= sequence))
            throw new Error('The Zotero changes stream is out of order.')
          receive(
            sequence !== undefined && frame.sequence !== sequence + 1
              ? { kind: 'resync', sequence: frame.sequence }
              : frame,
          )
          sequence = frame.sequence
        }
      } finally {
        stream.dispose()
      }
    })().catch((error: unknown) => {
      if (!owned.signal.aborted) {
        receive({ kind: 'resync', sequence: 0 })
        report(error)
      }
    })
  }
  const unsubscribe = connection.generation.subscribe(update)
  update()
  return () => {
    unsubscribe()
    current?.abort()
  }
}
