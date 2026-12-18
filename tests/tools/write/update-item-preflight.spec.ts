/**
 * `zotero_update_item` rejects an annotation plan when the provider cannot
 * produce the annotation review that carries the approved instance and version.
 */

import { expect, it, vi } from 'vitest'
import { setupHostLane } from '../../helpers/lanes/host-lane.js'
import type { ZoteroProvider } from '../../../src/types.js'

it('refuses an annotation write when the preflight does not return an annotation review', async () => {
  const lane = await setupHostLane({ writeEnabled: true })
  try {
    const provider = (
      lane.ctx.zotero as unknown as { resolveProvider(): ZoteroProvider }
    ).resolveProvider()
    vi.spyOn(provider, 'preflightWrite').mockResolvedValueOnce({
      kind: 'metadata',
      approval: {},
      plan: 'wrong review',
    } as never)
    const result = await lane.runTool('zotero_update_item', {
      ref: 'zotero://user/0/annotation/ANNOABC1',
      expectedVersion: 10,
      set: { annotationComment: 'new comment' },
    })
    expect(result.isError).toBe(true)
    if (!result.isError) throw new Error('the mismatched preflight unexpectedly succeeded')
    expect((result.content[0] as { text?: string }).text).toContain(
      'Annotation review is unavailable.',
    )
    expect(lane.mock.requests.filter(({ method }) => method === 'PATCH')).toHaveLength(0)
    expect(lane.mock.requests.filter(({ method }) => method === 'POST')).toHaveLength(0)
  } finally {
    await lane.teardown()
  }
})
