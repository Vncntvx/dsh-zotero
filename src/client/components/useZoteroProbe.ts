/**
 * Shares the `zoteroStatus` probe across status surfaces and centralizes its
 * overlap and unmount guards.
 *
 * @module dsh-zotero/client/useZoteroProbe
 */

import { useCallback, useEffect, useRef, useState } from 'react'
import type { RemoteResult } from '@deepseek-ai/dsh-typert-protocol'
import type { ZoteroStatusView } from '../../contract.ts'

interface ZoteroProbeState {
  readonly loading: boolean
  readonly data?: ZoteroStatusView
  readonly error?: string
}

interface UseZoteroProbeOptions {
  readonly initialAutoRun?: boolean
  readonly initialData?: ZoteroStatusView
  /** False when the current Peer may not call the status endpoint. */
  readonly enabled?: boolean
}

interface UseZoteroProbeReturn {
  readonly state: ZoteroProbeState
  /**
   * Whether this mount's probe has answered, successfully or not. Callers that
   * gate side effects on connectivity wait for it: a cached seed only paints.
   */
  readonly settled: boolean
  readonly runProbe: () => Promise<void>
}

/** The single derivation of a probe answer, used by the seed and the answer. */
function probeStateOf(status: ZoteroStatusView): ZoteroProbeState {
  return {
    loading: false,
    data: status,
    error: status.connected ? undefined : status.diagnosis,
  }
}

export function useZoteroProbe(
  probe?: () => Promise<RemoteResult<ZoteroStatusView>>,
  options?: UseZoteroProbeOptions,
): UseZoteroProbeReturn {
  const enabled = options?.enabled !== false
  const [state, setState] = useState<ZoteroProbeState>(() =>
    options?.initialData !== undefined
      ? probeStateOf(options.initialData)
      : { loading: options?.initialAutoRun === true && enabled },
  )
  const [settled, setSettled] = useState(false)

  const inFlightRef = useRef(false)
  const unmountedRef = useRef(false)

  useEffect(() => {
    unmountedRef.current = false
    return () => {
      unmountedRef.current = true
    }
  }, [])

  const runProbe = useCallback(async (): Promise<void> => {
    if (!probe || !enabled || inFlightRef.current) return
    inFlightRef.current = true
    setState((prev) => ({ ...prev, loading: true }))

    try {
      const res = await probe()
      if (unmountedRef.current) return
      if (res.ok) {
        setState(probeStateOf(res.value))
      } else {
        setState({
          loading: false,
          error: res.error.message,
        })
      }
    } catch (err) {
      if (unmountedRef.current) return
      setState({
        loading: false,
        error: err instanceof Error ? err.message : String(err),
      })
    } finally {
      inFlightRef.current = false
      if (!unmountedRef.current) setSettled(true)
    }
  }, [probe, enabled])

  useEffect(() => {
    if (enabled && options?.initialAutoRun && probe) {
      void runProbe()
    }
  }, [enabled, options?.initialAutoRun, probe, runProbe])

  return { state, settled, runProbe }
}
