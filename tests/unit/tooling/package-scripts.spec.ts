import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { optionsOf } from '../../../scripts/eval-semantic.mjs'

const pkg = JSON.parse(readFileSync(new URL('../../../package.json', import.meta.url), 'utf8')) as {
  scripts: Record<string, string>
}

describe('package scripts', () => {
  it('keeps eval:semantic opt-in and out of release:check', () => {
    expect(pkg.scripts['eval:semantic']).toBe('node scripts/eval-semantic.mjs')
    expect(pkg.scripts['release:check']).not.toContain('eval:semantic')
  })

  it('parses eval:semantic defaults and explicit options', () => {
    expect(optionsOf([])).toEqual({
      help: false,
      model: 'balanced',
      spec: expect.objectContaining({ key: 'balanced', physicalKey: 'qwen3-0.6b' }),
      json: false,
    })
    expect(
      optionsOf(['--model=lightweight', '--dir=/models', '--corpus=/tmp/corpus.txt', '--json']),
    ).toMatchObject({
      help: false,
      model: 'lightweight',
      dir: '/models',
      corpusPath: '/tmp/corpus.txt',
      json: true,
    })
    expect(optionsOf(['--help'])).toMatchObject({ help: true })
  })

  it('rejects unknown options and model keys', () => {
    expect(() => optionsOf(['--wat=1'])).toThrow('unknown argument')
    expect(() => optionsOf(['--model=missing'])).toThrow('unknown semantic model')
    expect(() => optionsOf(['--dir='])).toThrow('--dir requires a path')
  })
})
