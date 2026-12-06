/** The agent and owner switches authorize independent write entry points. */

import RemoteAccessService from '@deepseek-ai/dsh-api-remote-access'
import TypertGatewayService from '@deepseek-ai/dsh-api-gateway'
import { Peer } from '@deepseek-ai/dsh-client-connection'
import { afterEach, expect, it, vi } from 'vitest'
import { ZOTERO_CAPABILITY_UNAVAILABLE } from '../../../src/errors.js'
import { parseRef } from '../../../src/refs.js'
import type { ZoteroProvider } from '../../../src/types.js'
import { ZoteroLibraryService } from '../../../src/library/service.js'
import { setupHostLane, type HostLane } from '../../helpers/lanes/host-lane.js'

let lane: HostLane | undefined
let peer: Peer | undefined

afterEach(async () => {
  await peer?.dispose()
  peer = undefined
  await lane?.teardown()
  lane = undefined
})

it.each([
  { writeEnabled: false, userWriteEnabled: false },
  { writeEnabled: false, userWriteEnabled: true },
  { writeEnabled: true, userWriteEnabled: false },
  { writeEnabled: true, userWriteEnabled: true },
])(
  'keeps the Agent and owner write gates independent for %#',
  async ({ writeEnabled, userWriteEnabled }) => {
    lane = await setupHostLane(
      { writeEnabled, userWriteEnabled },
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
    expect(lane.tool('zotero_create_note') !== undefined).toBe(writeEnabled)

    if (userWriteEnabled) {
      const provider = (
        lane.ctx.zotero as unknown as { resolveProvider(): ZoteroProvider }
      ).resolveProvider()
      vi.spyOn(provider, 'preflightWrite').mockResolvedValueOnce({
        kind: 'item-delete',
        target: {
          ref: 'zotero://user/0/item/ITEMKEY1?server=server-1',
          serverId: 'server-1',
          version: 4,
          descendants: [],
        },
      })
      await expect(
        lane.ctx.typertGateway.invoke({
          namespace: 'zotero',
          method: 'previewItemTrash',
          peer,
          args: { request: { ref: 'zotero://user/0/item/ITEMKEY1' } },
        }),
      ).resolves.toMatchObject({ target: { version: 4 } })
    } else {
      await expect(
        lane.ctx.zotero.previewItemTrash(parseRef('zotero://user/0/item/ITEMKEY1')),
      ).rejects.toMatchObject({ code: ZOTERO_CAPABILITY_UNAVAILABLE })
    }
  },
)
