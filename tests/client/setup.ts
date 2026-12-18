import { beforeEach, vi } from 'vitest'

// React 19's `act` only flushes work while this flag is on; the jsdom lane
// renders React components, so every spec needs the test environment declared.
;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

/**
 * jsdom has no clipboard at all. The real `writeClipboard` primitive prefers
 * `navigator.clipboard.writeText` and only falls back to `execCommand` (which
 * jsdom also omits), so the platform seam is what a spec stubs — not the
 * primitive. Only the jsdom lane has `window`; Node lane specs keep the bare
 * runtime, which has a global `navigator` but no clipboard.
 */
export const clipboardWrites = vi.fn(async (_text: string): Promise<void> => {})
if (typeof window !== 'undefined') {
  Object.defineProperty(navigator, 'clipboard', {
    configurable: true,
    value: { writeText: (text: string) => clipboardWrites(text) },
  })
}

if (typeof window !== 'undefined') {
  beforeEach(() => {
    // A leftover range can replay selectionchange in the next test.
    window.getSelection()?.removeAllRanges()
    clipboardWrites.mockClear()
    clipboardWrites.mockImplementation(async () => {})
  })
}

// jsdom has no layout engine. Notify once so overflow probes can read fixture metrics.
class ResizeObserverStub implements ResizeObserver {
  constructor(private readonly callback: ResizeObserverCallback) {}
  observe(): void {
    this.callback([], this)
  }
  unobserve(): void {}
  disconnect(): void {}
}
// Install the shim directly: specs call vi.unstubAllGlobals() after each test,
// which would remove a vi.stubGlobal registration for every later test in the file.
if (typeof window !== 'undefined')
  Object.defineProperty(globalThis, 'ResizeObserver', {
    configurable: true,
    writable: true,
    value: ResizeObserverStub,
  })

/**
 * jsdom implements no element scrolling, so the filter strip's paging arrows
 * would throw on `scrollBy`; a minimal shim honors the left option the way
 * the engine would and dispatches the scroll event that recomputes the edge
 * arrows, so clicks move the strip in tests too. Only the jsdom lane has DOM
 * globals: the node-lane specs skip the shim entirely.
 */
if (typeof Element !== 'undefined' && typeof Element.prototype.scrollBy !== 'function') {
  Element.prototype.scrollBy = function scrollBy(this: Element, options: ScrollToOptions): void {
    this.scrollLeft += options.left ?? 0
    this.dispatchEvent(new Event('scroll'))
  } as unknown as typeof Element.prototype.scrollBy
}

// jsdom omits range geometry. Tests that exercise placement supply explicit rectangles.
if (typeof Range !== 'undefined') {
  if (typeof Range.prototype.getClientRects !== 'function')
    Object.defineProperty(Range.prototype, 'getClientRects', {
      configurable: true,
      value: () => [],
    })
  if (typeof Range.prototype.getBoundingClientRect !== 'function')
    Object.defineProperty(Range.prototype, 'getBoundingClientRect', {
      configurable: true,
      value: () => new DOMRect(),
    })
}
