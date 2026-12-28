import type { ZoteroItemDetailView, ZoteroSearchResultView } from '../../../src/contract.ts'
import { itemRef } from '../../helpers/server/keys.js'

/** Build a client data-plane item detail fixture with optional overrides. */
export function itemViewFixture(
  overrides: Partial<ZoteroItemDetailView> = {},
): ZoteroItemDetailView {
  return {
    ref: itemRef(),
    itemType: 'journalArticle',
    title: 'Paper 1',
    creators: [],
    abstractTruncated: false,
    tags: [],
    collections: [],
    children: { total: 0 },
    ...overrides,
  }
}

/** Build a client data-plane search page fixture with optional overrides. */
export function searchViewFixture(
  overrides: Partial<ZoteroSearchResultView> = {},
): ZoteroSearchResultView {
  return {
    scope: { kind: 'library', library: { type: 'user', id: 0 } },
    items: [],
    total: 0,
    offset: 0,
    returned: 0,
    limit: 50,
    ...overrides,
  }
}
