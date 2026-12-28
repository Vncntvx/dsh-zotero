import { randomUUID } from 'node:crypto'
import { SessionId } from '@deepseek-ai/dsh-session'
import { JobId } from '@deepseek-ai/dsh-jobs'
import WorkspaceRegistry, { WorkspaceActiveSessionError } from '@deepseek-ai/dsh-workspace'
import { Storage } from '@deepseek-ai/dsh-storage'
import * as JsonStorage from '@deepseek-ai/dsh-storage-json'
import * as StorageDomain from '@deepseek-ai/dsh-storage-domain'
import { join } from 'node:path'
import { expect, it, vi } from 'vitest'
import { attachmentRef } from '../helpers/server/keys.ts'
import { deferred } from '../helpers/sync.ts'
import { parseJobsFixture, parsedResult, parseSignal } from './support/enrichment-parse-jobs.ts'

const sessionId = SessionId('parse-owner')
const targets = [
  { ref: attachmentRef('ATTACH01'), title: 'First PDF' },
  { ref: attachmentRef('ATTACH02'), title: 'Second PDF' },
]

async function workspace(world: Awaited<ReturnType<typeof parseJobsFixture>>) {
  const { ctx } = world
  await ctx.plugin(Storage)
  await ctx.plugin(JsonStorage, { root: join(world.root, 'workspace-storage') })
  await ctx.plugin(StorageDomain, { backend: 'json' })
  ctx.provide('sessionPersistence', {
    list: async () =>
      world.owners.map(({ agent }) => ({
        header: { ...agent.session.header, cwd: world.root },
        revision: agent.id,
      })),
  } as never)
  await ctx.plugin(WorkspaceRegistry)
  return ctx.workspaceRegistry
}

it('reports and stops the batch before its first native job is admitted', async () => {
  const entered = deferred<void>()
  const release = deferred<void>()
  const world = await parseJobsFixture()
  const registry = await workspace(world)
  const get = world.persistence.get.bind(world.persistence)
  vi.spyOn(world.persistence, 'get').mockImplementation(async (...args) => {
    entered.resolve()
    await release.promise
    return await get(...args)
  })
  try {
    const operationId = randomUUID()
    await world.helper.startBatchParse(
      sessionId,
      operationId,
      'binding',
      () => targets,
      parseSignal(),
      world.ctx,
    )
    await entered.promise
    expect(world.ctx.jobs.list(sessionId)).toEqual([])
    expect(
      await world.ctx.waterfall('workspace/session-activity', { sessionId }, async () => []),
    ).toEqual([{ kind: 'job', items: [{ id: operationId, label: 'Zotero · MinerU (2 PDFs)' }] }])
    await expect(registry.archiveSession(sessionId)).rejects.toBeInstanceOf(
      WorkspaceActiveSessionError,
    )
    const registered = registry.list()[0]
    expect(registered).toBeDefined()
    await expect(registry.archiveAllSessions(registered!.id)).rejects.toMatchObject({
      name: 'WorkspaceActiveSessionsError',
    })
    expect(registry.archivedSessionIds).toEqual([])
    await registry.archiveSession(sessionId, { stopActivity: true })
    expect(registry.archivedSessionIds).toEqual([sessionId])
    expect(world.helper.batchParseStatus(sessionId, 0, world.ctx)?.state).toBe('stopping')
    release.resolve()
    await vi.waitFor(() =>
      expect(world.helper.batchParseStatus(sessionId, 0, world.ctx)).toMatchObject({
        state: 'cancelled',
        skipped: 2,
      }),
    )
    expect(world.execute).not.toHaveBeenCalled()
  } finally {
    release.resolve()
    await world.dispose()
  }
})

it('reports one batch instead of its active child and accounts for publication during archive stop', async () => {
  const entered = deferred<void>()
  const release = deferred<void>()
  const execute = vi.fn(
    async (
      request: Parameters<Awaited<ReturnType<typeof parseJobsFixture>>['deps']['execute']>[0],
    ) => {
      entered.resolve()
      await release.promise
      return parsedResult(request)
    },
  )
  const world = await parseJobsFixture({ execute })
  try {
    const operationId = randomUUID()
    await world.helper.startBatchParse(
      sessionId,
      operationId,
      'binding',
      () => targets,
      parseSignal(),
      world.ctx,
    )
    await entered.promise
    expect(world.ctx.jobs.list(sessionId)).toHaveLength(1)
    expect(
      await world.ctx.waterfall('workspace/session-activity', { sessionId }, async () => []),
    ).toEqual([{ kind: 'job', items: [{ id: operationId, label: 'Zotero · MinerU (2 PDFs)' }] }])
    await world.ctx.parallel('workspace/session-stop', { sessionIds: [sessionId] })
    release.resolve()
    await vi.waitFor(() =>
      expect(world.helper.batchParseStatus(sessionId, 0, world.ctx)).toMatchObject({
        state: 'cancelled',
        parsed: 1,
        failed: 0,
        skipped: 1,
      }),
    )
    expect(execute).toHaveBeenCalledTimes(1)
  } finally {
    release.resolve()
    await world.dispose()
  }
})

it('stops every batch named by one session-stop request', async () => {
  let running = 0
  const bothRunning = deferred<void>()
  const release = deferred<void>()
  const execute = vi.fn(
    async (
      request: Parameters<Awaited<ReturnType<typeof parseJobsFixture>>['deps']['execute']>[0],
    ) => {
      running++
      if (running === 2) bothRunning.resolve()
      await release.promise
      return parsedResult(request)
    },
  )
  const world = await parseJobsFixture({ execute })
  const other = SessionId('parse-other')
  const otherTargets = [
    { ref: attachmentRef('ATTACH03'), title: 'Third PDF' },
    { ref: attachmentRef('ATTACH04'), title: 'Fourth PDF' },
  ]
  try {
    await world.helper.startBatchParse(
      sessionId,
      randomUUID(),
      'binding',
      () => targets,
      parseSignal(),
      world.ctx,
    )
    await world.helper.startBatchParse(
      other,
      randomUUID(),
      'binding',
      () => otherTargets,
      parseSignal(),
      world.ctx,
    )
    await bothRunning.promise
    await world.ctx.parallel('workspace/session-stop', { sessionIds: [sessionId, other] })
    release.resolve()
    await vi.waitFor(() => {
      expect(world.helper.batchParseStatus(sessionId, 0, world.ctx)?.state).toBe('cancelled')
      expect(world.helper.batchParseStatus(other, 0, world.ctx)?.state).toBe('cancelled')
    })
  } finally {
    release.resolve()
    await world.dispose()
  }
})

it('stops at the next file admission while keeping the previous committed artifact', async () => {
  const second = deferred<void>()
  const release = deferred<void>()
  const world = await parseJobsFixture()
  const registry = await workspace(world)
  const get = world.persistence.get.bind(world.persistence)
  let reads = 0
  vi.spyOn(world.persistence, 'get').mockImplementation(async (...args) => {
    if (++reads === 2) {
      second.resolve()
      await release.promise
    }
    return await get(...args)
  })
  try {
    await world.helper.startBatchParse(
      sessionId,
      randomUUID(),
      'binding',
      () => targets,
      parseSignal(),
      world.ctx,
    )
    await second.promise
    expect(world.ctx.jobs.list(sessionId).map(({ status }) => status)).toEqual(['completed'])
    await registry.archiveSession(sessionId, { stopActivity: true })
    release.resolve()
    await vi.waitFor(() =>
      expect(world.helper.batchParseStatus(sessionId, 0, world.ctx)).toMatchObject({
        state: 'cancelled',
        parsed: 1,
        skipped: 1,
      }),
    )
    expect(world.execute).toHaveBeenCalledTimes(1)
  } finally {
    release.resolve()
    await world.dispose()
  }
})

it('leaves a second session’s matching parse running when archiving the batch owner', async () => {
  const entered = deferred<void>()
  const release = deferred<void>()
  let sharedSignal: AbortSignal | undefined
  const world = await parseJobsFixture({
    execute: async (request) => {
      sharedSignal = request.signal
      entered.resolve()
      await release.promise
      return parsedResult(request)
    },
  })
  const registry = await workspace(world)
  const other = SessionId('parse-other')
  try {
    await world.helper.startBatchParse(
      sessionId,
      randomUUID(),
      'binding',
      () => targets,
      parseSignal(),
      world.ctx,
    )
    await entered.promise
    const job = await world.helper.startDocumentParse(
      {
        sessionId: other,
        operationId: randomUUID(),
        action: 'parse',
        target: { kind: 'attachment', ref: targets[0]!.ref },
      },
      parseSignal(),
      world.ctx,
    )
    await registry.archiveSession(sessionId, { stopActivity: true })
    await vi.waitFor(() =>
      expect(world.helper.batchParseStatus(sessionId, 0, world.ctx)?.state).toBe('cancelled'),
    )
    expect(sharedSignal?.aborted).toBe(false)
    release.resolve()
    await expect(world.ctx.jobs.wait(JobId(job.jobId), 5000, other)).resolves.toMatchObject({
      status: 'completed',
    })
  } finally {
    release.resolve()
    await world.dispose()
  }
})

it('clears batch and rebuild state when a session is permanently deleted', async () => {
  const release = deferred<void>()
  const bothEntered = deferred<void>()
  const rebuildEntered = deferred<void>()
  const rebuildAborted = deferred<void>()
  const signals: AbortSignal[] = []
  let rebuildSignal: AbortSignal | undefined
  const world = await parseJobsFixture({
    execute: async (request) => {
      signals.push(request.signal)
      if (signals.length === 2) bothEntered.resolve()
      await release.promise
      return parsedResult(request)
    },
  })
  const other = SessionId('parse-other')
  const otherTargets = [{ ref: attachmentRef('ATTACH03'), title: 'Third PDF' }]
  const watchAbort = new AbortController()
  let watcher: AsyncIterator<{ batch: unknown }> | undefined
  try {
    await world.helper.startBatchParse(
      sessionId,
      randomUUID(),
      'binding',
      () => targets,
      parseSignal(),
      world.ctx,
    )
    await world.helper.startBatchParse(
      other,
      randomUUID(),
      'binding',
      () => otherTargets,
      parseSignal(),
      world.ctx,
    )
    await bothEntered.promise
    const { jobId } = await world.helper.startIndexRebuild(
      sessionId,
      'current-root',
      async (signal) => {
        rebuildSignal = signal
        rebuildEntered.resolve()
        await new Promise<never>((_, reject) => {
          signal.addEventListener(
            'abort',
            () => {
              rebuildAborted.resolve()
              reject(signal.reason)
            },
            { once: true },
          )
        })
      },
      parseSignal(),
      world.ctx,
    )
    await rebuildEntered.promise
    watcher = world.helper
      .watchBatchParse(sessionId, watchAbort.signal, world.ctx)
      [Symbol.asyncIterator]()
    const first = await watcher.next()
    expect(first.value.batch).not.toBeNull()

    await world.ctx.parallel('workspace/session-deleted', { sessionIds: [sessionId] })

    expect(world.helper.batchParseStatus(sessionId, 0, world.ctx)).toBeNull()
    expect(world.helper.indexRebuildStatus(sessionId, 'current-root')).toBeUndefined()
    expect(signals).toHaveLength(2)
    expect(signals.filter((signal) => signal.aborted)).toHaveLength(1)
    expect(signals.some((signal) => !signal.aborted)).toBe(true)
    expect(world.helper.batchParseStatus(other, 0, world.ctx)?.state).toBe('running')
    await rebuildAborted.promise
    expect(rebuildSignal?.aborted).toBe(true)
    await expect(world.ctx.jobs.wait(JobId(jobId), 5000, sessionId)).resolves.toMatchObject({
      status: 'killed',
    })
    await expect(watcher.next()).resolves.toMatchObject({ value: { batch: null } })

    const unknown = SessionId('parse-unknown')
    await world.ctx.parallel('workspace/session-deleted', { sessionIds: [unknown] })
    expect(world.helper.batchParseStatus(unknown, 0, world.ctx)).toBeNull()
    expect(world.helper.batchParseStatus(other, 0, world.ctx)?.state).toBe('running')
  } finally {
    release.resolve()
    watchAbort.abort()
    await watcher?.return?.()
    await world.dispose()
  }
})
