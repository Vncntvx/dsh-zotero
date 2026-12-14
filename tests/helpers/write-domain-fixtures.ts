/** Shared mock shapes, keys, and authorizer wiring for local write specs. */

import { WriteAuthorizer } from '../../src/write-auth.js'
import { resolveCollectionsMixed, ScopeDirectory } from '../../src/local/scope-directory.js'
import { ItemSchemaDirectory } from '../../src/local/item-schema-directory.js'
import { PERSONAL_LIBRARY, parseRef } from '../../src/refs.js'
import type { WriteDomainDeps } from '../../src/local/write-deps.js'
import type { ZoteroObjectRef } from '../../src/types.js'
import { MockZotero } from './mock-zotero.js'
import { testHttpClient, testWriteClient } from './test-clients.js'

import {
  WRITE_SERVER_ID as SERVER_ID,
  WRITE_ITEM_KEY as ITEM_KEY,
  NEW_NOTE_KEY as NEW_KEY,
  WRITE_COLLECTION_KEY as COLLECTION_KEY,
  SECOND_COLLECTION_KEY,
} from './server/keys.js'
export { SERVER_ID, ITEM_KEY, NEW_KEY, COLLECTION_KEY, SECOND_COLLECTION_KEY }

export const ITEM_REF: ZoteroObjectRef = parseRef(`zotero://user/0/item/${ITEM_KEY}`)
export const SOURCE_REF: ZoteroObjectRef = parseRef('zotero://user/0/item/SOURCE01')

export function itemJson(
  key: string,
  version: number,
  data: Record<string, unknown> = {},
): unknown {
  return {
    key,
    version,
    library: { type: 'user', id: 0, name: 'Personal' },
    links: {},
    meta: {},
    data: { key, version, itemType: 'journalArticle', ...data },
  }
}

export function batchBody(key: string, version: number, data: Record<string, unknown>): string {
  return JSON.stringify({
    successful: {
      '0': {
        key,
        version,
        data: { key, version, itemType: 'note', note: '<p>x</p>', ...data },
      },
    },
    success: { '0': key },
    unchanged: {},
    failed: {},
  })
}

export function batchHeaders(version: number): Record<string, string> {
  return { 'Zotero-Server-ID': SERVER_ID, 'Last-Modified-Version': String(version) }
}

/** Subsequent GETs observe PATCH results, omitting cleared fields like Zotero. */
export function serveMetadataItem(
  mock: MockZotero,
  initial: Record<string, unknown>,
  nextVersion: number,
): void {
  const data: Record<string, unknown> = { tags: [], collections: [], ...initial }
  let version = 10
  const path = `/api/users/0/items/${ITEM_KEY}`
  mock.route('GET', path, (_req, _res, h) =>
    h.json(itemJson(ITEM_KEY, version, data), batchHeaders(version)),
  )
  mock.route('PATCH', path, (_req, _res, h) => {
    const patch: Record<string, unknown> = JSON.parse(mock.requests.at(-1)!.body)
    if (patch.version !== version) return h.raw(412, batchHeaders(version), 'Stale')
    for (const [field, value] of Object.entries(patch)) {
      if (field === 'version') continue
      if (value === '') delete data[field]
      else data[field] = value
    }
    version = nextVersion++
    h.raw(204, batchHeaders(version), '')
  })
}

export function writeDeps(mock: MockZotero): {
  deps: WriteDomainDeps
  directory: ScopeDirectory
  authorizer: WriteAuthorizer
} {
  const client = testHttpClient(mock.baseUrl, { maxResponseBytes: 1_000_000 })
  const writer = testWriteClient(mock.baseUrl, { maxResponseBytes: 1_000_000 })
  const authorizer = new WriteAuthorizer({ client: writer, persistKey: () => true })
  const directory = new ScopeDirectory(
    client,
    () => 1000,
    () => 4,
  )
  const itemSchema = new ItemSchemaDirectory(client)
  const deps: WriteDomainDeps = {
    client,
    writer,
    authorizer,
    resolveCollection: (refOrName, signal) =>
      resolveCollectionsMixed(
        directory,
        [refOrName],
        PERSONAL_LIBRARY,
        signal,
        client.serverId,
      ).then((refs) => refs[0]!),
    resolveCollections: (inputs, signal) =>
      resolveCollectionsMixed(directory, inputs, PERSONAL_LIBRARY, signal, client.serverId),
    itemTypeFields: (itemType, signal) => itemSchema.getWritableItemFields(itemType, signal),
    onCollectionsChanged: () => directory.invalidate(PERSONAL_LIBRARY, 'collections'),
  }
  return { deps, directory, authorizer }
}

/**
 * Serve one item read for a write precondition: the one home for this route
 * so the write-domain specs cannot drift on mock shape. The default body is
 * the standard `itemJson` shape with both write-relevant arrays present;
 * `body` replaces it verbatim (malformed shapes), `serverId` varies the
 * identity, and `version: 'omit'` drops the version header the way a
 * protocol-drift mock would.
 */
export function serveItemRead(
  mock: MockZotero,
  options: {
    key?: string
    data?: Record<string, unknown>
    body?: unknown
    serverId?: string
    version?: number | 'omit'
  } = {},
): void {
  const key = options.key ?? ITEM_KEY
  const headers: Record<string, string> = {
    'Zotero-Server-ID': options.serverId ?? SERVER_ID,
  }
  if (options.version !== 'omit') {
    const version = options.version ?? 10
    headers['Last-Modified-Version'] = String(version)
  }
  const payload =
    options.body ??
    itemJson(key, options.version === 'omit' ? 10 : (options.version ?? 10), {
      tags: [],
      collections: [],
      ...options.data,
    })
  mock.route('GET', `/api/users/0/items/${key}`, (_req, res, helpers) =>
    helpers.raw(200, headers, JSON.stringify(payload)),
  )
}

/** Register the authorize dialog answering with a persistent grant. */
export function grantAuthorize(mock: MockZotero): void {
  mock.route('POST', '/api/local/authorize', (_req, res, helpers) =>
    helpers.raw(
      200,
      { 'Zotero-Server-ID': SERVER_ID },
      JSON.stringify({ key: 'R'.repeat(32), remember: true }),
    ),
  )
}

/** Start the mock with the identity and collection listing every write spec needs. */
export async function startWriteDomainMock(): Promise<MockZotero> {
  const mock = await MockZotero.start()
  mock.route('GET', '/api/', (_req, res, helpers) =>
    helpers.raw(200, { 'Zotero-Server-ID': SERVER_ID }, JSON.stringify({})),
  )
  mock.route('GET', '/api/users/0/collections', (_req, res, helpers) =>
    helpers.json(
      [
        {
          key: COLLECTION_KEY,
          version: 3,
          library: { type: 'user', id: 0 },
          data: { key: COLLECTION_KEY, name: '方法论' },
        },
        {
          key: SECOND_COLLECTION_KEY,
          version: 4,
          library: { type: 'user', id: 0 },
          data: { key: SECOND_COLLECTION_KEY, name: 'Second' },
        },
      ],
      { 'Zotero-Server-ID': SERVER_ID, 'Last-Modified-Version': '20' },
    ),
  )
  // The sibling-name check reads the parent's children (or the top level)
  // paginated with an honest total, so both shapes are served here.
  mock.route('GET', '/api/users/0/collections/top', (_req, res, helpers) =>
    helpers.json(
      [
        {
          key: COLLECTION_KEY,
          version: 3,
          library: { type: 'user', id: 0 },
          data: { key: COLLECTION_KEY, name: '方法论' },
        },
        {
          key: SECOND_COLLECTION_KEY,
          version: 4,
          library: { type: 'user', id: 0 },
          data: { key: SECOND_COLLECTION_KEY, name: 'Second' },
        },
      ],
      { 'Zotero-Server-ID': SERVER_ID, 'Total-Results': '2' },
    ),
  )
  mock.route(
    'GET',
    `/api/users/0/collections/${COLLECTION_KEY}/collections`,
    (_req, res, helpers) =>
      helpers.json([], { 'Zotero-Server-ID': SERVER_ID, 'Total-Results': '0' }),
  )
  mock.route('GET', `/api/users/0/collections/${COLLECTION_KEY}`, (_req, res, helpers) =>
    helpers.json({
      key: COLLECTION_KEY,
      version: 3,
      library: { type: 'user', id: 0 },
      data: { key: COLLECTION_KEY, name: '方法论' },
    }),
  )
  return mock
}

/**
 * Narrow a write-domain result to its `applied` arm so tests can read the
 * saved fields without casting. Throws with the actual kind on mismatch.
 */
export function expectApplied<T extends { kind: string }>(
  result: T,
): asserts result is Extract<T, { kind: 'applied' }> {
  if (result.kind !== 'applied') {
    throw new Error(`expected kind "applied", got ${JSON.stringify(result.kind)}`)
  }
}
