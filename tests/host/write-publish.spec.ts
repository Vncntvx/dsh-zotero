/**
 * Owner-submitted writes reach the host library change stream: committed and
 * uncertain effects carry the parent refs, while declined and failed writes
 * publish nothing. The provider seam is stubbed so the real write dispatch
 * (including effect publication) runs end to end.
 */
import RemoteAccessService from '@deepseek-ai/dsh-api-remote-access'
import TypertGatewayService from '@deepseek-ai/dsh-api-gateway'
import { Peer } from '@deepseek-ai/dsh-client-connection'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { ZoteroLibraryService } from '../../src/library/service.js'
import { type HostLane, setupHostLane } from '../helpers/lanes/host-lane.js'

const PARENT = 'zotero://user/0/item/PARENT01?server=server-1'
const NOTE = 'zotero://user/0/item/NOTE0001?server=server-1'

let lane: HostLane | undefined
let peer: Peer | undefined

afterEach(async () => {
  await peer?.dispose()
  peer = undefined
  await lane?.teardown()
  lane = undefined
  vi.restoreAllMocks()
})

async function bootOwner(): Promise<HostLane> {
  lane = await setupHostLane(
    { writeEnabled: true, userWriteEnabled: true },
    {
      typert: true,
      compose: async (ctx) => {
        await ctx.plugin(RemoteAccessService)
        await ctx.plugin(TypertGatewayService)
      },
    },
  )
  await lane.ctx.plugin(ZoteroLibraryService, {})
  peer = new Peer(lane.ctx, { principal: { kind: 'owner' } })
  return lane
}

async function invoke(method: string, request: Record<string, unknown>): Promise<unknown> {
  if (lane === undefined || peer === undefined) throw new Error('Owner lane is not running.')
  return await lane.ctx.typertGateway.invoke({
    namespace: 'zotero',
    method,
    peer,
    args: { request },
  })
}

function providerCreateNote(active: HostLane) {
  const service = active.ctx.zotero as unknown as {
    providers: Map<string, { createNote: (...args: unknown[]) => Promise<unknown> }>
    config: { provider: string }
  }
  const provider = service.providers.get(service.config.provider)
  if (provider === undefined) throw new Error('Local provider is not registered.')
  return vi.spyOn(provider, 'createNote')
}

const appliedNote = {
  kind: 'applied' as const,
  ref: NOTE,
  key: 'NOTE0001',
  version: 1,
  parentItem: PARENT,
  collections: [],
  tags: [],
  sourceRefs: [],
  libraryVersion: 2,
  serverId: 'server-1',
}

describe('library change publication at the write seam', () => {
  it('publishes a committed frame that names both the note and its parent', async () => {
    const active = await bootOwner()
    providerCreateNote(active).mockResolvedValueOnce(appliedNote)
    const stop = new AbortController()
    const stream = active.ctx.zotero.libraryChanges.follow(stop.signal)
    expect((await stream.next()).value).toMatchObject({ kind: 'baseline' })
    try {
      await expect(invoke('writeNote', { ref: PARENT, markdown: 'Body' })).resolves.toMatchObject({
        kind: 'applied',
        operation: 'create',
        ref: NOTE,
      })
      expect((await stream.next()).value).toMatchObject({
        kind: 'committed',
        source: 'owner',
        serverId: 'server-1',
        library: { type: 'user', id: 0 },
        refs: [NOTE, PARENT],
      })
    } finally {
      stop.abort()
      await stream.return(undefined)
    }
  })

  it('publishes an uncertain frame for a committed-unverified note with its parent ref', async () => {
    const active = await bootOwner()
    providerCreateNote(active).mockResolvedValueOnce({
      kind: 'committed-unverified',
      committed: true,
      retryable: false,
      reason: 'commit-unknown',
      ref: NOTE,
      key: 'NOTE0001',
      parentRef: PARENT,
      serverId: 'server-1',
    })
    const stop = new AbortController()
    const stream = active.ctx.zotero.libraryChanges.follow(stop.signal)
    await stream.next()
    try {
      await expect(invoke('writeNote', { ref: PARENT, markdown: 'Body' })).resolves.toMatchObject({
        kind: 'committed-unverified',
      })
      expect((await stream.next()).value).toMatchObject({
        kind: 'uncertain',
        source: 'owner',
        serverId: 'server-1',
        library: { type: 'user', id: 0 },
        refs: [NOTE, PARENT],
      })
    } finally {
      stop.abort()
      await stream.return(undefined)
    }
  })

  it('publishes nothing when the write is declined or fails', async () => {
    const active = await bootOwner()
    const revision = active.ctx.zotero.libraryChanges.revision
    const spy = providerCreateNote(active)
      .mockResolvedValueOnce({ kind: 'declined' })
      .mockRejectedValueOnce(new Error('locator offline'))
    await expect(invoke('writeNote', { ref: PARENT, markdown: 'Body' })).resolves.toMatchObject({
      kind: 'declined',
    })
    expect(active.ctx.zotero.libraryChanges.revision).toBe(revision)
    await expect(invoke('writeNote', { ref: PARENT, markdown: 'Body' })).rejects.toBeTruthy()
    expect(active.ctx.zotero.libraryChanges.revision).toBe(revision)
    expect(spy).toHaveBeenCalledTimes(2)
  })
})
