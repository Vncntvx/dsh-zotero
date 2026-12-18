import { serveExportText } from '../helpers/server/export.ts'
import { sandboxFixture } from '../helpers/sandbox-paths.ts'
import { tmpdir } from 'node:os'
/** Export completion includes atomic file publication and durable result delivery. */
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { ToolCallId } from '@deepseek-ai/dsh-llm'
import { SandboxedFileSystem } from '@deepseek-ai/dsh-fs-sandbox'
import { mkdir, mkdtemp, readFile, realpath, rm, symlink } from 'node:fs/promises'
import { join } from 'node:path'
import { setupHostLane, expectValue, type HostLane } from '../helpers/lanes/host-lane.ts'
import { JobId } from '@deepseek-ai/dsh-jobs'
import { SessionId } from '@deepseek-ai/dsh-session'
import { composeRealJobs, type RealJobs } from '../helpers/real-jobs.ts'
import { batchJobIdOf as jobIdOf } from '../helpers/job-results.ts'
import { resultStorage } from '../helpers/result-storage.ts'
import { deferred } from '../helpers/sync.ts'

let lane: HostLane
let directory: string
let base: string
beforeEach(async () => {
  base = await sandboxFixture('.zotero-export-')
  directory = join(base, 'workspace')
  await mkdir(directory)
  await mkdir(join(base, 'outside'))
  lane = await setupHostLane()
})
afterEach(async () => {
  await lane.teardown()
  await rm(base, { recursive: true, force: true })
})

function prepare(
  mode: 'read-only' | 'workspace-write' = 'workspace-write',
  outputFile = 'references.ris',
  initialHost?: { readonly id: string; readonly cwd: string },
) {
  const append = vi.fn()
  const session = {
    header: { id: 'delivery-session', cwd: directory },
    append,
    seq: 0,
    snapshotEvents: () => [],
    readonlyView: () => session,
  }
  const policy = vi.fn(() => ({ mode, workspaceRoot: directory }))
  // External service stubs model the owning session and its policy; the actual
  // filesystem below performs atomic writes and enforces this policy.
  lane.ctx.provide('sandboxPolicy', { defaultMode: 'workspace-write', resolve: policy } as never)
  new SandboxedFileSystem(lane.ctx, { cwd: directory, diffBasisMaxBytes: 1024 * 1024 })
  let host = initialHost
  lane.ctx.provide('workingDirectory', {
    ensure: async () => directory,
    host: () => host,
  } as never)
  const setHost = (next: { readonly id: string; readonly cwd: string } | undefined) => {
    host = next
  }
  serveExportText(lane.mock, 'TY  - JOUR\n' + 'x'.repeat(17_000))
  if (!lane.ctx.get('attachments')) resultStorage(lane.ctx)
  const saveText = vi.fn(async () => ({
    locator: 'spill://export',
    bytes: 17011,
    retrievalHint: 'read spill',
  }))
  lane.ctx.provide('spillStore', { saveText } as never)
  const invoke = (background: boolean, signal = new AbortController().signal) =>
    lane.ctx.tools.execute({
      calls: [
        {
          type: 'tool-call',
          id: ToolCallId('delivery-call'),
          name: 'zotero_export',
          arguments: JSON.stringify({
            refs: ['zotero://user/0/item/ABCD1234'],
            format: 'ris',
            outputFile,
            ...(background ? { run_in_background: true } : {}),
          }),
        },
      ],
      signal,
      agent: { session } as never,
    })
  return { append, policy, saveText, session, invoke, setHost }
}

/** The owner session every lane call carries. */
const caller = SessionId('test-session')

it.each([false, true])(
  'writes exactly once and leaves delivery to the present tool (background=%s)',
  async (background) => {
    const storage = resultStorage(lane.ctx)
    const jobs: RealJobs = await composeRealJobs(lane.ctx)
    jobs.agentOf('test-session')
    const { append, policy, saveText, session, invoke } = prepare()
    const batch = await invoke(background)
    const result = expectValue(batch.results[0]!.result, 'zotero_export')
    if (background) {
      const jobId = jobIdOf(batch)
      const outcome = await jobs.settled(JobId(jobId), caller)
      expect(outcome.status).toBe('completed')
      expect(jobs.registry.read(JobId(jobId), caller).result).toContain('full result persisted')
    } else {
      expect(result.content.some((block) => block.type === 'file')).toBe(true)
    }
    expect(await readFile(join(directory, 'references.ris'), 'utf8')).toContain('TY  - JOUR')
    expect(policy).toHaveBeenCalledWith({ session })
    // The harness present tool is the only producer of deliverables/presented.
    expect(append).not.toHaveBeenCalled()
    expect(saveText).not.toHaveBeenCalled()
    expect(storage.save).toHaveBeenCalledTimes(1)
    const persisted = JSON.parse(new TextDecoder().decode([...storage.files.values()][0])) as {
      data: { outputFile?: string; delivered?: boolean }
    }
    expect(persisted.data).toMatchObject({
      outputFile: join(directory, 'references.ris'),
    })
    expect(persisted.data).not.toHaveProperty('delivered')
  },
)

it('reports failed result delivery while preserving an already published export file', async () => {
  const storage = resultStorage(lane.ctx)
  storage.save.mockRejectedValueOnce(new Error('store unavailable'))
  const jobs: RealJobs = await composeRealJobs(lane.ctx)
  jobs.agentOf('test-session')
  const { append, invoke } = prepare()
  const batch = await invoke(true)
  expectValue(batch.results[0]!.result, 'zotero_export')

  const jobId = jobIdOf(batch)
  const outcome = await jobs.settled(JobId(jobId), caller)
  expect(outcome.status).toBe('failed')
  expect(outcome.detail).toContain('store unavailable')
  expect(jobs.registry.read(JobId(jobId), caller).result).toBeUndefined()
  expect(await readFile(join(directory, 'references.ris'), 'utf8')).toContain('TY  - JOUR')
  expect(append).not.toHaveBeenCalled()
  expect(
    lane.ctx.zotero.diagnostics
      .snapshot(50)
      .entries.some((entry) => entry.event === 'job.outcome' && entry.level === 'error'),
  ).toBe(true)
})

it('session read-only rejects a deployment-writable filesystem without delivery', async () => {
  const { append, saveText, invoke } = prepare('read-only')
  const batch = await invoke(false)
  expect(batch.results[0]!.result.isError).toBe(true)
  await expect(readFile(join(directory, 'references.ris'))).rejects.toMatchObject({
    code: 'ENOENT',
  })
  expect(append).not.toHaveBeenCalled()
  expect(saveText).not.toHaveBeenCalled()
})

it.each([true, false])(
  'waits for file publication and survives caller cancellation (explicit background=%s)',
  async (background) => {
    await lane.teardown()
    lane = await setupHostLane({ foregroundWaitMs: 1 })
    const jobs: RealJobs = await composeRealJobs(lane.ctx)
    jobs.agentOf('test-session')
    const { append, invoke } = prepare()
    const writing = deferred<void>()
    const release = deferred<void>()
    const fs = lane.ctx.fs
    const write = fs.writeText.bind(fs)
    vi.spyOn(fs, 'writeText').mockImplementation(async (...args) => {
      writing.resolve()
      await release.promise
      return write(...args)
    })
    const cancellation = new AbortController()
    const batch = await invoke(background, cancellation.signal)
    await writing.promise
    cancellation.abort()
    const jobId = jobIdOf(batch)
    expect(jobs.registry.get(JobId(jobId), caller).status).toBe('running')
    expect(append).not.toHaveBeenCalled()
    release.resolve()
    expect((await jobs.settled(JobId(jobId), caller)).status).toBe('completed')
    expect(append).not.toHaveBeenCalled()
  },
)

it.each(['absolute', 'relative', 'symlink'])(
  'refuses %s escape from the session root',
  async (kind) => {
    const outside = join(base, 'outside', 'references.ris')
    await symlink(join(base, 'outside'), join(directory, 'escape'))
    const target =
      kind === 'absolute'
        ? outside
        : kind === 'relative'
          ? '../outside/references.ris'
          : 'escape/references.ris'
    const { invoke, append } = prepare('workspace-write', target)
    const batch = await invoke(false)
    expect(batch.results[0]!.result.isError).toBe(true)
    await expect(readFile(outside)).rejects.toMatchObject({ code: 'ENOENT' })
    expect(append).not.toHaveBeenCalled()
  },
)

it('job cancellation before export settles prevents writing and delivery', async () => {
  const jobs: RealJobs = await composeRealJobs(lane.ctx)
  jobs.agentOf('test-session')
  const { append, invoke } = prepare()
  const exporting = deferred<void>()
  const release = deferred<void>()
  vi.spyOn(lane.ctx.zotero, 'export').mockImplementation(async (_request, signal) => {
    exporting.resolve()
    await release.promise
    signal?.throwIfAborted()
    return { format: 'bibliography', text: 'cancelled export' }
  })
  const write = vi.spyOn(lane.ctx.fs, 'writeText')
  const batch = await invoke(true)
  await exporting.promise
  const jobId = JobId(jobIdOf(batch))
  expect(jobs.registry.kill(jobId, caller, 'test cancellation')).toBe('requested')
  release.resolve()
  expect((await jobs.settled(jobId, caller)).status).toBe('killed')
  expect(write).not.toHaveBeenCalled()
  expect(append).not.toHaveBeenCalled()
})

it('rejects outputFile on a remote execution host before export', async () => {
  const exported = vi.spyOn(lane.ctx.zotero, 'export')
  const { invoke } = prepare('workspace-write', 'references.ris', {
    id: 'remote-ssh',
    cwd: '/remote/workspace',
  })
  const batch = await invoke(false)
  const result = batch.results[0]!.result
  expect(result.isError).toBe(true)
  if (!result.isError) throw new Error('unreachable')
  expect((result.content[0] as { text: string }).text).toContain('remote-ssh')
  expect(result.error?.info).toMatchObject({ code: 'TOOL_CONTEXT_UNAVAILABLE' })
  expect(exported).not.toHaveBeenCalled()
  await expect(readFile(join(directory, 'references.ris'), 'utf8')).rejects.toMatchObject({
    code: 'ENOENT',
  })
})

it('rechecks the execution host before a background job writes', async () => {
  const storage = resultStorage(lane.ctx)
  const jobs: RealJobs = await composeRealJobs(lane.ctx)
  jobs.agentOf('test-session')
  const { invoke, setHost } = prepare()
  vi.spyOn(lane.ctx.zotero, 'export').mockImplementation(async () => {
    setHost({ id: 'remote-after-queue', cwd: '/remote/workspace' })
    return { format: 'bibliography', text: 'queued output' }
  })
  const batch = await invoke(true)
  expectValue(batch.results[0]!.result, 'zotero_export')
  const outcome = await jobs.settled(JobId(jobIdOf(batch)), caller)
  expect(outcome.status).toBe('failed')
  expect(outcome.detail).toContain('remote-after-queue')
  await expect(readFile(join(directory, 'references.ris'), 'utf8')).rejects.toMatchObject({
    code: 'ENOENT',
  })
  expect(storage.save).not.toHaveBeenCalled()
})

it.each([
  { format: 'citation', outputFile: 'citations.html' },
  { format: 'ris', outputFile: ' ' },
])('rejects invalid outputFile requests before export ($format)', async (args) => {
  const exported = vi.spyOn(lane.ctx.zotero, 'export')
  const result = await lane.runTool('zotero_export', {
    refs: ['zotero://user/0/item/ABCD1234'],
    ...args,
  })
  expect(result.isError).toBe(true)
  expect(exported).not.toHaveBeenCalled()
})
it('refuses outputFile without session services before export', async () => {
  const exported = vi.spyOn(lane.ctx.zotero, 'export')
  const result = await lane.runTool('zotero_export', {
    refs: ['zotero://user/0/item/ABCD1234'],
    format: 'ris',
    outputFile: 'references.ris',
  })
  expect(result.isError).toBe(true)
  expect(exported).not.toHaveBeenCalled()
})

it('permits an explicitly authorized platform temporary directory', async () => {
  const temporary = await realpath(await mkdtemp(join(tmpdir(), 'zotero-authorized-')))
  try {
    const target = join(temporary, 'references.ris')
    const { invoke } = prepare('workspace-write', target)
    const batch = await invoke(false)
    expect(batch.results[0]!.result.isError).toBe(false)
    expect(await readFile(target, 'utf8')).toContain('TY  - JOUR')
  } finally {
    await rm(temporary, { recursive: true, force: true })
  }
})
