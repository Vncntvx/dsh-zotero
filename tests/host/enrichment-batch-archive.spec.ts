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
    await world.ctx.parallel('workspace/session-stop', { sessionId })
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
