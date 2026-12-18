// @vitest-environment jsdom
/**
 * The library panel's per-action access gating: the citation export answers
 * the Host's global grant independently, so a Peer that may read the library
 * but not export it keeps the list.
 */

import { describe, expect, it } from 'vitest'
import { screen } from '@testing-library/react'
import { mountPanel } from '../helpers/library-panel-harness.tsx'

describe('the library panel access gate', () => {
  it('keeps the list readable when the export grant is missing', async () => {
    const { view } = mountPanel(
      {},
      {
        ids: ['s1'],
        byId: { s1: { cwd: '/tmp/ws', running: true } },
        phase: 'ready',
        projectionsBySession: {},
      },
      { useRemoteAccess: ((action: string) => action !== 'zotero/export') as never },
    )
    expect(await screen.findByText('FlashAttention-2')).toBeTruthy()
    view.unmount()
  })
})
