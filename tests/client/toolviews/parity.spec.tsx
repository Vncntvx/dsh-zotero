/**
 * The card-table parity contract: every host-registered local tool has a
 * dedicated Chat card, and no card is registered for a tool the host does not
 * register — a tool added without a card (the `zotero_batch_items` gap this
 * closes) or a card left behind by a retired tool fails here instead of
 * silently degrading to the generic row.
 *
 * Component-specific tools retain their cards for history after unmount.
 */

import { describe, expect, it } from 'vitest'
import { REGISTRATIONS } from '../../../src/client/toolviews/index.ts'
import { ZOTERO_TOOL_NAMES, PARSED_SEARCH_TOOL } from '../../../src/constants.js'
import { SCHOLARLY_TOOL_NAMES } from '../../../src/scholarly/types.js'

describe('tool card table parity', () => {
  it('registers one card per host tool and none besides', () => {
    const cardKeys = [...REGISTRATIONS.map(([key]) => key)].sort()
    const expected = [
      ...ZOTERO_TOOL_NAMES.filter((name) => name !== 'zotero_resolve_ambiguity'),
      PARSED_SEARCH_TOOL,
      ...SCHOLARLY_TOOL_NAMES,
    ].sort()
    expect(new Set(cardKeys).size).toBe(32)
    expect(cardKeys).toEqual(expected)
  })
})
