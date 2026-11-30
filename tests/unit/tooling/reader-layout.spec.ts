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
