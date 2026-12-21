/** Complete metadata differences are reported for a matched reference. */
import { expect, it } from 'vitest'
import type { ZoteroHttpClient } from '../../src/http-client.js'
import { matchReferences } from '../../src/local/match-references-domain.js'
import { PROVIDER_LIMITS } from '../helpers/provider-harness.js'

it('reports every differing metadata field while matching by citation key', async () => {
  const output = await matchReferences(
    {
      search: async () => ({
        scope: { kind: 'library', library: { type: 'user', id: 0 } },
        items: [
          {
            ref: 'zotero://user/0/item/ABCD1234',
            title: 'Zotero title',
            creatorSummary: 'Other, Author',
            authors: ['Other Writer'],
            year: 2001,
            venue: 'Zotero venue',
            doi: '10.1000/zotero',
            citationKey: 'same-key',
            itemType: 'journalArticle',
          },
        ],
        total: 1,
        offset: 0,
        returned: 1,
      }),
      client: {
        getJson: async () => ({
          json: [],
          headers: new Headers({
            'Last-Modified-Version': '7',
            'Total-Results': '0',
          }),
        }),
      } as unknown as ZoteroHttpClient,
      limits: PROVIDER_LIMITS,
    },
    {
      includeFieldDiff: true,
      references: [
        {
          inputId: 'diff',
          bibKey: 'same-key',
          title: 'Input title',
          authors: ['Input Author'],
          year: 2024,
          venue: 'Input venue',
        },
      ],
    },
  )
  expect(output.items[0]).toMatchObject({
    status: 'matched',
    fieldDiff: {
      title: { input: 'Input title', zotero: 'Zotero title' },
      year: { input: 2024, zotero: 2001 },
      authors: { input: ['Input Author'], zotero: ['Other Writer'] },
      venue: { input: 'Input venue', zotero: 'Zotero venue' },
    },
  })
})
