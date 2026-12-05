/**
 * Feature CSS takes the palette through resolved aliases. This suite exercises
 * the two theme-ownership guards: static palette steps and the presenter's
 * document attributes.
 * @module tests/unit/style-guard-theme
 */
import { describe, expect, it } from 'vitest'
import {
  type TokenPalette,
  STATIC_PALETTE_PREFIX,
  staticPaletteViolations,
  styleSources,
  styleViolations,
  themeAttributeViolations,
  themeSources,
} from '../../../scripts/style-guard.mjs'

/** One stylesheet, as the guards receive it. */
const sheet = (css: string) => ({ file: 'probe.module.css', css })

/** A palette that publishes the static step, so token resolution alone would accept it. */
const KNOWN = {
  dsw: ['--dsw-alias-label-primary', `${STATIC_PALETTE_PREFIX}blue-500`],
  dsh: [],
  ds: [],
} satisfies TokenPalette

describe('staticPaletteViolations', () => {
  it('fires on a step in a colour and inside a local custom property', () => {
    const css = [
      '.a { color: var(--dsw-static-blue-500); }',
      '.b { --tint: var(--dsw-static-blue-500); }',
    ].join('\n')
    const violations = staticPaletteViolations(sheet(css), KNOWN)
    expect(violations.map((violation) => violation.selector)).toEqual(['.a', '.b'])
    expect(violations[0]?.detail).toContain('--dsw-static-blue-500')
  })

  it('accepts the resolved alias and a step named only in a comment', () => {
    const css =
      '/* --dsw-static-blue-500 is the raw step */ .a { color: var(--dsw-alias-label-primary); }'
    expect(staticPaletteViolations(sheet(css), KNOWN)).toEqual([])
  })

  it('catches a step that token resolution alone lets through', () => {
    const css = '.a { color: var(--dsw-static-blue-500); }'
    expect(styleViolations([sheet(css)], KNOWN).map((violation) => violation.detail)).toEqual([
      'color: var(--dsw-static-blue-500) names a static palette step',
    ])
  })
})

describe('themeAttributeViolations', () => {
  it('fires on the attribute in a selector, a dataset read, and a comment', () => {
    const violations = [
      { file: 'a.module.css', css: ':global(body[data-ds-dark-theme]) .a { top: 0; }' },
      { file: 'b.ts', css: 'const dark = document.body.dataset.dsDarkTheme !== undefined' },
      {
        file: 'c.tsx',
        css: '// reads html[data-ds-theme-source] to pick a palette\nexport const x = 1',
      },
    ].flatMap(themeAttributeViolations)
    expect(violations.map((violation) => [violation.file, violation.line])).toEqual([
      ['a.module.css', 1],
      ['b.ts', 1],
      ['c.tsx', 1],
    ])
    expect(violations.map((violation) => violation.detail.split(' ')[0])).toEqual([
      'data-ds-dark-theme',
      'dsDarkTheme',
      'data-ds-theme-source',
    ])
  })

  it('reports a second use on its own line', () => {
    const source = {
      file: 'a.ts',
      css: 'const a = 1\nconst b = 2\nconst source = document.body.dataset.dsThemeSource',
    }
    expect(themeAttributeViolations(source).map((violation) => violation.line)).toEqual([3])
  })

  it('accepts a palette difference written over theme variables', () => {
    const source = {
      file: 'a.module.css',
      css: '.a { color: var(--dsw-alias-label-primary); }',
    }
    expect(themeAttributeViolations(source)).toEqual([])
  })
})

describe('themeSources', () => {
  it('reads every stylesheet and script under the scanned root', () => {
    const sources = themeSources()
    const files = sources.map((source) => source.file)
    expect(files.length).toBeGreaterThan(styleSources().length)
    expect(files).toEqual(files.slice().sort())
    for (const source of sources) {
      expect(source.file).toMatch(/^src\/.*\.(?:css|ts|tsx)$/)
      expect(source.css.length).toBeGreaterThan(0)
    }
  })
})

describe('the committed sources', () => {
  it('name no theme presenter attribute', () => {
    expect(themeSources().flatMap(themeAttributeViolations)).toEqual([])
  })
})
