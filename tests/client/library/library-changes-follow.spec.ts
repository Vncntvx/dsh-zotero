// @vitest-environment jsdom
/**
 * Following the host library-change stream across Connection generations:
 * baseline ordering, gap resync, carrier loss, and teardown.
 */
import { describe, expect, it, vi } from 'vitest'
import type { ZoteroLibraryChangeView } from '../../../src/contract.ts'
import { followLibraryChanges } from '../../../src/client/components/library/library-changes.ts'

const frame = (sequence: number, key = 'ITEM0001'): ZoteroLibraryChangeView => ({
  kind: 'committed',
  source: 'agent',
  sequence,
  library: { type: 'user', id: 0 },
  refs: [`zotero://user/0/item/${key}`],
})

function fakeConnection() {
  let snapshot: { id: number } | undefined = { id: 1 }
  const listeners = new Set<() => void>()
  return {
    connection: {
      generation: {
        getSnapshot: () => snapshot,
        subscribe: (listener: () => void) => {
          listeners.add(listener)
          return () => {
            listeners.delete(listener)
          }
        },
      },
    },
    setGeneration(id: number | undefined) {
      snapshot = id === undefined ? undefined : { id }
      for (const listener of listeners) listener()
    },
    listenerCount: () => listeners.size,
  }
}

function controlledStream() {
  const queue: ZoteroLibraryChangeView[] = []
  let wake: (() => void) | undefined
  let disposed = false
  const handle = {
    send: () => {},
    end: () => {},
    dispose: () => {
      disposed = true
      wake?.()
    },
    async *[Symbol.asyncIterator](): AsyncIterableIterator<ZoteroLibraryChangeView> {
      while (!disposed) {
        const next = queue.shift()
        if (next !== undefined) {
          yield next
          continue
        }
        await new Promise<void>((resolve) => {
          wake = resolve
        })
        wake = undefined
      }
    },
  }
  return {
    handle,
    push: (value: ZoteroLibraryChangeView) => {
      queue.push(value)
      wake?.()
    },
    isDisposed: () => disposed,
  }
}

describe('followLibraryChanges', () => {
  it('forwards the baseline and ordered frames for the active generation', async () => {
    const conn = fakeConnection()
    const stream = controlledStream()
    const follow = vi.fn((_request: unknown, signal: AbortSignal) => {
      signal.addEventListener('abort', () => stream.handle.dispose(), { once: true })
      return stream.handle as never
    })
    const received: ZoteroLibraryChangeView[] = []
    const report = vi.fn()
    const stop = followLibraryChanges(
      conn.connection as never,
      follow as never,
      (value) => received.push(value),
      report,
    )
    await vi.waitFor(() => expect(follow).toHaveBeenCalledTimes(1))
    stream.push({ kind: 'baseline', sequence: 4 })
    stream.push(frame(5))
    stream.push(frame(6))
    await vi.waitFor(() =>
      expect(received).toEqual([{ kind: 'baseline', sequence: 4 }, frame(5), frame(6)]),
    )
    expect(report).not.toHaveBeenCalled()
    stop()
    expect(stream.isDisposed()).toBe(true)
    expect(conn.listenerCount()).toBe(0)
  })

  it('turns a sequence gap into one resync frame at the observed sequence', async () => {
    const conn = fakeConnection()
    const stream = controlledStream()
    const received: ZoteroLibraryChangeView[] = []
    const report = vi.fn()
    followLibraryChanges(
      conn.connection as never,
      ((_request: unknown, signal: AbortSignal) => {
        signal.addEventListener('abort', () => stream.handle.dispose(), { once: true })
        return stream.handle as never
      }) as never,
      (value) => received.push(value),
      report,
    )
    stream.push({ kind: 'baseline', sequence: 1 })
    stream.push(frame(2))
    stream.push(frame(4))
    await vi.waitFor(() =>
      expect(received).toEqual([
        { kind: 'baseline', sequence: 1 },
        frame(2),
        { kind: 'resync', sequence: 4 },
      ]),
    )
    expect(report).not.toHaveBeenCalled()
  })

  it('reports a stream that does not start with a baseline', async () => {
    const conn = fakeConnection()
    const stream = controlledStream()
    const received: ZoteroLibraryChangeView[] = []
    const report = vi.fn()
    followLibraryChanges(
      conn.connection as never,
      (() => stream.handle) as never,
      (value) => received.push(value),
      report,
    )
    stream.push(frame(1))
    await vi.waitFor(() => expect(report).toHaveBeenCalledTimes(1))
    expect(received).toEqual([{ kind: 'resync', sequence: 0 }])
  })

  it('resyncs and reconnects when the generation is lost and later replaced', async () => {
    const conn = fakeConnection()
    const streams = [controlledStream(), controlledStream()]
    const follow = vi.fn((_request: unknown, signal: AbortSignal) => {
      const stream = streams[follow.mock.calls.length - 1]!
      signal.addEventListener('abort', () => stream.handle.dispose(), { once: true })
      return stream.handle as never
    })
    const received: ZoteroLibraryChangeView[] = []
    const report = vi.fn()
    followLibraryChanges(
      conn.connection as never,
      follow as never,
      (value) => received.push(value),
      report,
    )
    await vi.waitFor(() => expect(follow).toHaveBeenCalledTimes(1))
    streams[0]!.push({ kind: 'baseline', sequence: 7 })
    await vi.waitFor(() => expect(received).toHaveLength(1))

    conn.setGeneration(undefined)
    expect(streams[0]!.isDisposed()).toBe(true)
    expect(received).toEqual([
      { kind: 'baseline', sequence: 7 },
      { kind: 'resync', sequence: 0 },
    ])
    expect(follow).toHaveBeenCalledTimes(1)
    expect(report).not.toHaveBeenCalled()

    conn.setGeneration(2)
    await vi.waitFor(() => expect(follow).toHaveBeenCalledTimes(2))
    streams[1]!.push({ kind: 'baseline', sequence: 9 })
    streams[1]!.push(frame(10, 'ITEM0002'))
    await vi.waitFor(() => expect(received).toHaveLength(4))
    expect(received.slice(2)).toEqual([{ kind: 'baseline', sequence: 9 }, frame(10, 'ITEM0002')])
  })
})
