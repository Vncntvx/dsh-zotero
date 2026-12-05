/**
 * The host recipes this plugin mirrors are pinned to the harness tag
 * (`scripts/host-recipes.mjs`). This suite exercises the comparison with
 * scripted sources, then holds the committed baseline against the real
 * stylesheets and the pin.
 * @module tests/unit/host-recipes
 */
import { execFileSync } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { format } from 'prettier'
import { describe, expect, it } from 'vitest'
import {
  type MirrorRule,
  type RecipeBaseline,
  acceptMirrors,
  declarationDrift,
  declarationsOfRule,
  hostReaderAt,
  longhands,
  recipeDrift,
  refreshHost,
  writeBaseline,
} from '../../../scripts/host-recipes.mjs'
import { pinnedHarness } from '../../../scripts/style-tokens.mjs'

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..')
const sibling = join(root, '..', 'deepseek-harness')
const pin = pinnedHarness(JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')))
// The committed baseline is this suite's input, read the way the CLI reads it.
const baseline = JSON.parse(
  readFileSync(join(root, 'tests', 'fixtures', 'host-recipes.json'), 'utf8'),
) as RecipeBaseline

const HOST =
  '.line { padding: 6px 10px; color: var(--dsw-alias-label-secondary, red); font-size: var(--size, 13px); line-height: 1.6; }'
const MIRROR =
  '.line { padding: 6px 10px; color: var(--dsw-alias-label-secondary); font: var(--size)/1.6 var(--dsw-font-family); }'
const HOSTED = {
  padding: '6px 10px',
  color: 'var(--dsw-alias-label-secondary, red)',
  'font-size': 'var(--size, 13px)',
  'line-height': '1.6',
}
const TAKEN = {
  padding: '6px 10px',
  color: 'var(--dsw-alias-label-secondary)',
  'font-size': 'var(--size)',
  'line-height': '1.6',
}
const line: MirrorRule = {
  file: 'src/probe.module.css',
  selector: '.line',
  atRules: [],
  declarations: TAKEN,
}
/** A probe baseline: one host rule, and mirrors that take what each case says. */
const withMirrors = (...mirrors: MirrorRule[]): RecipeBaseline => ({
  harness: '1.0.0',
  recipes: [
    {
      id: 'probe',
      purpose: 'one rule on each side of the comparison',
      host: [
        {
          component: 'probe',
          path: 'sheet.module.css',
          selector: '.line',
          atRules: [],
          declarations: HOSTED,
        },
      ],
      mirrors,
    },
  ],
})
const fixture = withMirrors(line)

/** The two sources the probe comparison reads; a case sets what it varies. */
const probe = () => ({ host: HOST as string | undefined, mirror: MIRROR })
const drift = (sources: ReturnType<typeof probe>, recorded = fixture, at = recorded.harness) =>
  recipeDrift(recorded, {
    pin: at,
    readHost: () => sources.host,
    readPlugin: () => sources.mirror,
  })

describe('declarationsOfRule', () => {
  it('reads a rule and tells a media-wrapped rule from a bare one', () => {
    const css = '@media (hover: hover) { .a { top: 0; } }\n.a { top: 1px; }'
    expect(declarationsOfRule(css, { selector: '.a', atRules: ['@media (hover: hover)'] })).toEqual(
      {
        top: '0',
      },
    )
    expect(declarationsOfRule(css, { selector: '.a' })).toEqual({ top: '1px' })
    expect(declarationsOfRule(css, { selector: '.b' })).toBeUndefined()
  })
})

describe('longhands', () => {
  it('spells a font shorthand out as size and leading', () => {
    expect(longhands({ font: '400 var(--size)/1.6 var(--family)', color: 'red' })).toEqual({
      'font-weight': '400',
      'font-size': 'var(--size)',
      'line-height': '1.6',
      color: 'red',
    })
  })

  it('lets a stated longhand win and leaves a ladder token alone', () => {
    expect(
      longhands({ font: 'var(--size)/1.6 var(--family)', 'font-weight': '500' })['font-weight'],
    ).toBe('500')
    expect(longhands({ font: 'var(--dsw-font-xxs-12)' })).toEqual({
      font: 'var(--dsw-font-xxs-12)',
    })
  })
})

describe('declarationDrift', () => {
  it('names a changed and a removed declaration and ignores the rest', () => {
    expect(
      declarationDrift({ padding: '6px 10px', color: 'red' }, { padding: '6px 16px' }),
    ).toEqual([
      'padding: baseline "6px 10px", stylesheet "6px 16px"',
      'color: baseline "red", stylesheet "<absent>"',
    ])
    expect(declarationDrift({ padding: '6px 10px' }, { padding: '6px 10px', margin: '0' })).toEqual(
      [],
    )
  })
})

describe('recipeDrift', () => {
  it('passes while the mirror states what it takes and the host agrees', () => {
    expect(drift(probe())).toEqual({ problems: [], unverified: [], checked: 2 })
  })

  it('reports a stale harness, a changed host rule, and a changed mirror in turn', () => {
    const sources = probe()
    sources.mirror = '.line { padding: 6px 16px; color: red; font: 400 var(--size)/1.6 a; }'
    sources.host =
      '.line { padding: 8px; color: var(--dsw-alias-label-secondary, red); font-size: var(--size, 13px); line-height: 1.6; }'
    const { problems } = drift(sources, fixture, '1.0.1')
    expect(problems).toEqual([
      'the baseline describes harness 1.0.0, the pin is 1.0.1',
      'probe: host probe/sheet.module.css .line padding: baseline "6px 10px", stylesheet "8px"',
      'probe: src/probe.module.css .line padding: baseline "6px 10px", stylesheet "6px 16px"',
      'probe: src/probe.module.css .line color: baseline "var(--dsw-alias-label-secondary)", stylesheet "red"',
    ])
  })

  it('keeps a mirror against the host a pin bump moved, once the host half is re-read', () => {
    const sources = probe()
    sources.host = HOST.replace('6px 10px', '8px')
    const written = refreshHost(fixture, '1.0.1', () => sources.host)
    expect(written.harness).toBe('1.0.1')
    expect(drift(sources, written, '1.0.1')).toEqual({
      problems: ['probe: src/probe.module.css .line padding: plugin "6px 10px", host "8px"'],
      unverified: [],
      checked: 2,
    })
  })

  it('accepts a recorded difference while the two sides still differ', () => {
    const sources = probe()
    sources.mirror = MIRROR.replace('6px 10px', '6px 16px')
    const recorded = withMirrors({
      ...line,
      declarations: { ...TAKEN, padding: '6px 16px' },
      differences: { padding: 'the pane is inset further' },
    })
    expect(drift(sources, recorded)).toEqual({ problems: [], unverified: [], checked: 2 })
  })

  it('names a difference that no longer holds and one for a property not taken', () => {
    const recorded = withMirrors({
      ...line,
      differences: { padding: 'was different', margin: 'never taken' },
    })
    expect(drift(probe(), recorded).problems).toEqual([
      'probe: src/probe.module.css .line: a difference is recorded for margin, which the mirror does not take',
      'probe: src/probe.module.css .line padding: recorded as different, but both state "6px 10px"',
    ])
  })

  it('matches a mirror against host rules in the same at-rule context', () => {
    const sources = probe()
    sources.mirror = `${MIRROR}\n@media (hover: hover) { .line:hover { padding: 6px 10px; } }`
    const recorded = withMirrors(line, {
      ...line,
      selector: '.line:hover',
      atRules: ['@media (hover: hover)'],
      declarations: { padding: '6px 10px' },
    })
    expect(drift(sources, recorded).problems).toEqual([
      'probe: src/probe.module.css .line:hover padding: no host rule states it under @media (hover: hover)',
    ])
  })

  it('names a host rule no source supplied instead of passing it', () => {
    const sources = probe()
    sources.host = undefined
    expect(drift(sources)).toEqual({
      problems: [],
      unverified: ['probe: probe/sheet.module.css .line'],
      checked: 1,
    })
  })

  it('reports a recorded rule whose selector is gone', () => {
    const sources = probe()
    sources.mirror = '.other { padding: 0; }'
    expect(drift(sources).problems).toEqual(['probe: src/probe.module.css: no rule matches .line'])
  })
})

describe('refreshHost', () => {
  it("records the host rule's complete declarations", () => {
    expect(refreshHost(fixture, '1.0.0', () => HOST).recipes[0]?.host[0]?.declarations).toEqual(
      HOSTED,
    )
  })

  it('throws when no source has the host rule', () => {
    expect(() => refreshHost(fixture, '1.0.0', () => undefined)).toThrow(/cannot read probe/)
  })
})

describe('acceptMirrors', () => {
  it('refreshes only the properties the mirror takes, shorthand included', () => {
    const sheet =
      '.line { padding: 6px 16px; color: blue; margin: 0; font: 500 var(--size)/1.5 a; }'
    expect(acceptMirrors(fixture, () => sheet).recipes[0]?.mirrors[0]?.declarations).toEqual({
      padding: '6px 16px',
      color: 'blue',
      'font-size': 'var(--size)',
      'line-height': '1.5',
    })
  })

  it('refuses a mirror that no longer states a taken property', () => {
    const sheet =
      '.line { padding: 6px 10px; color: var(--dsw-alias-label-secondary); font: var(--dsw-font-xxs-12); }'
    expect(() => acceptMirrors(fixture, () => sheet)).toThrow(/no longer states font-size/)
  })
})

describe('writeBaseline', () => {
  it('writes the baseline in the repository format, so a refresh keeps format:check green', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'dsh-zotero-host-recipes-'))
    try {
      const file = join(dir, 'host-recipes.json')
      const hovered = withMirrors({
        ...line,
        selector: '.line:hover',
        atRules: ['@media (hover: hover)'],
        declarations: { padding: '6px 10px' },
      })
      await writeBaseline(file, hovered, 'probe')
      const written = readFileSync(file, 'utf8')
      expect(written).toContain('"atRules": ["@media (hover: hover)"]')
      expect(written).toBe(await format(written, { filepath: file }))
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })
})

describe('hostReaderAt', () => {
  const run = (args: readonly string[]) => `shown:${args.join(' ')}`

  it('reads a package the registry did not install from the sibling pin tag', () => {
    const entry = { component: 'uninstalled-probe', path: 'src/client/sheet.module.css' }
    expect(hostReaderAt('9.9.9', run, sibling)(entry)).toBe(
      `shown:-C ${sibling} show dsh-v9.9.9:packages/client/uninstalled-probe/src/client/sheet.module.css`,
    )
    expect(
      hostReaderAt(
        '9.9.9',
        () => {
          throw new Error('no tag')
        },
        sibling,
      )(entry),
    ).toBeUndefined()
  })

  it('reads a recipe source at the pin wherever this checkout publishes it', () => {
    const entry = { component: 'ui-primitives', path: 'src/client/WebBlock.module.css' }
    expect(hostReaderAt(pin, run, sibling)(entry)).toContain('.sourceLink')
  })
})

describe('the committed baseline', () => {
  it('describes the pinned harness and names each recipe once with both halves', () => {
    expect(baseline.harness).toBe(pin)
    const ids = baseline.recipes.map((recipe) => recipe.id)
    expect(new Set(ids).size).toBe(ids.length)
    for (const recipe of baseline.recipes) {
      expect(recipe.purpose).not.toBe('')
      expect(recipe.host.length).toBeGreaterThan(0)
      expect(recipe.mirrors.length).toBeGreaterThan(0)
      for (const mirror of recipe.mirrors) expect(existsSync(join(root, mirror.file))).toBe(true)
    }
  })

  it('still matches the host rules and the properties the mirrors take from them', () => {
    const readHost = hostReaderAt(
      pin,
      (args) => execFileSync('git', args, { encoding: 'utf8' }),
      sibling,
    )
    const { problems } = recipeDrift(baseline, {
      pin,
      readHost,
      readPlugin: (file) => readFileSync(join(root, file), 'utf8'),
    })
    expect(problems).toEqual([])
  })
})
