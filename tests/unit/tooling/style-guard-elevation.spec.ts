import { describe, expect, it } from 'vitest'
import { elevationBorderViolations, type StyleSource } from '../../../scripts/style-guard.mjs'

const sheet = (css: string): StyleSource => ({ file: 'reader.module.css', css })

describe('elevationBorderViolations', () => {
  it('rejects a non-zero border paired with an elevation shadow', () => {
    expect(
      elevationBorderViolations(
        sheet(
          '.floatBar { border: 0.5px solid var(--dsw-alias-border-l4); box-shadow: var(--dsw-elevation-prominent); }',
        ),
      ),
    ).toHaveLength(1)
  })

  it('admits border: 0 and an unshadowed neutral border', () => {
    expect(
      elevationBorderViolations(
        sheet(
          '.a { border: 0; box-shadow: var(--dsw-elevation-panel); } .b { border: 0.5px solid var(--dsw-alias-border-l4); }',
        ),
      ),
    ).toEqual([])
  })
})
