import { describe, expect, it } from 'vitest'
import {
  PARSED_SEARCH_TOOL,
  ZOTERO_READ_TOOL_NAMES,
  ZOTERO_WRITE_TOOL_NAMES,
} from '../../src/constants.js'
import { SCHOLARLY_TOOL_NAMES } from '../../src/scholarly/types.js'
import EnrichmentService from '../../src/enrichment/index.js'
import ScholarlyService from '../../src/scholarly/index.js'
import { setupHostLane } from '../helpers/lanes/host-lane.js'

const TOOL_NAMES = [
  ...ZOTERO_READ_TOOL_NAMES,
  ...ZOTERO_WRITE_TOOL_NAMES,
  PARSED_SEARCH_TOOL,
  ...SCHOLARLY_TOOL_NAMES,
] as const

describe('Zotero tool host contract', () => {
  it('declares every registered tool independent of host selection', async () => {
    const lane = await setupHostLane(
      { writeEnabled: true, userWriteEnabled: true },
      {
        compose: async (ctx) => {
          await ctx.plugin(ScholarlyService, {})
          await ctx.plugin(EnrichmentService, {})
        },
      },
    )
    try {
      for (const name of TOOL_NAMES) {
        expect(lane.tool(name), name).toBeDefined()
        expect(lane.tool(name)?.host, name).toBe('independent')
      }
    } finally {
      await lane.teardown()
    }
  })
})
