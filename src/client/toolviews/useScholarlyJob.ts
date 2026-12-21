import { useCallback, useEffect, useMemo, useState, useSyncExternalStore } from 'react'
import type { IJobs, JobsSnapshot } from '@deepseek-ai/dsh-api-job-controller/client'
import type { SessionId } from '@deepseek-ai/dsh-session/types'
import { readRecordedJob, type RecordedJobResult } from '../result-reader.ts'

const noopSubscribe = () => () => {}

export function useScholarlyJob(
  jobs: IJobs | undefined,
  sessionId: SessionId,
  seq: number | undefined,
  jobId: string | undefined,
  owner: string | undefined,
  mayObserve: boolean,
) {
  const observe = mayObserve && jobId !== undefined && jobs !== undefined
  const subscribe = useMemo(
    () => (observe ? (listener: () => void) => jobs.state.subscribe(listener) : noopSubscribe),
    [jobs, observe],
  )
  const getSnapshot = useCallback(
    () => (observe ? jobs.state.getSnapshot() : undefined),
    [jobs, observe],
  )
  const snapshot: JobsSnapshot | undefined = useSyncExternalStore(subscribe, getSnapshot)
  const live =
    owner === sessionId && observe
      ? snapshot?.rows[sessionId]?.find(
          (row) => row.kind === 'scholarly' && row.id === jobId && row.owner === owner,
        )
      : undefined
  useEffect(() => {
    if (owner === sessionId && observe && jobs !== undefined) return jobs.watchRows(sessionId)
  }, [jobs, owner, sessionId, observe])

  const [recorded, setRecorded] = useState<{
    key: string
    result?: RecordedJobResult
    error?: true
  }>()
  const key = JSON.stringify([sessionId, seq, jobId])
  const status = live?.status
  useEffect(() => {
    if (jobId === undefined || seq === undefined || status === 'running' || status === 'stopping')
      return
    const controller = new AbortController()
    void readRecordedJob(sessionId, seq, controller.signal).then(
      (result) => {
        if (!controller.signal.aborted) setRecorded({ key, result })
      },
      () => {
        if (!controller.signal.aborted) setRecorded({ key, error: true })
      },
    )
    return () => controller.abort()
  }, [key, sessionId, seq, jobId, status])
  const current = recorded?.key === key ? recorded : undefined
  return {
    status: status ?? current?.result?.status,
    detail: live?.progress ?? live?.detail ?? current?.result?.detail,
    result: current?.result,
    error: current?.error,
    loading:
      jobId !== undefined && status !== 'running' && status !== 'stopping' && current === undefined,
  }
}
