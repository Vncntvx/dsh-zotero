import { notifySubscribers, type ObservableSnapshot } from '@deepseek-ai/dsh-client-store'
import type { ZoteroBatchParseFrame, ZoteroBatchParseSummary } from '../../contract.ts'
import { messageOf } from '../error-text.ts'

export interface BatchParseSnapshot {
  readonly batch?: ZoteroBatchParseSummary | null
  readonly phase: 'loading' | 'ready' | 'offline' | 'denied' | 'unavailable' | 'failed'
  readonly error?: string
}

export type BatchParseSession = ObservableSnapshot<BatchParseSnapshot> & { refresh(): void }
type BatchFrameConsumer = (frame: ZoteroBatchParseFrame) => void

export interface BatchParseSourceOptions {
  access(sessionId: string): ObservableSnapshot<boolean>
  readonly connected: ObservableSnapshot<boolean>
  readonly available: ObservableSnapshot<boolean>
  follow(
    sessionId: string,
    signal: AbortSignal,
    frame: BatchFrameConsumer,
    interrupted: () => void,
  ): Promise<void>
}

export type BatchParseSource = ReturnType<typeof createBatchParseSource>

const LOADING: BatchParseSnapshot = { phase: 'loading' }
export const EMPTY_BATCH_SESSION: BatchParseSession = {
  getSnapshot: () => LOADING,
  subscribe: () => () => {},
  refresh() {},
}

export function createBatchParseSource(options: BatchParseSourceOptions) {
  const active = new Map<string, Entry>()
  const retiring = new Map<string, Promise<void>>()

  class Entry {
    snapshot = LOADING
    readonly listeners = new Set<() => void>()
    readonly access: ObservableSnapshot<boolean>
    readonly releases: (() => void)[]
    controller?: AbortController
    closing: Promise<void> = Promise.resolve()

    constructor(readonly sessionId: string) {
      this.closing = retiring.get(sessionId) ?? this.closing
      this.access = options.access(sessionId)
      this.releases = [this.access, options.connected, options.available].map((source) =>
        source.subscribe(this.sync),
      )
    }

    publish(snapshot: BatchParseSnapshot) {
      this.snapshot = snapshot
      notifySubscribers(this.listeners, '[zotero-batch-parse-source]')
    }

    stop() {
      this.controller?.abort()
      delete this.controller
    }

    close() {
      this.stop()
      for (const release of this.releases) release()
      return this.closing
    }

    sync = () => {
      if (!options.available.getSnapshot()) {
        this.stop()
        this.publish({ phase: 'unavailable' })
      } else if (!options.connected.getSnapshot()) {
        this.stop()
        this.publish({ phase: 'offline', batch: this.snapshot.batch })
      } else if (!this.access.getSnapshot()) {
        this.stop()
        this.publish({ phase: 'denied' })
      } else if (this.controller === undefined) {
        this.start()
      }
    }

    start() {
      const controller = new AbortController()
      this.controller = controller
      const { signal } = controller
      this.publish({ phase: 'loading', batch: this.snapshot.batch })
      this.closing = this.closing
        .then(async () => {
          if (signal.aborted) return
          await options.follow(
            this.sessionId,
            signal,
            ({ batch }) => {
              if (signal.aborted || this.controller !== controller) return
              this.publish({ phase: 'ready', batch })
            },
            () => {
              if (!signal.aborted && this.controller === controller)
                this.publish({ phase: 'offline', batch: this.snapshot.batch })
            },
          )
        })
        .catch((error: unknown) => {
          if (signal.aborted || this.controller !== controller) return
          const code =
            typeof error === 'object' && error !== null && 'code' in error ? error.code : undefined
          if (code === 'remote-access/denied') this.publish({ phase: 'denied' })
          else if (code === 'gateway/service-unavailable') this.publish({ phase: 'unavailable' })
          else
            this.publish({ phase: 'failed', batch: this.snapshot.batch, error: messageOf(error) })
        })
    }
  }

  let disposed = false
  return {
    observe(sessionId: string): BatchParseSession {
      return {
        getSnapshot: () => active.get(sessionId)?.snapshot ?? LOADING,
        subscribe(listener) {
          if (disposed) return () => {}
          const existing = active.get(sessionId)
          const entry = existing ?? new Entry(sessionId)
          const subscription = () => listener()
          entry.listeners.add(subscription)
          if (existing === undefined) {
            active.set(sessionId, entry)
            entry.sync()
          }
          return () => {
            if (!entry.listeners.delete(subscription) || entry.listeners.size !== 0) return
            if (active.get(sessionId) === entry) active.delete(sessionId)
            const closed = entry.close()
            retiring.set(sessionId, closed)
            void closed.then(() => {
              if (retiring.get(sessionId) === closed) retiring.delete(sessionId)
            })
          }
        },
        refresh() {
          const entry = active.get(sessionId)
          entry?.stop()
          entry?.sync()
        },
      }
    },
    async dispose() {
      disposed = true
      const closing = [
        ...retiring.values(),
        ...Array.from(active.values(), (entry) => entry.close()),
      ]
      active.clear()
      await Promise.all(closing)
    },
  }
}
