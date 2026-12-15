/**
 * `ZoteroJobRunner.waitOrPromote`'s cancellation and kill arms: the caller
 * abort, a job already stopping, and the terminal killed/failed fallbacks,
 * against the real `LocalJobRegistry`.
 */

import { deferred } from '../helpers/sync.js'
import { describe, expect, it, vi } from 'vitest'
import { ZoteroJobRunner } from '../../src/job-runner.js'
import { fakeExec, OWNER, ownerOf, registryOf } from '../helpers/job-runner-fixtures.js'

describe('ZoteroJobRunner.waitOrPromote cancellation', () => {
  it('throws toolAborted if caller signal is already aborted before waiting', async () => {
    const jobs = await registryOf()
    const runner = new ZoteroJobRunner(() => jobs.registry)
    const controller = new AbortController()
    controller.abort()

    await expect(
      runner.waitOrPromote(
        {
          label: 'already aborted',
          exec: fakeExec(controller.signal),
          run: async () => 'result',
        },
        4000,
      ),
    ).rejects.toThrowError(/tool call aborted/)
  })

  it('waits for the producer to settle before removing a cancelled foreground job', async () => {
    const jobs = await registryOf()
    jobs.agentOf(OWNER)
    const runner = new ZoteroJobRunner(() => jobs.registry)
    const controller = new AbortController()
    const release = deferred<void>()
    const producerSignalReady = deferred<AbortSignal>()
    const producerAborted = deferred<void>()
    const pending = runner.waitOrPromote(
      {
        label: 'cancelled foreground',
        exec: fakeExec(controller.signal),
        run: async (signal) => {
          producerSignalReady.resolve(signal)
          signal.addEventListener('abort', () => producerAborted.resolve(), { once: true })
          await new Promise<void>((resolve) => {
            signal.addEventListener('abort', () => resolve(), { once: true })
          })
          await release.promise
          throw new Error('aborted')
        },
      },
      1000,
    )
    let settled = false
    void pending
      .finally(() => {
        settled = true
      })
      .catch(() => {})
    const producerSignal = await producerSignalReady.promise
    controller.abort()
    await producerAborted.promise

    expect(producerSignal.aborted).toBe(true)
    await Promise.resolve()
    expect(settled).toBe(false)

    release.resolve()
    await expect(pending).rejects.toThrowError(/tool call aborted/)
    expect(settled).toBe(true)
    await vi.waitFor(() => expect(jobs.registry.list(ownerOf(true))).toHaveLength(0))
  })

  it('aborts the producer signal when the registry kills the job', async () => {
    const jobs = await registryOf()
    jobs.agentOf(OWNER)
    const runner = new ZoteroJobRunner(() => jobs.registry)
    const producerSignalReady = deferred<AbortSignal>()

    const { id } = runner.start({
      label: 'killed producer',
      exec: fakeExec(),
      run: async (signal) => {
        producerSignalReady.resolve(signal)
        await new Promise<void>((_, reject) => {
          signal.addEventListener('abort', () => reject(new Error('aborted')))
        })
      },
    })

    const producerSignal = await producerSignalReady.promise
    expect(producerSignal.aborted).toBe(false)

    // The registry's kill must reach the `cancel` hook the runner registered,
    // which aborts the producer's signal. Without that hook the producer would
    // keep running and the cancellation wait would never settle.
    expect(jobs.registry.kill(id, ownerOf(true))).toBe('requested')
    await vi.waitFor(() => expect(producerSignal.aborted).toBe(true))

    const view = await jobs.settled(id, OWNER)
    expect(view.status).toBe('killed')
  })

  it('settles as killed with default reason when cancel has no arguments', async () => {
    const jobs = await registryOf()
    jobs.agentOf(OWNER)
    const runner = new ZoteroJobRunner(() => jobs.registry)

    const { id } = runner.start({
      label: 'default cancel',
      exec: fakeExec(),
      run: async (signal) => {
        await new Promise<void>((_, reject) => {
          signal.addEventListener('abort', () => reject(new Error('aborted')))
        })
      },
    })

    expect(jobs.registry.kill(id, ownerOf(true))).toBe('requested')
    const view = await jobs.settled(id, OWNER)
    expect(view.status).toBe('killed')
    expect(view.detail).toBe('Job cancelled by user')
  })

  it('settles as killed with the reason the contract carries', async () => {
    const jobs = await registryOf()
    jobs.agentOf(OWNER)
    const runner = new ZoteroJobRunner(() => jobs.registry)

    const { id } = runner.start({
      label: 'error cancel',
      exec: fakeExec(),
      run: async (signal) => {
        await new Promise<void>((_, reject) => {
          signal.addEventListener('abort', () => reject(new Error('aborted')))
        })
      },
    })

    expect(jobs.registry.kill(id, ownerOf(true), 'explicit error object')).toBe('requested')
    const view = await jobs.settled(id, OWNER)
    expect(view.status).toBe('killed')
    expect(view.detail).toContain('explicit error object')
  })

  it('promotes when job status is stopping', async () => {
    const jobs = await registryOf()
    jobs.agentOf(OWNER)
    const original = jobs.registry.wait.bind(jobs.registry)
    vi.spyOn(jobs.registry, 'wait').mockImplementation(async (id, timeoutMs, caller, signal) => {
      const view = await original(id, timeoutMs, caller, signal)
      return { ...view, status: 'stopping' }
    })
    const runner = new ZoteroJobRunner(() => jobs.registry)

    const outcome = await runner.waitOrPromote(
      {
        label: 'stopping test',
        exec: fakeExec(),
        run: async () => 'done',
      },
      1000,
    )

    expect(outcome.kind).toBe('promoted')
  })

  it('throws when the foreground job settles as killed before timeout', async () => {
    const jobs = await registryOf()
    jobs.agentOf(OWNER)
    const original = jobs.registry.wait.bind(jobs.registry)
    vi.spyOn(jobs.registry, 'wait').mockImplementation(async (id, timeoutMs, caller, signal) => {
      const view = await original(id, timeoutMs, caller, signal)
      return { ...view, status: 'killed', detail: 'remote kill' }
    })
    const runner = new ZoteroJobRunner(() => jobs.registry)

    await expect(
      runner.waitOrPromote(
        {
          label: 'killed export',
          exec: fakeExec(),
          run: async () => 'val',
        },
        1000,
      ),
    ).rejects.toMatchObject({
      code: 'ABORTED',
      name: 'AbortError',
    })
  })

  it('throws fallback error when killed without detail', async () => {
    const jobs = await registryOf()
    jobs.agentOf(OWNER)
    const original = jobs.registry.wait.bind(jobs.registry)
    vi.spyOn(jobs.registry, 'wait').mockImplementation(async (id, timeoutMs, caller, signal) => {
      const view = await original(id, timeoutMs, caller, signal)
      return { ...view, status: 'killed', detail: undefined }
    })
    const runner = new ZoteroJobRunner(() => jobs.registry)

    await expect(
      runner.waitOrPromote(
        {
          label: 'no detail kill',
          exec: fakeExec(),
          run: async () => 'val',
        },
        1000,
      ),
    ).rejects.toMatchObject({
      code: 'ABORTED',
      name: 'AbortError',
    })
  })
})

describe('ZoteroJobRunner.killAll settlement', () => {
  it('treats a kill that loses the settlement race as already gone', async () => {
    const release = deferred<void>()
    const registry = {
      start: (spec: {
        run: (job: { id: string; updateProgress: () => void; append: () => void }) => unknown
      }) => {
        spec.run({ id: 'race-job', updateProgress: () => {}, append: () => {} })
        return 'race-job'
      },
      kill: () => {
        throw new Error('job already settled')
      },
    }
    const runner = new ZoteroJobRunner(() => registry as never)
    runner.start({
      label: 'race',
      exec: fakeExec(),
      run: async () => {
        await release.promise
        return 'done'
      },
    })

    const killing = runner.killAll('service disposed')
    release.resolve()
    await expect(killing).resolves.toBeUndefined()
  })
})
