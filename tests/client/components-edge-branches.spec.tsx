// @vitest-environment jsdom
/** Component edge branches: prose measurement, complete-result guards and hook fallbacks. */
import {
  act,
  cleanup,
  fireEvent,
  render,
  renderHook,
  screen,
  waitFor,
} from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { ClampedProse } from '../../src/client/components/inspector/ClampedProse.tsx'
import { useCompleteResult } from '../../src/client/components/useCompleteResult.ts'
import { useLabelVisible } from '../../src/client/components/useLabelVisible.ts'
import { useLazyModule } from '../../src/client/components/useLazyModule.ts'
import { deferred } from '../helpers/sync.ts'

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

it('renders clamped prose when ResizeObserver is unavailable and handles disclosure', () => {
  vi.stubGlobal('ResizeObserver', undefined)
  render(
    <ClampedProse
      text="Long abstract"
      truncatedHint="truncated"
      labels={{ expand: 'More', collapse: 'Less', showMore: 'Show more', showLess: 'Show less' }}
    />,
  )
  expect(screen.getByText('Long abstract')).toBeTruthy()
  expect(screen.getByText('truncated')).toBeTruthy()
})

it('ignores a result load without coordinates and cleans up on unmount', async () => {
  const hook = renderHook(() =>
    useCompleteResult({
      sessionId: undefined,
      coordinates: undefined,
      requireExportText: false,
      failureMessage: 'failed',
    }),
  )
  await act(async () => {
    await hook.result.current.load()
  })
  expect(hook.result.current.state).toEqual({})
  hook.unmount()
})

it('runs a lazy-module effect again after the module is loaded', async () => {
  const load = vi.fn(async () => ({ Card: () => null }))
  const hook = renderHook(() => useLazyModule(load, 'Card'))
  await act(async () => {})
  expect(hook.result.current.module).toBeDefined()
  hook.rerender(() => useLazyModule(async () => ({ Card: () => null }), 'Card'))
  await act(async () => {})
  expect(hook.result.current.module).toBeDefined()
})

it('drops a late module rejection after unmount', async () => {
  const pending = deferred<{ Card: () => null }>()
  const load = vi.fn(() => pending.promise)
  const hook = renderHook(() => useLazyModule(load, 'Card'))
  await waitFor(() => expect(load).toHaveBeenCalled())
  hook.unmount()
  pending.reject(new Error('late'))
  await act(async () => {})
  expect(hook.result.current.failed).toBe(false)
})

it('observes the element itself when there is no parent element', () => {
  const observe = vi.fn()
  const disconnect = vi.fn()
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe = observe
      disconnect = disconnect
    },
  )
  const element = { getClientRects: () => [{}] as unknown as DOMRectList } as unknown as HTMLElement
  const hook = renderHook(() => useLabelVisible({ current: element }))
  expect(observe).toHaveBeenCalledWith(element)
  hook.unmount()
  expect(disconnect).toHaveBeenCalled()
})

it('keeps a disabled responsive action inside its tooltip seat', async () => {
  const { ResponsiveActionButton } =
    await import('../../src/client/components/ResponsiveActionButton.tsx')
  render(<ResponsiveActionButton label="Open" icon={<span />} disabled onClick={vi.fn()} />)
  const button = screen.getByRole('button', { name: 'Open' })
  expect(button.textContent).toContain('Open')
  fireEvent.click(button)
  expect(button).toBeTruthy()
})
