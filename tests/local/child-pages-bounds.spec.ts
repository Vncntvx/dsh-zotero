import { expect, it, vi } from 'vitest'
import { childPages } from '../../src/local/children-wire.ts'
import { MAX_LISTING_PAGES } from '../../src/local/pagination.ts'
import { noteRow } from '../helpers/server/objects.ts'
import type { ZoteroHttpClient } from '../../src/http-client.ts'

it('refuses a child listing after the shared page limit', async () => {
  const getJson = vi.fn(async () => ({
    json: [noteRow()],
    headers: new Headers({
      'Last-Modified-Version': '1',
      'Server-ID': 'S1',
      'Total-Results': String(MAX_LISTING_PAGES + 1),
    }),
  }))
  const client = { getJson } as unknown as ZoteroHttpClient

  await expect(
    (async () => {
      for await (const _page of childPages(
        { client },
        {
          key: 'ABCD1234',
          library: { type: 'user', id: 0 },
          serverId: 'S1',
          kind: 'notes',
        },
      )) {
        // Consume the stream to exercise its automatic pagination path.
      }
    })(),
  ).rejects.toThrow(`${MAX_LISTING_PAGES}-page limit`)
  expect(getJson).toHaveBeenCalledTimes(MAX_LISTING_PAGES)
})
