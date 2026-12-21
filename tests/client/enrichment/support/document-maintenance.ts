import { vi } from 'vitest'
import type {
  ZoteroBatchParseFrame,
  ZoteroBatchParseView,
  ZoteroDocumentMaintenanceRemote,
} from '../../../../src/contract.ts'
import { createBatchParseSource } from '../../../../src/client/enrichment/batch-parse-source.ts'
import { raceWithSignal } from '../../../../src/race-signal.ts'

export const CATALOG = '62a78497-41ab-48bf-bbe4-5a89754006fb'
export const pdfs = Array.from({ length: 51 }, (_, index) => ({
  ref: `zotero://user/0/attachment/${String(index).padStart(8, '0')}?server=local`,
  title: `PDF ${index + 1}`,
  ...(index === 50 ? { authors: 'A. Li', venue: 'Journal of Hydrology', year: 2023 } : {}),
}))

export function maintenance() {
  let indexed = 2
  let rebuilt = false
  let batch: ZoteroBatchParseView | null = null
  let revision = 0
  let error: Error | undefined
  const listeners = new Set<() => void>()
  const publishBatch = (value: ZoteroBatchParseView | null) => {
    batch = value
    revision++
    for (const listener of listeners) listener()
  }
  return {
    publishBatch,
    failBatchStream(cause: Error) {
      error = cause
      for (const listener of listeners) listener()
    },
    watchBatchParse: vi.fn<ZoteroDocumentMaintenanceRemote['watchBatchParse']>(
      async function* (_request, signal) {
        let wake!: () => void
        const notify = () => wake()
        listeners.add(notify)
        try {
          while (!signal?.aborted) {
            const changed = new Promise<void>((resolve) => {
              wake = resolve
            })
            if (error !== undefined) {
              const cause = error
              error = undefined
              throw cause
            }
            const frame: ZoteroBatchParseFrame = { batch: null }
            if (batch !== null) {
              const { failures: _failures, ...summary } = batch
              yield { batch: { ...summary, startedAt: 1, revision } }
            } else yield frame
            await raceWithSignal(changed, signal)
          }
        } finally {
          listeners.delete(notify)
        }
      },
    ),
    parsedIndexStatus: vi.fn<ZoteroDocumentMaintenanceRemote['parsedIndexStatus']>(async () => ({
      ok: true,
      value: {
        indexed,
        total: 4,
        unreadable: 1,
        obsolete: 0,
        ...(rebuilt && { rebuild: { jobId: 'index-1', state: 'completed' } }),
      },
    })),
    rebuildParsedIndex: vi.fn<ZoteroDocumentMaintenanceRemote['rebuildParsedIndex']>(async () => {
      indexed = 4
      rebuilt = true
      return { ok: true, value: { jobId: 'index-1' } }
    }),
    batchPdfCatalog: vi.fn<ZoteroDocumentMaintenanceRemote['batchPdfCatalog']>(async (request) => ({
      ok: true,
      value:
        request.kind === 'libraries'
          ? {
              kind: 'libraries',
              libraries: [{ library: { type: 'user', id: 0 }, name: 'My Library' }],
            }
          : {
              kind: 'pdfs',
              catalogId: CATALOG,
              rows: pdfs.slice(request.offset, request.offset + 50),
              total: 51,
              matching: 51,
            },
    })),
    batchParseStatus: vi.fn<ZoteroDocumentMaintenanceRemote['batchParseStatus']>(async () => ({
      ok: true,
      value: batch,
    })),
    startBatchParse: vi.fn<ZoteroDocumentMaintenanceRemote['startBatchParse']>(async (request) => {
      const started: ZoteroBatchParseView = {
        operationId: request.operationId,
        state: 'running',
        total: 50,
        parsed: 0,
        reused: 0,
        failed: 0,
        skipped: 0,
        failures: [],
      }
      publishBatch(started)
      return { ok: true, value: started }
    }),
    cancelBatchParse: vi.fn<ZoteroDocumentMaintenanceRemote['cancelBatchParse']>(),
  }
}

export function testBatchSource(remote?: ZoteroDocumentMaintenanceRemote) {
  const on = { getSnapshot: () => true, subscribe: () => () => {} }
  return createBatchParseSource({
    available: on,
    connected: on,
    access: () => on,
    async follow(sessionId, signal, frame) {
      if (remote === undefined) return
      for await (const value of remote.watchBatchParse({ sessionId }, signal)) frame(value)
    },
  })
}
