/**
 * Removed literal-key credential fields follow G.9 by effect: empty values are
 * ignored, non-empty strings warn once without their values, and non-strings
 * are rejected without printing the value.
 */

import { describe, expect, it } from 'vitest'
import { ScholarlyService } from '../../src/scholarly/service.js'
import { legacyCredentialEffectsOf, ScholarlyConfig } from '../../src/scholarly/config.js'
import type { ZoteroService } from '../../src/service.js'
import { recordingSink } from '../helpers/recording-sink.js'
import { bootScholarlyContext } from '../helpers/scholarly-runtime.js'

describe('removed literal-key config fields follow G.9 by effect', () => {
  it('classifies empty, whitespace, undefined, and inherited fields as no effect', () => {
    expect(
      legacyCredentialEffectsOf({
        s2Key: '',
        ncbiKey: '   ',
        openalexKey: undefined,
        email: 'x',
      }),
    ).toEqual({ lost: [], invalid: [] })
    const inherited = Object.create({ s2Key: 'sk-inherited' }) as object
    Object.defineProperty(inherited, 'email', { value: 'x', enumerable: true })
    expect(legacyCredentialEffectsOf(inherited)).toEqual({ lost: [], invalid: [] })
  })

  it('classifies non-empty strings as lost effect and non-strings as invalid', () => {
    expect(
      legacyCredentialEffectsOf({
        openalexKey: 'a',
        s2Key: 'b',
        ncbiKey: 7,
        email: 'x',
      }),
    ).toEqual({ lost: ['s2Key', 'openalexKey'], invalid: ['ncbiKey'] })
    expect(legacyCredentialEffectsOf({ s2Key: null, ncbiKey: {}, openalexKey: [] })).toEqual({
      lost: [],
      invalid: ['s2Key', 'ncbiKey', 'openalexKey'],
    })
    expect(legacyCredentialEffectsOf({ email: 'x', maxResults: 5 })).toEqual({
      lost: [],
      invalid: [],
    })
  })

  it('sees the removed key through the loader schema, which keeps unknown keys', () => {
    const schema = ScholarlyConfig as unknown as {
      '~standard': { validate(value: unknown): { value?: unknown; issues?: unknown } }
    }
    const validated = schema['~standard'].validate({ s2Key: 'sk-old', email: 'x' })
    expect(validated.issues).toBeUndefined()
    expect(legacyCredentialEffectsOf(validated.value as object)).toEqual({
      lost: ['s2Key'],
      invalid: [],
    })
  })

  it('mounts with a lost-effect key, warns once without the value, and never rejects empty keys', async () => {
    const ctx = await bootScholarlyContext()
    const { sink, lines } = recordingSink()
    ctx.provide('zotero', { diagnostics: { sink } } as unknown as ZoteroService)
    expect(
      new ScholarlyService(ctx, {
        s2Key: 'sk-secret',
        ncbiKey: ' ',
        openalexKey: '',
      } as unknown as never),
    ).toBeDefined()
    expect(lines).toHaveLength(1)
    expect(lines[0]).toMatchObject({
      level: 'warn',
      event: 'scholarly.config.legacy-credential-fields',
      detail: { fields: 's2Key' },
    })
    expect(lines[0]?.message).toMatch(/s2Key.*credential references.*Rotate the old key/s)
    expect(JSON.stringify(lines)).not.toContain('sk-secret')

    const quiet = await bootScholarlyContext()
    const quietSink = recordingSink()
    quiet.provide('zotero', { diagnostics: { sink: quietSink.sink } } as unknown as ZoteroService)
    expect(
      new ScholarlyService(quiet, { s2Key: '', ncbiKey: '  ', email: 'x' } as unknown as never),
    ).toBeDefined()
    expect(quietSink.lines).toEqual([])
  })

  it('rejects non-string removed keys as invalid configuration without printing the value', async () => {
    const ctx = await bootScholarlyContext()
    expect(
      () => new ScholarlyService(ctx, { ncbiKey: 7, openalexKey: {} } as unknown as never),
    ).toThrow(/ncbiKey, openalexKey.*must be strings.*Rotate the old key/s)
    const valueCtx = await bootScholarlyContext()
    let caught: unknown
    try {
      new ScholarlyService(valueCtx, { ncbiKey: 7 } as unknown as never)
    } catch (error) {
      caught = error
    }
    expect(caught).toBeInstanceOf(Error)
    expect((caught as Error).message).toMatch(/ncbiKey/)
    expect((caught as Error).message).not.toContain('7')
  })
})
