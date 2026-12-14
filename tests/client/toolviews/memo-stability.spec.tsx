// @vitest-environment jsdom
/**
 * The tool cards hand `DisclosureRow` stable props.
 *
 * The harness primitive is `memo`'d with a shallow prop comparison, and in a
 * long transcript most rows are collapsed: the case where an unstable prop
 * re-renders every card on every unrelated parent update and buys nothing.
 * A tool view that builds its `icon` inline defeats the memo for exactly that
 * case, because the collapsed body is otherwise prop-identical.
 *
 * The card list comes from the plugin's own registration table rather than a
 * copy of it, so a new tool cannot register a card this spec never renders.
 */

import { cleanup, render } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { REGISTRATIONS } from '../../../src/client/toolviews/index.ts'
import { mockT } from '../helpers/mock-translate.ts'
import { createToolViewProps } from '../helpers/mock-disclosure.ts'
import { settled } from '../helpers/blocks.ts'
import { canonicalToolArgs } from '../helpers/toolview-fixtures.ts'

const counter = vi.hoisted(() => ({ renders: 0 }))

// The real primitives bundle, with `DisclosureRow` wrapped in a counter *inside*
// its own memo boundary: the wrapper bails out exactly when the real component
// would, so the count measures the memo bails this spec is about while every
// rendered row is the real one.
vi.mock('@deepseek-ai/dsh-client-ui-primitives/client', async (importOriginal) => {
  const actual =
    await importOriginal<typeof import('@deepseek-ai/dsh-client-ui-primitives/client')>()
  const { memo, createElement } = await import('react')
  const Counted = memo(function Counted(props: React.ComponentProps<typeof actual.DisclosureRow>) {
    counter.renders += 1
    return createElement(actual.DisclosureRow, props)
  })
  return { ...actual, DisclosureRow: Counted }
})

/**
 * A collapsed disclosure whose `toggle` identity never moves, the way the
 * harness's own `useDisclosure` does (`useCallback`). The shared
 * `mockUseDisclosure` builds a fresh `vi.fn()` per call, which would defeat
 * the memo from the test side and hide the thing this spec measures.
 */
const stableCollapsed = (() => {
  const toggle = vi.fn()
  return () => ({
    expanded: false,
    toggle,
    expand: vi.fn(),
    collapse: vi.fn(),
    setExpanded: vi.fn(),
  })
})()

const ARGS = canonicalToolArgs()

describe('tool cards hand DisclosureRow stable props', () => {
  it("registers a card for every one of the plugin's tools, and each holds its memo", () => {
    expect(Object.keys(ARGS).sort()).toEqual(REGISTRATIONS.map(([name]) => name).sort())

    for (const [toolName, View] of REGISTRATIONS) {
      const block = settled({
        call: { name: toolName, argsRaw: JSON.stringify(ARGS[toolName] ?? {}) },
        content: [{ type: 'text', text: 'result text' }],
      })
      const props = createToolViewProps({
        callId: 'c1',
        toolName,
        phase: 'result',
        block,
        useDisclosure: stableCollapsed,
        t: mockT,
      })
      const before = counter.renders
      const { rerender, unmount } = render(<View {...props} />)
      expect(counter.renders - before, toolName).toBe(1)

      // A parent re-render with the identical call is the streaming case: the
      // card's own facts have not moved, so the memo must hold.
      rerender(<View {...props} />)
      expect(counter.renders - before, toolName).toBe(1)
      unmount()
    }
  })
})

afterEach(() => {
  cleanup()
  vi.clearAllMocks()
})
