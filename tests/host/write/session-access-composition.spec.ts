/** The real access service refuses a guest before both Gateway dispatch and in-method writes. */
import RemoteAccessService from '@deepseek-ai/dsh-api-remote-access'
import TypertGatewayService from '@deepseek-ai/dsh-api-gateway'
import { Peer } from '@deepseek-ai/dsh-client-connection'
import { afterEach, expect, it, vi } from 'vitest'
import ReaderService from '../../../src/reader/service.js'
import { setupHostLane, type HostLane } from '../../helpers/lanes/host-lane.js'

declare module '@deepseek-ai/dsh-typert-protocol' {
  interface PrincipalMap {
    'zotero-audit-guest': { readonly kind: 'zotero-audit-guest'; readonly id: string }
  }
}
let lane: HostLane | undefined
afterEach(async () => {
  await lane?.teardown()
  lane = undefined
  vi.restoreAllMocks()
})

async function boot() {
  lane = await setupHostLane(
    { writeEnabled: true },
    {
      typert: true,
      compose: async (ctx) => {
        await ctx.plugin(RemoteAccessService)
        await ctx.plugin(TypertGatewayService)
      },
    },
  )
  await lane.ctx.plugin(ReaderService, {})
  const peer = new Peer(lane.ctx, { principal: { kind: 'zotero-audit-guest', id: 'guest' } })
  return { lane, peer }
}

it('refuses a Reader annotation write from a guest without session access', async () => {
  const { lane, peer } = await boot()
  const execute = vi.spyOn(lane.ctx.tools, 'execute')
  await expect(
    lane.ctx.typertGateway.invoke({
      peer,
      namespace: 'zotero',
      method: 'readerUpdateAnnotation',
      args: {
        request: {
          sessionId: 'protected-session',
          ref: 'zotero://user/0/annotation/ANNO0001',
          expectedVersion: 10,
          set: { annotationComment: 'unapproved' },
        },
      },
    }),
  ).rejects.toMatchObject({
    code: 'remote-access/denied',
    details: { action: 'zotero/readerUpdateAnnotation', reason: 'no-allow' },
  })
  expect(execute).not.toHaveBeenCalled()
  expect(lane.mock.requests).toHaveLength(0)
})
