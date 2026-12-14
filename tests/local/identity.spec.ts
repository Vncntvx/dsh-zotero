/**
 * Instance-identity specs: a read pinned to one Zotero instance (a ref
 * carrying `?server=`) must never consume a scope listing cached under a
 * different `Zotero-Server-ID`, even inside the TTL window. After a profile
 * or database switch, same-key objects are different objects, so serving the
 * old instance's cached graph would be a provenance error.
 */

import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { WriteAuthorizer } from '../../src/write-auth.js'
import {
  LocalApiProvider,
  type LocalApiProvider as LocalApiProviderType,
} from '../../src/local/provider.js'
import { parseRef } from '../../src/refs.js'
import { testHttpClient, testWriteClient } from '../helpers/test-clients.js'
import {
  createProvider,
  PROVIDER_LIMITS,
  setupProvider,
  teardownProvider,
  type ProviderHarness,
} from '../helpers/provider-harness.js'
import {
  COLLECTION_KEY,
  GROUP_LIBRARY,
  ITEM_KEY,
  apiPath,
  itemRef,
  refOf,
} from '../helpers/server/keys.js'
import {
  collectionRow,
  item,
  listingVersionHeaders,
  versionHeaders,
} from '../helpers/server/objects.js'
import { serveJson, serveStatus } from '../helpers/server/serve.js'
import { deferred } from '../helpers/sync.js'
import {
  assertServedObjectKey,
  normalizedServerId,
  serverIdFromHeaders,
} from '../../src/local/identity.js'
import { observedServerId } from '../../src/local/changes-cursor.js'

it('normalizes both reported identities and persisted fallback claims', () => {
  expect(serverIdFromHeaders(new Headers({ 'Zotero-Server-ID': ' S1 ' }))).toBe('S1')
  expect(serverIdFromHeaders(new Headers(), ' S1 ')).toBe('S1')
  expect(observedServerId(' S1 ')).toBe('S1')
  expect(normalizedServerId(' \t ')).toBeUndefined()
})

it('refuses a served object that names another key', () => {
  // The URL named one key and the body answered with another: serving it
  // would attach one item's metadata to another item's identity.
  expect(() => assertServedObjectKey({ key: 'OTHER1234' }, 'ABCD1234')).toThrow(
    'Zotero returned a different or invalid item than ABCD1234.',
  )
  expect(() => assertServedObjectKey({ key: 'ABCD1234' }, 'ABCD1234')).not.toThrow()
})

let mock: ProviderHarness['mock']
let provider: LocalApiProviderType
let harness: ProviderHarness

beforeEach(async () => {
  harness = await setupProvider()
  mock = harness.mock
  provider = harness.provider
})

afterEach(async () => {
  await teardownProvider(harness)
})

/** The parent item fixture; its collection membership drives name resolution. */
const PARENT = item({ meta: { numChildren: 0 }, data: { collections: [COLLECTION_KEY] } })

/** The canonical collection row, renamed to say which instance served it. */
function collectionListing(instance: 'A' | 'B'): unknown[] {
  return [collectionRow({ data: { name: `${instance} Papers` } })]
}

describe('Server-ID cache identity', () => {
  it('re-fetches a claimed listing served by another instance inside the TTL', async () => {
    let instance: 'A' | 'B' = 'A'
    // Both routes answer as the current instance, which flips before the
    // second read; a serve* helper would freeze the first response.
    mock.route('GET', `${apiPath()}/items/${ITEM_KEY}`, (req, res, helpers) =>
      helpers.json(PARENT, versionHeaders(instance)),
    )
    mock.route('GET', `${apiPath()}/collections`, (req, res, helpers) =>
      helpers.json(collectionListing(instance), listingVersionHeaders(instance)),
    )

    // First read pins instance A's listing in the TTL cache.
    const first = await provider.getItem({
      ref: parseRef(itemRef()),
      include: new Set(),
    })
    expect(first.collections).toEqual([
      { ref: 'zotero://user/0/collection/COLL1234?server=A', name: 'A Papers' },
    ])

    // Profile switch: same keys, different instance, renamed collection. The
    // B-pinned ref must re-fetch instead of consuming A's cached entry.
    instance = 'B'
    const second = await provider.getItem({
      ref: parseRef('zotero://user/0/item/ABCD1234?server=B'),
      include: new Set(),
    })
    expect(second.collections).toEqual([
      { ref: 'zotero://user/0/collection/COLL1234?server=B', name: 'B Papers' },
    ])
    const listingRequests = mock.requests.filter(
      (request) => request.pathname === '/api/users/0/collections',
    )
    expect(listingRequests).toHaveLength(2)
    expect(listingRequests[1]!.headers['zotero-server-id']).toBe('B')
  })

  it('keeps serving the TTL cache for reads without an identity claim', async () => {
    let instance: 'A' | 'B' = 'A'
    serveJson(mock, `${apiPath()}/items/${ITEM_KEY}`, PARENT, versionHeaders(instance))
    serveJson(
      mock,
      `${apiPath()}/collections`,
      collectionListing(instance),
      listingVersionHeaders(instance),
    )

    await provider.getItem({
      ref: parseRef(itemRef()),
      include: new Set(),
    })
    // A second unclaimed read rides the cached listing: no identity claim,
    // so the entry's own TTL governs staleness as before.
    await provider.getItem({
      ref: parseRef(itemRef()),
      include: new Set(),
    })
    expect(
      mock.requests.filter((request) => request.pathname === '/api/users/0/collections'),
    ).toHaveLength(1)
  })

  it('fails closed when the cache holds no identity but the read claims one', async () => {
    // First response carries no Server-ID (pre-Zotero-10 behavior).
    let sendId = false
    let servedName = 'A Papers'
    // Both values change before the claiming read; a serve* helper would
    // freeze the anonymous first answer.
    mock.route('GET', `${apiPath()}/items/${ITEM_KEY}`, (req, res, helpers) =>
      helpers.json(PARENT, sendId ? versionHeaders('B') : {}),
    )
    mock.route('GET', `${apiPath()}/collections`, (req, res, helpers) =>
      helpers.json(
        [collectionRow({ data: { name: servedName } })],
        // Pre-Zotero-10 answers carry no Server-ID; the library version has
        // been on every listing far longer, so only the identity header flips.
        sendId ? listingVersionHeaders('B') : { 'Last-Modified-Version': '20' },
      ),
    )

    await provider.getItem({
      ref: parseRef(itemRef()),
      include: new Set(),
    })
    // A claiming read cannot prove the anonymous entry matches; re-fetch.
    sendId = true
    servedName = 'B Papers'
    const detail = await provider.getItem({
      ref: parseRef('zotero://user/0/item/ABCD1234?server=B'),
      include: new Set(),
    })
    expect(detail.collections).toEqual([
      { ref: 'zotero://user/0/collection/COLL1234?server=B', name: 'B Papers' },
    ])
    expect(
      mock.requests.filter((request) => request.pathname === '/api/users/0/collections'),
    ).toHaveLength(2)
  })

  it('serves group listings under their own library partition', async () => {
    let instance: 'A' | 'B' = 'A'
    serveJson(mock, `${apiPath()}/items/${ITEM_KEY}`, PARENT, versionHeaders(instance))
    serveJson(
      mock,
      `${apiPath()}/collections`,
      collectionListing(instance),
      listingVersionHeaders(instance),
    )
    serveJson(mock, `${apiPath(GROUP_LIBRARY)}/items/${ITEM_KEY}`, PARENT, versionHeaders(instance))
    serveJson(
      mock,
      `${apiPath(GROUP_LIBRARY)}/collections`,
      collectionListing(instance),
      listingVersionHeaders(instance),
    )

    const personal = await provider.getItem({
      ref: parseRef(itemRef()),
      include: new Set(),
    })
    const group = await provider.getItem({
      ref: parseRef(refOf('item', ITEM_KEY, GROUP_LIBRARY)),
      include: new Set(),
    })
    expect(personal.collections[0]!.ref).toContain('user/0')
    expect(group.collections[0]!.ref).toContain('group/42')
    expect(
      mock.requests.filter((request) => request.pathname.endsWith('/collections')),
    ).toHaveLength(2)
  })

  it('keeps provider state per instance: a fresh provider re-reads what one cached', async () => {
    // The identity guard lives in provider state, not module state. A second
    // provider over the same mock must therefore issue its own reads, if the
    // scope cache were shared, this read would be answered from the first
    // provider's warm entries and the count below would stay at one.
    serveJson(mock, `${apiPath()}/items/${ITEM_KEY}`, PARENT, versionHeaders('A'))
    serveJson(mock, `${apiPath()}/collections`, collectionListing('A'), listingVersionHeaders('A'))
    const read = async (): Promise<void> => {
      await provider.getItem({ ref: parseRef(itemRef()), include: new Set() })
    }
    await read()
    const fresh = createProvider(mock)
    expect(fresh).not.toBe(provider)
    const before = mock.requests.filter((request) => request.pathname.endsWith('/collections'))
    await fresh.getItem({ ref: parseRef(itemRef()), include: new Set() })
    const after = mock.requests.filter((request) => request.pathname.endsWith('/collections'))
    expect(after.length).toBeGreaterThan(before.length)
  })

  it('reports no write state from a provider that wires no write capability', async () => {
    mock.route('GET', '/api/', (_req, res, helpers) =>
      helpers.raw(200, { 'Zotero-Server-ID': 'srv-identity-1' }, JSON.stringify({})),
    )
    const status = await provider.status()
    expect(status.connected).toBe(true)
    expect(status.write).toBeUndefined()
  })

  it('reports the write state with the stored-grant fact when the capability is wired', async () => {
    const client = testHttpClient(mock.baseUrl, { maxResponseBytes: 1_000_000 })
    const writer = testWriteClient(mock.baseUrl, { maxResponseBytes: 1_000_000 })
    const writable = new LocalApiProvider({
      client,
      limits: () => PROVIDER_LIMITS,
      writer,
      authorizer: new WriteAuthorizer({ client: writer, persistKey: () => true }),
    })
    mock.route('GET', '/api/', (_req, res, helpers) =>
      helpers.raw(200, { 'Zotero-Server-ID': 'srv-identity-1' }, JSON.stringify({})),
    )
    const status = await writable.status()
    expect(status.write).toEqual({ enabled: true, authorized: false })
  })

  it('handles write state probe when server id header is omitted', async () => {
    const client = testHttpClient(mock.baseUrl, { maxResponseBytes: 1_000_000 })
    const writer = testWriteClient(mock.baseUrl, { maxResponseBytes: 1_000_000 })
    const writable = new LocalApiProvider({
      client,
      limits: () => PROVIDER_LIMITS,
      writer,
      authorizer: new WriteAuthorizer({ client: writer, persistKey: () => true }),
    })
    mock.route('GET', '/api/', (_req, res, helpers) => helpers.raw(200, {}, JSON.stringify({})))
    const status = await writable.status()
    expect(status.serverId).toBeUndefined()
    expect(status.write).toEqual({ enabled: true, authorized: false })
  })

  it('deduplicates concurrent itemTypeFields fetches in flight and caches results', async () => {
    let requests = 0
    const started = deferred<void>()
    const release = deferred<void>()
    mock.route('GET', '/api/itemTypeFields', async (_req, res, helpers) => {
      requests += 1
      started.resolve()
      await release.promise
      helpers.json([{ field: 'title' }])
    })
    const client = testHttpClient(mock.baseUrl, { maxResponseBytes: 1_000_000 })
    const writer = testWriteClient(mock.baseUrl, { maxResponseBytes: 1_000_000 })
    const writable = new LocalApiProvider({
      client,
      limits: () => PROVIDER_LIMITS,
      writer,
      authorizer: new WriteAuthorizer({ client: writer, persistKey: () => true }),
    })
    type SchemaOwner = {
      itemSchema: { getWritableItemFields: (t: string) => Promise<ReadonlySet<string>> }
    }
    const { itemSchema } = writable as unknown as SchemaOwner
    const first = itemSchema.getWritableItemFields('book')
    const second = itemSchema.getWritableItemFields('book')
    await started.promise
    release.resolve()
    const [res1, res2] = await Promise.all([first, second])
    expect(res1).toEqual(new Set(['title']))
    expect(res2).toEqual(new Set(['title']))
    expect(requests).toBe(1)
    const res3 = await itemSchema.getWritableItemFields('book')
    expect(res3).toEqual(new Set(['title']))
    expect(requests).toBe(1)
  })

  it('carries the error code in the status diagnosis so callers can route on it', async () => {
    serveStatus(mock, '/api/', 403, 'forbidden')
    const status = await provider.status()
    expect(status.connected).toBe(false)
    expect(status.diagnosis).toContain('ZOTERO_API_DISABLED')
  })

  it('formats non-ZoteroError errors with errorChain in status diagnosis', async () => {
    const client = testHttpClient(mock.baseUrl)
    const writer = testWriteClient(mock.baseUrl)
    const failingAuthorizer = {
      hasGrant: async () => {
        throw new Error('keyring disk failure')
      },
    } as unknown as WriteAuthorizer
    const customProvider = new LocalApiProvider({
      client,
      limits: () => PROVIDER_LIMITS,
      writer,
      authorizer: failingAuthorizer,
    })
    mock.route('GET', '/api/', (_req, res, helpers) => helpers.raw(200, {}, JSON.stringify({})))
    const status = await customProvider.status()
    expect(status.connected).toBe(false)
    expect(status.diagnosis).toContain('keyring disk failure')
  })
})
