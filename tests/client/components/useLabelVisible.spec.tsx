// @vitest-environment jsdom
/**
 * The hook measures label boxes on mount and container resize, so a tooltip
 * can follow the control into its icon-only state.
 * @module tests/client/components/useLabelVisible
 */

import { act, renderHook } from '@testing-library/react'
import { createRef } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { useLabelVisible } from '../../../src/client/components/useLabelVisible.ts'

type Measure = () => void

const observers: Measure[] = []

/** A label node the hook can observe; renderHook mounts it outside the tree. */
function mountLabel(): HTMLElement {
  const label = document.createElement('span')
  label.textContent = 'label'
  const button = document.createElement('button')
  button.append(label)
  document.body.append(button)
  return label
}

class RecordingObserver implements ResizeObserver {
  constructor(private readonly callback: ResizeObserverCallback) {}
  observe(): void {
    observers.push(() => this.callback([], this))
  }
  unobserve(): void {}
  disconnect(): void {}
}

afterEach(() => {
  observers.length = 0
  document.body.replaceChildren()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

describe('useLabelVisible', () => {
  it('treats a laid-out label as visible', () => {
    const label = mountLabel()
    const ref = createRef<HTMLElement>()
    ref.current = label
    vi.spyOn(label, 'getClientRects').mockReturnValue([{}] as unknown as DOMRectList)
    const { result } = renderHook(() => useLabelVisible(ref))
    expect(result.current).toBe(true)
  })

  it('treats a hidden label as not visible and follows a resize back', () => {
    const label = mountLabel()
    const ref = createRef<HTMLElement>()
    ref.current = label
    let rects: DOMRectList = [] as unknown as DOMRectList
    vi.spyOn(label, 'getClientRects').mockImplementation(() => rects)
    vi.stubGlobal('ResizeObserver', RecordingObserver)
    const { result } = renderHook(() => useLabelVisible(ref))

    expect(result.current).toBe(false)
    expect(observers.length).toBe(1)
    rects = [{}] as unknown as DOMRectList
    for (const measure of observers) act(() => measure())
    expect(result.current).toBe(true)
  })

  it('keeps the reported state when ResizeObserver is unavailable', () => {
    const label = mountLabel()
    const ref = createRef<HTMLElement>()
    ref.current = label
    vi.spyOn(label, 'getClientRects').mockReturnValue([] as unknown as DOMRectList)
    vi.stubGlobal('ResizeObserver', undefined)
    const { result } = renderHook(() => useLabelVisible(ref))
    expect(result.current).toBe(false)
  })

  it('disconnects the observer on unmount', () => {
    const label = mountLabel()
    const ref = createRef<HTMLElement>()
    ref.current = label
    const disconnect = vi.fn()
    vi.stubGlobal(
      'ResizeObserver',
      class implements ResizeObserver {
        constructor(_callback: ResizeObserverCallback) {}
        observe(): void {}
        unobserve(): void {}
        disconnect = disconnect
      },
    )
    const { unmount } = renderHook(() => useLabelVisible(ref))
    unmount()
    expect(disconnect).toHaveBeenCalled()
  })
})
