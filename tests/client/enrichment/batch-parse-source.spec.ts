import { createSnapshotStore } from '@deepseek-ai/dsh-client-store'
import { expect, it, vi } from 'vitest'
import type { ZoteroBatchParseSummary } from '../../../src/contract.ts'
import {
  createBatchParseSource,
  type BatchParseSourceOptions,
} from '../../../src/client/enrichment/batch-parse-source.ts'

it('shares one stream per session and fences reconnect, revocation and late frames', async () => {
  const connected = createSnapshotStore(true)
  const available = createSnapshotStore(true)
  const access = createSnapshotStore(true)
  const follow = vi.fn<BatchParseSourceOptions['follow']>(async () => {})
  const source = createBatchParseSource({ connected, available, access: () => access, follow })
  const a = source.observe('a')
  const second = source.observe('a')
  const b = source.observe('b')
  const releaseA = a.subscribe(vi.fn())
  const releaseSecond = second.subscribe(vi.fn())
  const releaseB = b.subscribe(vi.fn())
  await vi.waitFor(() => expect(follow).toHaveBeenCalledTimes(2))
  expect(follow.mock.calls.map(([id]) => id)).toEqual(['a', 'b'])
  const [, firstSignal, firstFrame] = follow.mock.calls[0]!
  const batch = {
    operationId: 'a-job',
    state: 'running',
    total: 3,
    parsed: 0,
    reused: 0,
    failed: 0,
    skipped: 0,
    startedAt: 1,
    revision: 1,
  } satisfies ZoteroBatchParseSummary
  firstFrame({ batch })
  expect(second.getSnapshot()).toEqual({ phase: 'ready', batch })
  expect(b.getSnapshot().batch).toBeUndefined()
  releaseA()
  expect(firstSignal.aborted).toBe(false)
  connected.set(false)
  expect(firstSignal.aborted).toBe(true)
  expect(second.getSnapshot()).toEqual({ phase: 'offline', batch })
  connected.set(true)
  await vi.waitFor(() => expect(follow).toHaveBeenCalledTimes(4))
  const [, replacementSignal, replacement] = follow.mock.calls[2]!
  const completed = { ...batch, state: 'completed', parsed: 3, revision: 4 } as const
  replacement({ batch: completed })
  firstFrame({ batch: null })
  expect(second.getSnapshot()).toEqual({ phase: 'ready', batch: completed })
  access.set(false)
  expect(replacementSignal.aborted).toBe(true)
  expect(second.getSnapshot()).toEqual({ phase: 'denied' })
  releaseSecond()
  releaseB()
  await source.dispose()
})

it('isolates throwing subscribers so other stream observers still update', async () => {
  const connected = createSnapshotStore(true)
  const available = createSnapshotStore(true)
  const access = createSnapshotStore(true)
  const source = createBatchParseSource({
    connected,
    available,
    access: () => access,
    follow: async () => {},
  })
  const panel = source.observe('isolation')
  const errorLog = vi.spyOn(console, 'error').mockImplementation(() => {})
  try {
    panel.subscribe(() => {
      throw new Error('batch subscriber boom')
    })
    const seen = vi.fn()
    panel.subscribe(seen)
    connected.set(false)
    expect(seen).toHaveBeenCalled()
    expect(panel.getSnapshot().phase).toBe('offline')
    expect(errorLog).toHaveBeenCalled()
  } finally {
    errorLog.mockRestore()
    await source.dispose()
  }
})
