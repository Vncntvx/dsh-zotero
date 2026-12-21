import { afterEach, beforeEach, it } from 'vitest'
import {
  ITEM_LEVEL_REQUIRES_SCOPE_MESSAGE,
  SCOPE_FACET_KIND_MESSAGE,
  ZOTERO_INVALID_ARGUMENT,
} from '../../src/errors.js'
import { LocalApiProvider } from '../../src/local/provider.js'
import {
  setupProvider,
  teardownProvider,
  type ProviderHarness,
} from '../helpers/provider-harness.js'
import { zoteroError } from '../helpers/server/assert.js'

let provider: LocalApiProvider
let harness: ProviderHarness

beforeEach(async () => {
  harness = await setupProvider()
  provider = harness.provider
})
afterEach(async () => {
  await teardownProvider(harness)
})

it('fails closed on facet params without a scope or on a non-tags kind', async () => {
  await zoteroError(
    provider.browse({ kind: 'tags', itemQuery: 'x', offset: 0, limit: 5 }),
    ZOTERO_INVALID_ARGUMENT,
    ITEM_LEVEL_REQUIRES_SCOPE_MESSAGE,
  )
  await zoteroError(
    provider.browse({ kind: 'collections', scope: { kind: 'library' }, offset: 0, limit: 5 }),
    ZOTERO_INVALID_ARGUMENT,
    SCOPE_FACET_KIND_MESSAGE,
  )
})
