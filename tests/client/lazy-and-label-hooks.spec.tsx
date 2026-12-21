// @vitest-environment jsdom
/** Deferred-module loading and label-visibility hooks across failure arms. */
import { act, renderHook, waitFor } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { useLabelVisible } from '../../src/client/components/useLabelVisible.ts'
import { useLazyModule } from '../../src/client/components/useLazyModule.ts'

afterEach(() => {
  vi.unstubAllGlobals()
})

it('loads a usable component and reports missing, malformed and rejecting modules', async () => {
  const load = vi.fn(async () => ({ Card: () => null }))
  const ok = renderHook(() => useLazyModule(load, 'Card'))
  await waitFor(() => expect(ok.result.current.module).toBeDefined())
  expect(ok.result.current.failed).toBe(false)

  const nonFunction = renderHook(() => useLazyModule(async () => ({ Card: 1 }), 'Card'))
  await waitFor(() => expect(nonFunction.result.current.failed).toBe(true))
  const empty = renderHook(() => useLazyModule(async () => null, 'Card' as never))
  await waitFor(() => expect(empty.result.current.failed).toBe(true))
  const rejecting = renderHook(() =>
    useLazyModule(async () => Promise.reject(new Error('boom')), 'Card' as never),
  )
  await waitFor(() => expect(rejecting.result.current.failed).toBe(true))
  const disabledLoad = vi.fn(async () => ({ Card: () => null }))
  const disabled = renderHook(() => useLazyModule(disabledLoad, 'Card', false))
  await act(async () => {})
  expect(disabledLoad).not.toHaveBeenCalled()
  expect(disabled.result.current.module).toBeUndefined()
})

it('tracks label visibility with and without a ResizeObserver', () => {
  const missing = renderHook(() => useLabelVisible({ current: null }))
  expect(missing.result.current).toBe(true)
  vi.stubGlobal('ResizeObserver', undefined)
  const element = document.createElement('button')
  const hidden = { getClientRects: () => [] as unknown as DOMRectList } as unknown as HTMLElement
  const noObserver = renderHook(() => useLabelVisible({ current: hidden }))
  expect(noObserver.result.current).toBe(false)
  const visible = {
    getClientRects: () => [{}] as unknown as DOMRectList,
    parentElement: element,
  } as unknown as HTMLElement
  const noObserverVisible = renderHook(() => useLabelVisible({ current: visible }))
  expect(noObserverVisible.result.current).toBe(true)
  const disconnect = vi.fn()
  const observe = vi.fn()
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe = observe
      disconnect = disconnect
    },
  )
  const withObserver = renderHook(() => useLabelVisible({ current: visible }))
  expect(withObserver.result.current).toBe(true)
  expect(observe).toHaveBeenCalledWith(element)
  withObserver.unmount()
  expect(disconnect).toHaveBeenCalled()
})
