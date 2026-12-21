import { useEffect, useMemo, useState, useSyncExternalStore } from 'react'
import type { ZoteroBatchParseView, ZoteroDocumentMaintenanceRemote } from '../../contract.ts'
import { messageOf } from '../error-text.ts'
import { EMPTY_BATCH_SESSION, type BatchParseSource } from './batch-parse-source.ts'
import { typedRemoteResult } from './parse-controller.ts'

export function batchIsActive(batch: Pick<ZoteroBatchParseView, 'state'> | null | undefined) {
  return batch?.state === 'running' || batch?.state === 'stopping'
}

export function useBatchParseStatus(
  source: BatchParseSource | undefined,
  remote: ZoteroDocumentMaintenanceRemote | undefined,
  sessionId: string,
  enabled: boolean,
  details: boolean | string,
) {
  const observation = useMemo(
    () => (enabled ? source?.observe(sessionId) : undefined) ?? EMPTY_BATCH_SESSION,
    [source, sessionId, enabled],
  )
  const { batch, phase, error } = useSyncExternalStore(
    observation.subscribe,
    observation.getSnapshot,
  )
  const [page, setPage] = useState({ operationId: '', offset: 0 })
  const [receipt, setReceipt] = useState<{
    operationId: string
    offset: number
    failures?: ZoteroBatchParseView['failures']
    error?: string
  }>()
  const operationId = batch?.operationId
  const failed = batch?.failed ?? 0
  const offset = page.operationId === operationId ? page.offset : 0
  const mayRead = details === true || (typeof details === 'string' && details === operationId)

  useEffect(() => {
    if (!mayRead || !remote || !operationId || phase !== 'ready' || failed <= offset) return
    const abort = new AbortController()
    void remote
      .batchParseStatus({ sessionId, operationId, offset }, abort.signal)
      .then((result) => {
        if (abort.signal.aborted) return
        const view = typedRemoteResult(result)
        if (view === null || view.operationId !== operationId) return
        setReceipt({ operationId, offset, failures: view.failures })
      })
      .catch((error: unknown) => {
        if (!abort.signal.aborted) setReceipt({ operationId, offset, error: messageOf(error) })
      })
    return () => abort.abort()
  }, [mayRead, remote, sessionId, operationId, offset, failed, phase])

  const failurePage =
    mayRead && receipt && receipt.operationId === operationId && receipt.offset === offset
      ? receipt
      : undefined
  return {
    batch: batch == null ? batch : { ...batch, failures: failurePage?.failures ?? [] },
    phase,
    error: error ?? failurePage?.error,
    offset,
    setOffset: (next: number) => setPage({ operationId: operationId ?? '', offset: next }),
    refresh: observation.refresh,
  }
}

export type BatchParseStatus = ReturnType<typeof useBatchParseStatus>
