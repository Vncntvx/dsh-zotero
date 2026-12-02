import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { DRAWER_BELOW_PX, TOOLBAR_COMPACT_MAX_PX } from '../../../src/client/reader/layout.ts'

const stylesheet = readFileSync(
  new URL('../../../src/client/reader/reader.module.css', import.meta.url),
  'utf8',
)

describe('the Reader drawer breakpoint', () => {
  it('states the same breakpoints as the stylesheet', () => {
    const values = new Set(
      [...stylesheet.matchAll(/@container reader \((?:width < |max-width: )(\d+)px\)/g)].map(
        (match) => Number(match[1]),
      ),
    )
    expect([...values].sort()).toEqual([TOOLBAR_COMPACT_MAX_PX, DRAWER_BELOW_PX].sort())
  })
})

describe('the Reader panel scroll container', () => {
  it('reserves a stable gutter so expanding the abstract cannot reflow the column', () => {
    const rule = /\.readerPanelContent\s*\{([^}]*)\}/s.exec(stylesheet)?.[1]
    expect(rule).toBeDefined()
    expect(rule).toMatch(/overflow:\s*auto/)
    expect(rule).toMatch(/scrollbar-gutter:\s*stable/)
  })
})

describe('the Reader header hit-test layer', () => {
  it('paints and hit-tests the toolbar above every other layer in the pane', () => {
    const rule = /\.toolbar\s*\{([^}]*)\}/s.exec(stylesheet)?.[1]
    expect(rule).toBeDefined()
    expect(rule).toMatch(/position:\s*relative/)
    const header = Number(/z-index:\s*(\d+)/.exec(rule ?? '')?.[1])
    expect(header).toBeGreaterThan(0)
    const others = [...stylesheet.matchAll(/z-index:\s*(\d+)/g)]
      .map(([, value]) => Number(value))
      .filter((value) => value !== header)
    // Page overlays, panels, and the quote popover all sit under the header:
    // a control in the header can never lose a click to what it covers.
    expect(Math.max(...others)).toBeLessThan(header)
  })
})
