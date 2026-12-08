/**
 * Measures whether `zotero_get_batch` rereads parent item details. Fifty
 * attachment refs share ten parents; the Local API log is the evidence for the
 * P3-02 cache decision (threshold: repeated parent reads at least 20%).
 * @module tests/host/detail-cache-measure
 */

import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { setupHostLane, type HostLane } from '../helpers/lanes/host-lane.js'
import { item } from '../helpers/server/objects.js'
import { parseSupportedRef } from '../../src/refs.js'

let lane: HostLane

beforeEach(async () => {
  lane = await setupHostLane()
})

afterEach(async () => {
  await lane.teardown()
})

describe('zotero_get_batch parent detail measurement', () => {
  it('reads each attachment once and never rereads its shared parent', async () => {
    lane.mock.route('GET', /^\/api\/users\/0\/items\/[A-Z0-9]+$/, (req, _res, helpers) => {
      const key = req.url?.split('?')[0].split('/').at(-1) ?? ''
      const parent = `PAR${String((Number(key.slice(3)) % 10) + 1).padStart(5, '0')}`
      helpers.json(
        item({
          key,
          data: {
            itemType: 'attachment',
            title: key,
            parentItem: parent,
            contentType: 'application/pdf',
          },
        }),
      )
    })

    const refs = Array.from({ length: 50 }, (_, index) =>
      parseSupportedRef(`zotero://user/0/attachment/ATT${String(index + 1).padStart(5, '0')}`, [
        'attachment',
      ]),
    )
    const result = await lane.ctx.zotero.getBatch({
      refs,
      include: { children: false, attachments: false },
    })
    expect(result).toMatchObject({ counts: { requested: 50, succeeded: 50, failed: 0 } })

    const urls = lane.mock.requests.map((request) => request.pathname)
    const itemReads = urls.filter((url) => /\/items\/[A-Z0-9]+(?:\?|$)/.test(url))
    const parentReads = itemReads.filter((url) => /\/items\/PAR\d{5}(?:\?|$)/.test(url))
    expect(itemReads).toHaveLength(50)
    expect(parentReads).toHaveLength(0)
  })
})
