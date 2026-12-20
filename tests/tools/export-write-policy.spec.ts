/**
 * `zotero_export.outputFile` follows the host filesystem write seam: it asks
 * the mounted `fs/write-intent` policy for a guard before replacing a file and
 * records the new version through `fs/observed`.
 */
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { SessionId } from '@deepseek-ai/dsh-session'
import { JobId } from '@deepseek-ai/dsh-jobs'
import { sandboxFixture } from '../helpers/sandbox-paths.ts'
import { setupHostLane, expectValue, type HostLane } from '../helpers/lanes/host-lane.ts'
import { prepareExport } from '../helpers/export-lane.ts'
import { composeRealJobs, type RealJobs } from '../helpers/real-jobs.ts'
import { batchJobIdOf as jobIdOf } from '../helpers/job-results.ts'
import { resultStorage } from '../helpers/result-storage.ts'
import { deferred } from '../helpers/sync.ts'

let lane: HostLane
let directory: string
let base: string
beforeEach(async () => {
  base = await sandboxFixture('.zotero-export-policy-')
  directory = join(base, 'workspace')
  await mkdir(directory)
  lane = await setupHostLane()
})
afterEach(async () => {
  await lane.teardown()
  await rm(base, { recursive: true, force: true })
})

const caller = SessionId('test-session')

async function jobsForBackground(background: boolean): Promise<RealJobs | undefined> {
  if (!background) return undefined
  const jobs = await composeRealJobs(lane.ctx)
  jobs.agentOf('test-session')
  return jobs
}

it.each([false, true])(
  'routes outputFile through the mounted write-intent policy and records the observation (background=%s)',
  async (background) => {
    const jobs = await jobsForBackground(background)
    const { invoke, session } = prepareExport(lane, directory)
    const intents: Array<{ target: unknown; actor: unknown }> = []
    const observed: Array<{ target: unknown; observation: unknown; actor: unknown }> = []
    const editIntent = vi.fn()
    const write = lane.ctx.fs.writeText.bind(lane.ctx.fs)
    const writes: Array<{ expected?: unknown }> = []
    const stat = vi.spyOn(lane.ctx.fs, 'stat')
    const lstat = vi.spyOn(lane.ctx.fs, 'lstat')
    vi.spyOn(lane.ctx.fs, 'writeText').mockImplementation(
      async (target, content, expected, signal, policy) => {
        writes.push({ expected })
        return write(target, content, expected, signal, policy)
      },
    )
    lane.ctx.on('fs/write-intent', async (target, actor) => {
      intents.push({ target, actor })
      return { kind: 'createIfAbsent' as const }
    })
    lane.ctx.on('fs/edit-intent', async (_target, _actor, next) => {
      editIntent()
      return next()
    })
    lane.ctx.on('fs/observed', (target, observation, actor) => {
      observed.push({ target, observation, actor })
    })

    const batch = await invoke(background)
    expectValue(batch.results[0]!.result, 'zotero_export')
    if (background) {
      const outcome = await jobs!.settled(JobId(jobIdOf(batch)), caller)
      expect(outcome.status).toBe('completed')
    }

    expect(intents).toHaveLength(1)
    expect((intents[0]!.actor as { agent?: { session?: unknown } }).agent?.session).toBe(session)
    expect(writes).toHaveLength(1)
    expect(writes[0]!.expected).toEqual({ kind: 'createIfAbsent' })
    expect(editIntent).not.toHaveBeenCalled()
    expect(stat).not.toHaveBeenCalled()
    expect(lstat).not.toHaveBeenCalled()
    expect(observed).toHaveLength(1)
    expect(observed[0]!.observation).toEqual({ kind: 'present', version: expect.any(String) })
    expect((observed[0]!.actor as { agent?: { session?: unknown } }).agent?.session).toBe(session)
    expect(await readFile(join(directory, 'references.ris'), 'utf8')).toContain('TY  - JOUR')
  },
)

it.each([false, true])(
  'refuses an overwrite the mounted write policy denies, leaving the file intact (background=%s)',
  async (background) => {
    const jobs = await jobsForBackground(background)
    const storage = resultStorage(lane.ctx)
    const existing = join(directory, 'references.ris')
    await writeFile(existing, 'keep me\n')
    const { invoke } = prepareExport(lane, directory)
    const observed = vi.fn()
    lane.ctx.on('fs/write-intent', async () => ({ kind: 'createIfAbsent' as const }))
    lane.ctx.on('fs/observed', observed)

    const batch = await invoke(background)
    if (background) {
      const outcome = await jobs!.settled(JobId(jobIdOf(batch)), caller)
      expect(outcome.status).toBe('failed')
      expect(outcome.detail).toContain('without reading it first')
    } else {
      const result = batch.results[0]!.result
      expect(result.isError).toBe(true)
      if (result.isError) expect(result.error?.info).toMatchObject({ code: 'FS_NOT_OBSERVED' })
    }
    expect(await readFile(existing, 'utf8')).toBe('keep me\n')
    expect(observed).not.toHaveBeenCalled()
    expect(storage.save).not.toHaveBeenCalled()
  },
)

it('surfaces a stale version from the mounted write policy without touching the file', async () => {
  const existing = join(directory, 'references.ris')
  await writeFile(existing, 'old\n')
  const { invoke } = prepareExport(lane, directory)
  lane.ctx.on('fs/write-intent', async () => ({
    kind: 'replaceIfVersion' as const,
    version: 'stale' as never,
  }))

  const batch = await invoke(false)
  const result = batch.results[0]!.result
  expect(result.isError).toBe(true)
  if (result.isError) expect(result.error?.info).toMatchObject({ code: 'FS_STALE_VERSION' })
  expect(await readFile(existing, 'utf8')).toBe('old\n')
})

it('aborts before writing when cancellation arrives during the write-intent decision', async () => {
  const { invoke } = prepareExport(lane, directory)
  const entered = deferred<void>()
  const release = deferred<void>()
  lane.ctx.on('fs/write-intent', async () => {
    entered.resolve()
    await release.promise
    return { kind: 'createIfAbsent' as const }
  })
  const write = vi.spyOn(lane.ctx.fs, 'writeText')
  const controller = new AbortController()
  const pending = invoke(false, controller.signal)
  await entered.promise
  controller.abort()
  release.resolve()
  const batch = await pending
  expect(batch.results[0]!.result.isError).toBe(true)
  expect(write).not.toHaveBeenCalled()
  await expect(readFile(join(directory, 'references.ris'), 'utf8')).rejects.toMatchObject({
    code: 'ENOENT',
  })
})

it('writes unconditionally with no mounted policy and still records the observation', async () => {
  const { invoke } = prepareExport(lane, directory)
  const write = vi.spyOn(lane.ctx.fs, 'writeText')
  const observed = vi.fn()
  lane.ctx.on('fs/observed', observed)

  const batch = await invoke(false)
  const result = expectValue(batch.results[0]!.result, 'zotero_export')
  expect(write).toHaveBeenCalledTimes(1)
  expect(write.mock.calls[0]![2]).toBeUndefined()
  expect(observed).toHaveBeenCalledTimes(1)
  expect(observed.mock.calls[0]![1]).toEqual({ kind: 'present', version: expect.any(String) })
  expect(result.value).toMatchObject({
    outputFile: join(directory, 'references.ris'),
    outputFileOperation: 'create',
    outputFileDiff: { added: 2, removed: 0 },
  })
  expect(result.meta).toMatchObject({
    outputFile: join(directory, 'references.ris'),
    outputFileOperation: 'create',
    outputFileDiff: { added: 2, removed: 0 },
  })
  expect(await readFile(join(directory, 'references.ris'), 'utf8')).toContain('TY  - JOUR')
})

it('reports an overwritten export target and its line diff summary in value and card meta', async () => {
  const existing = join(directory, 'references.ris')
  await writeFile(existing, 'old line\n')
  const { invoke } = prepareExport(lane, directory)
  const target = await lane.ctx.fs.resolve('references.ris', { cwd: directory })
  const info = await lane.ctx.fs.stat(target)
  if (info === undefined) throw new Error('fixture target missing')
  lane.ctx.on('fs/write-intent', async () => ({
    kind: 'replaceIfVersion' as const,
    version: info.version,
  }))

  const batch = await invoke(false)
  const result = expectValue(batch.results[0]!.result, 'zotero_export')
  expect(result.value).toMatchObject({
    outputFile: existing,
    outputFileOperation: 'update',
    outputFileDiff: { added: 2, removed: 1 },
  })
  expect(result.meta).toMatchObject({
    outputFile: existing,
    outputFileOperation: 'update',
    outputFileDiff: { added: 2, removed: 1 },
  })
  expect(await readFile(existing, 'utf8')).toContain('TY  - JOUR')
})
