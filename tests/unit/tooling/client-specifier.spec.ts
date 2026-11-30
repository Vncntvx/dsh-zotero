import { describe, expect, it } from 'vitest'
import {
  coversClientSpecifier,
  stripClientSuffix,
} from '../../../scripts/client-graph-authority.mjs'

describe('client specifier normalization', () => {
  it('covers an external through both its root and its /client spelling', () => {
    expect(stripClientSuffix('@deepseek-ai/dsh-client-ui-primitives/client')).toBe(
      '@deepseek-ai/dsh-client-ui-primitives',
    )
    expect(coversClientSpecifier('@deepseek-ai/dsh-client-ui-primitives')).toBe(true)
    expect(coversClientSpecifier('@deepseek-ai/dsh-client-ui-primitives/client')).toBe(true)
    expect(coversClientSpecifier('react')).toBe(true)
    expect(coversClientSpecifier('react/jsx-runtime')).toBe(true)
  })

  it('rejects a /client specifier whose root the host table does not serve', () => {
    expect(coversClientSpecifier('@deepseek-ai/dsh-client-ui-not-served/client')).toBe(false)
  })
})
