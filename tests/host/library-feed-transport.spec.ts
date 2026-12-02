import { afterEach, expect, it, vi } from 'vitest'
import RemoteAccessService from '@deepseek-ai/dsh-api-remote-access'
import TypertGatewayService from '@deepseek-ai/dsh-api-gateway'
import { Peer } from '@deepseek-ai/dsh-client-connection'
import { createLibraryDataPlane } from '../../src/client/components/library/library-data-plane.ts'
import type { LibraryPanelWireFace } from '../../src/client/components/library/library-feed-types.ts'
import type { ZoteroLibrarySearchRequestView, ZoteroSearchResultView } from '../../src/contract.ts'
import ZoteroLibraryService from '../../src/library/index.ts'
import { setupHostLane, type HostLane } from '../helpers/lanes/host-lane.ts'
import { deferred } from '../helpers/sync.ts'

let lane: HostLane | undefined
afterEach(async () => {
  await lane?.teardown()
  lane = undefined
})

const request: ZoteroLibrarySearchRequestView = {
  scope: { kind: 'library' },
  sort: 'dateAdded',
  direction: 'desc',
  offset: 0,
  limit: 25,
  q: 'attention',
}

/**
 * The real host service + gateway under the shared plane: one Local API
 * request, two callers, and the transport closes only when the second leaves.
 * React's feed lifecycle is covered by the client-lane spec; this one proves
 * the reference count reaches the wire.
 */
it('closes the real Local API transport when the last caller releases a shared search', async () => {
  const host = await setupHostLane(
    {},
    {
      typert: true,
      compose: async (ctx) => {
        await ctx.plugin(RemoteAccessService)
        await ctx.plugin(TypertGatewayService)
      },
    },
  )
  lane = host
  await host.ctx.plugin(ZoteroLibraryService, {})
  const peer = new Peer(host.ctx, { principal: { kind: 'owner' } })
  const started = deferred<void>()
  const closed = deferred<void>()
  let live = false
  host.mock.route('GET', '/api/users/0/items/top', (_req, res) => {
    live = true
    res.once('close', () => {
      live = false
      closed.resolve()
    })
    started.resolve()
  })
  const search = vi.fn<LibraryPanelWireFace['search']>(async (input, signal) => ({
    ok: true,
    value: (await host.ctx.typertGateway.invoke({
      namespace: 'zotero',
      method: 'search',
      peer,
      args: { request: input },
      signal,
    })) as ZoteroSearchResultView,
  }))
  const unsupported = () => Promise.reject(new Error('unexpected feed request'))
  const plane = createLibraryDataPlane({
    search,
    browse: async (input) => ({
      ok: true,
      value: {
        kind: input.kind,
        limit: input.limit,
        items: [],
        offset: 0,
        total: 0,
        returned: 0,
      },
    }),
    collectionPath: unsupported,
    item: unsupported,
    childPage: unsupported,
    export: unsupported,
  })
  const first = new AbortController()
  const second = new AbortController()
  const firstRead = plane.search(request, first.signal).catch(() => undefined)
  const secondRead = plane.search(request, second.signal).catch(() => undefined)
  await started.promise
  expect(search).toHaveBeenCalledOnce()
  expect(host.mock.requests).toHaveLength(1)
  first.abort()
  await firstRead
  expect(live).toBe(true)
  second.abort()
  await secondRead
  await closed.promise
  expect(live).toBe(false)
  expect(host.mock.requests).toHaveLength(1)
})
