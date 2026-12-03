// @vitest-environment jsdom
/**
 * The library panel is a global-resource reader: a peer without the global
 * browse action gets one notice and no wire reads.
 * @module tests/client/library/access
 */

import { cleanup, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { zh } from '../../../src/client/locales.ts'
import { mountPanel } from '../helpers/library-panel-harness.tsx'

afterEach(cleanup)

describe('the library panel access gate', () => {
  it('pauses browsing and reports the refusal without issuing a read', async () => {
    const browse = vi.fn(async () => ({ ok: true, value: undefined }))
    mountPanel({ browse }, undefined, { useRemoteAccess: () => false })
    expect(await screen.findByText(zh.remoteAccessDenied)).toBeDefined()
    expect(browse).not.toHaveBeenCalled()
  })
})
