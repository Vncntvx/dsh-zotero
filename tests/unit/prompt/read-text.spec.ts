import { expect, it } from 'vitest'
import { PARSED_SEARCH_TOOL } from '../../../src/constants.js'
import { readRoutingTextOf } from '../../../src/prompt.js'

it('only recommends a cross-tool route when both tools are declared', () => {
  for (const [source, target] of [
    ['zotero_match_references', 'zotero_search'],
    ['zotero_get_batch', 'zotero_get'],
    [PARSED_SEARCH_TOOL, 'zotero_retrieve'],
  ] as const) {
    expect(readRoutingTextOf(new Set([source])).join('\n')).not.toContain(target)
    expect(readRoutingTextOf(new Set([target])).join('\n')).not.toContain(source)
    const combined = readRoutingTextOf(new Set([source, target])).join('\n')
    expect(combined).toContain(source)
    expect(combined).toContain(target)
  }
})
