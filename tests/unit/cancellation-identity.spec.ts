/**
 * Every caller cancellation in the plugin carries one routable identity. The
 * client-safe racer and the host shared-operation path both expose the harness
 * `ABORTED` code under the `AbortError` name and preserve the caller's reason
 * as `cause`.
 */

import { HarnessError } from '@deepseek-ai/dsh-error'
import { TOOL_ABORTED } from '@deepseek-ai/dsh-tools'
import { describe, expect, it } from 'vitest'
import { abortError } from '../../src/abort-error.js'
import { awaitSharedOperation, type SharedOperation } from '../../src/concurrency.js'
import { raceWithSignal } from '../../src/race-signal.js'

describe('caller cancellation identity', () => {
  it('wraps an already-aborted signal in the shared AbortError identity', async () => {
    const controller = new AbortController()
    const reason = new Error('stop first')
    controller.abort(reason)
    const untouched = Promise.resolve('unused')
    await expect(raceWithSignal(untouched, controller.signal)).rejects.toMatchObject({
      name: 'AbortError',
      code: TOOL_ABORTED,
      message: 'stop first',
      cause: reason,
    })
  })

  it('uses the same identity when the abort arrives mid-wait', async () => {
    const controller = new AbortController()
    const reason = new Error('cut short')
    const pending = raceWithSignal(new Promise(() => undefined), controller.signal)
    controller.abort(reason)
    await expect(pending).rejects.toMatchObject({
      name: 'AbortError',
      code: TOOL_ABORTED,
      message: 'cut short',
      cause: reason,
    })
  })

  it('keeps one waiter cancellation out of the other waiter result', async () => {
    const controller = new AbortController()
    let settle!: (value: string) => void
    const operation: SharedOperation<string> = {
      controller,
      promise: new Promise((resolve) => {
        settle = resolve
      }),
      waiters: 0,
      settled: false,
    }
    const cancelled = new AbortController()
    const first = awaitSharedOperation(operation, cancelled.signal)
    const second = awaitSharedOperation(operation, undefined)
    const reason = new Error('caller left')
    cancelled.abort(reason)
    await expect(first).rejects.toMatchObject({
      name: 'AbortError',
      code: TOOL_ABORTED,
      message: 'tool call aborted',
      cause: reason,
    })
    expect(controller.signal.aborted).toBe(false)
    settle('still here')
    await expect(second).resolves.toBe('still here')
  })

  it('reuses an error that already carries the cancellation code', () => {
    const original = new HarnessError('already cancelled', TOOL_ABORTED)
    expect(abortError(undefined, original)).toBe(original)
  })

  it('keeps an abort reason that already carries the cancellation code', async () => {
    // The reason already identifies itself as a cancellation, so wrapping it
    // would hide the caller's own error object behind a new one.
    const controller = new AbortController()
    const reason = new HarnessError('already cancelled', TOOL_ABORTED)
    controller.abort(reason)
    await expect(raceWithSignal(Promise.resolve('unused'), controller.signal)).rejects.toBe(reason)
  })

  it('reports the canonical text when the abort reason is not an error', async () => {
    const controller = new AbortController()
    controller.abort('plain reason')
    await expect(
      raceWithSignal(Promise.resolve('unused'), controller.signal),
    ).rejects.toMatchObject({
      name: 'AbortError',
      code: TOOL_ABORTED,
      message: 'tool call aborted',
      cause: 'plain reason',
    })
  })
})
