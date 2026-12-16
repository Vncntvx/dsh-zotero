import { describe, expect, it } from 'vitest'
import { approvalLane } from '../../helpers/approval-stub.js'
import { ok as resultOf } from '../support/tool-result.js'
import { renderDeclined, textOfBlocks } from '../../../src/tools/present.js'

describe('declined write presentation', () => {
  it('reports the approval stage and uses neutral wording for legacy declines', () => {
    expect(textOfBlocks(renderDeclined({ stage: 'session-approval' }))).toBe(
      'Declined: session approval was not granted, so the plan review was not shown. Nothing was written.',
    )
    expect(textOfBlocks(renderDeclined({ stage: 'plan-review' }))).toBe(
      'Declined: the plan review was not approved. Nothing was written.',
    )
    expect(textOfBlocks(renderDeclined())).toBe(
      'Declined: the write was not approved. Nothing was written.',
    )
    expect(
      textOfBlocks(renderDeclined({ stage: 'plan-review', feedback: 'Use the other collection.' })),
    ).toContain('User feedback:\nUse the other collection.')
  })

  it('projects session and plan decline stages into write result cards', async () => {
    const lane = await approvalLane({ writeEnabled: true })
    try {
      const cases = [
        ['zotero_create_note', { markdown: 'x' }],
        ['zotero_update_item_tags', { ref: 'zotero://user/0/item/ITEMABC1' }],
        ['zotero_delete_collection', { collection: 'zotero://user/0/collection/COLLECT1' }],
        ['zotero_restore_items', { refs: [] }],
        ['zotero_batch_items', {}],
      ] as const
      for (const [name, args] of cases) {
        const tool = lane.tool(name)!
        const sessionMeta = tool.output.presentationMeta?.(args, {
          kind: 'declined',
          stage: 'session-approval',
        })
        const planMeta = tool.output.presentationMeta?.(args, {
          kind: 'declined',
          stage: 'plan-review',
        })
        const sessionApproval =
          sessionMeta === undefined ? undefined : tool.presentResult?.(args, resultOf(sessionMeta))
        const planReview =
          planMeta === undefined ? undefined : tool.presentResult?.(args, resultOf(planMeta))
        expect(sessionApproval?.title, name).toContain('session approval not granted')
        expect(planReview?.title, name).toContain('plan review not approved')
      }
    } finally {
      await lane.teardown()
    }
  })
})
