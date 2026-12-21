/**
 * Parent-read proofs at the zoteroLibrary service seam: an item read mints a
 * proof for its caller's peer, and a child page trusts it only while the same
 * peer presents it, the library has not touched the parent, and the read
 * itself did not race a change.
 */

import { afterEach, describe, expect, it, vi } from 'vitest'
import { writeEffects } from '../../src/library-changes.js'
import { ZoteroLibraryService } from '../../src/library/service.js'
import type { ZoteroChildPage, ZoteroItemDetail } from '../../src/types.js'
import { type HostLane, setupHostLane } from '../helpers/lanes/host-lane.js'

const LIVE_SIGNAL = new AbortController().signal
const REF = 'zotero://user/0/item/ABCD1234?server=HOST1'

let lane: HostLane | undefined

afterEach(async () => {
  await lane?.ctx.fiber.dispose()
  await lane?.teardown()
  lane = undefined
  vi.restoreAllMocks()
})

function detail(): ZoteroItemDetail {
  return {
    ref: REF,
    itemType: 'journalArticle',
    title: 'Paper 1',
    creators: [],
    abstractTruncated: false,
    tags: [],
    collections: [],
    relations: [],
    children: { total: 0 },
    bestAttachment: undefined,
  }
}

function page(): ZoteroChildPage {
  return {
    kind: 'notes',
    page: { total: 0, returned: 0, offset: 0, limit: 50, items: [] },
  }
}

async function boot(): Promise<{
  service: ZoteroLibraryService
  view: (id: string) => ZoteroLibraryService
}> {
  lane = await setupHostLane()
  await lane.ctx.plugin(ZoteroLibraryService, {})
  const base = lane.ctx.get('zoteroLibrary') as ZoteroLibraryService
  return {
    service: base,
    view: (id: string) => {
      const invocation = { peer: { id, principal: { kind: 'owner' }, signal: LIVE_SIGNAL } }
      return lane!.ctx.extend({ invocation } as never).get('zoteroLibrary') as ZoteroLibraryService
    },
  }
}

describe('zoteroLibrary parent proofs', () => {
  it('mints a proof on a bare item read and marks the child page verified for the same peer', async () => {
    const { view } = await boot()
    const owner = view('peer-one')
    vi.spyOn(lane!.ctx.zotero, 'get').mockResolvedValueOnce(detail())
    const read = await owner.item({ ref: REF, include: [] }, LIVE_SIGNAL)
    expect(typeof read.parentProof).toBe('string')

    const childPageSpy = vi.spyOn(lane!.ctx.zotero, 'childPage').mockResolvedValueOnce(page())
    await owner.childPage(
      { ref: REF, kind: 'notes', offset: 0, limit: 50, parentProof: read.parentProof },
      LIVE_SIGNAL,
    )
    expect(childPageSpy.mock.calls[0]?.[0]).toMatchObject({ verifiedParent: true })
  })

  it('mints no proof for an item read that includes children or raced a change', async () => {
    const { view } = await boot()
    const owner = view('peer-one')
    vi.spyOn(lane!.ctx.zotero, 'get').mockResolvedValueOnce(detail())
    const included = await owner.item(
      { ref: 'zotero://user/0/item/INCL0001', include: ['notes'] },
      LIVE_SIGNAL,
    )
    expect(included.parentProof).toBeUndefined()

    vi.spyOn(lane!.ctx.zotero, 'get').mockImplementationOnce(async () => {
      lane!.ctx.zotero.libraryChanges.publish(
        writeEffects({ kind: 'applied', ref: REF, serverId: 'HOST1' }, 'agent')[0]!,
      )
      return detail()
    })
    const raced = await owner.item({ ref: REF, include: [] }, LIVE_SIGNAL)
    expect(raced.parentProof).toBeUndefined()
  })

  it('does not verify a child page whose proof belongs to another peer or is unknown', async () => {
    const { view } = await boot()
    const owner = view('peer-one')
    const other = view('peer-two')
    vi.spyOn(lane!.ctx.zotero, 'get').mockResolvedValueOnce(detail())
    const read = await owner.item({ ref: REF, include: [] }, LIVE_SIGNAL)

    const childPageSpy = vi.spyOn(lane!.ctx.zotero, 'childPage').mockResolvedValue(page())
    await other.childPage(
      { ref: REF, kind: 'notes', offset: 0, limit: 50, parentProof: read.parentProof },
      LIVE_SIGNAL,
    )
    await owner.childPage(
      { ref: REF, kind: 'notes', offset: 0, limit: 50, parentProof: 'unknown' },
      LIVE_SIGNAL,
    )
    expect(childPageSpy.mock.calls[0]?.[0]).not.toHaveProperty('verifiedParent')
    expect(childPageSpy.mock.calls[1]?.[0]).not.toHaveProperty('verifiedParent')
  })

  it('refuses a verified child page when a later change touched the parent', async () => {
    const { view } = await boot()
    const owner = view('peer-one')
    vi.spyOn(lane!.ctx.zotero, 'get').mockResolvedValueOnce(detail())
    const read = await owner.item({ ref: REF, include: [] }, LIVE_SIGNAL)
    lane!.ctx.zotero.libraryChanges.publish(
      writeEffects(
        { kind: 'applied', ref: 'zotero://user/0/item/NOTE0001?server=HOST1', parentItem: REF },
        'agent',
      )[0]!,
    )
    const childPageSpy = vi.spyOn(lane!.ctx.zotero, 'childPage').mockResolvedValue(page())
    await owner.childPage(
      { ref: REF, kind: 'notes', offset: 0, limit: 50, parentProof: read.parentProof },
      LIVE_SIGNAL,
    )
    expect(childPageSpy.mock.calls[0]?.[0]).not.toHaveProperty('verifiedParent')
  })

  it('reports item-stale when the parent changes while its child page loads', async () => {
    const { view } = await boot()
    const owner = view('peer-one')
    vi.spyOn(lane!.ctx.zotero, 'get').mockResolvedValueOnce(detail())
    const read = await owner.item({ ref: REF, include: [] }, LIVE_SIGNAL)
    vi.spyOn(lane!.ctx.zotero, 'childPage').mockImplementationOnce(async () => {
      lane!.ctx.zotero.libraryChanges.publish(
        writeEffects({ kind: 'applied', ref: REF, serverId: 'HOST1' }, 'owner')[0]!,
      )
      return page()
    })
    await expect(
      owner.childPage(
        { ref: REF, kind: 'notes', offset: 0, limit: 50, parentProof: read.parentProof },
        LIVE_SIGNAL,
      ),
    ).rejects.toMatchObject({ code: 'zotero/item-stale' })
  })

  it('forgets a peer proofs once its invocation signal aborts', async () => {
    await boot()
    const controller = new AbortController()
    const invocation = {
      peer: { id: 'peer-abort', principal: { kind: 'owner' }, signal: controller.signal },
    }
    const bound = lane!.ctx
      .extend({ invocation } as never)
      .get('zoteroLibrary') as ZoteroLibraryService
    vi.spyOn(lane!.ctx.zotero, 'get').mockResolvedValueOnce(detail())
    const read = await bound.item({ ref: REF, include: [] }, LIVE_SIGNAL)
    controller.abort()
    const childPageSpy = vi.spyOn(lane!.ctx.zotero, 'childPage').mockResolvedValueOnce(page())
    await bound.childPage(
      { ref: REF, kind: 'notes', offset: 0, limit: 50, parentProof: read.parentProof },
      LIVE_SIGNAL,
    )
    expect(childPageSpy.mock.calls[0]?.[0]).not.toHaveProperty('verifiedParent')
  })
})
