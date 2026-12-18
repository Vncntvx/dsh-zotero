import RemoteAccessService from '@deepseek-ai/dsh-api-remote-access'
import TypertGatewayService from '@deepseek-ai/dsh-api-gateway'
import { Peer } from '@deepseek-ai/dsh-client-connection'
import { afterEach, expect, it, vi } from 'vitest'
import ReaderService from '../../../src/reader/index.js'
import { setupHostLane, type HostLane } from '../../helpers/lanes/host-lane.js'

let lane: HostLane | undefined
let peer: Peer | undefined

afterEach(async () => {
  await peer?.dispose()
  peer = undefined
  await lane?.teardown()
  lane = undefined
})

it('allows an owner Reader edit without a session service or Agent approval', async () => {
  lane = await setupHostLane(
    { userWriteEnabled: true },
    {
      typert: true,
      compose: async (ctx) => {
        await ctx.plugin(RemoteAccessService)
        await ctx.plugin(TypertGatewayService)
      },
    },
  )
  await lane.ctx.plugin(ReaderService)
  peer = new Peer(lane.ctx, { principal: { kind: 'owner' } })
  const update = vi.spyOn(lane.ctx.zotero, 'updateItem').mockResolvedValueOnce({
    kind: 'applied',
    ref: 'zotero://user/0/annotation/ANNO0001?server=server-1',
    version: 12,
    changed: ['annotationComment'],
    libraryVersion: 25,
    serverId: 'server-1',
  })

  await expect(
    lane.ctx.typertGateway.invoke({
      namespace: 'zotero',
      method: 'readerUpdateAnnotation',
      peer,
      args: {
        request: {
          sessionId: 'idle-reader-context',
          ref: 'zotero://user/0/annotation/ANNO0001',
          expectedVersion: 11,
          set: { annotationComment: 'Updated comment' },
        },
      },
    }),
  ).resolves.toMatchObject({
    kind: 'applied',
    operation: 'updateAnnotation',
    ref: 'zotero://user/0/annotation/ANNO0001?server=server-1',
  })
  expect(update).toHaveBeenCalledWith(
    {
      item: {
        kind: 'annotation',
        key: 'ANNO0001',
        library: { type: 'user', id: 0 },
      },
      expectedVersion: 11,
      set: { annotationComment: 'Updated comment' },
    },
    expect.objectContaining({ source: 'owner-submitted' }),
  )
  expect(lane.ctx.get('userQuestions')).toBeUndefined()
  expect(lane.mock.requests).toHaveLength(0)
})

it('returns attachment and instance identity for an owner Reader annotation receipt', async () => {
  lane = await setupHostLane(
    { userWriteEnabled: true },
    {
      typert: true,
      compose: async (ctx) => {
        await ctx.plugin(RemoteAccessService)
        await ctx.plugin(TypertGatewayService)
      },
    },
  )
  await lane.ctx.plugin(ReaderService)
  peer = new Peer(lane.ctx, { principal: { kind: 'owner' } })
  const attachmentRef = 'zotero://user/0/attachment/ATTACH01'
  const serverId = 'server-2'
  vi.spyOn(lane.ctx.reader, 'readerPdfDigest').mockResolvedValue(`sha256:${'a'.repeat(64)}`)
  vi.spyOn(lane.ctx.zotero, 'resolveAttachment').mockResolvedValue({
    ref: attachmentRef,
    kind: 'file',
    path: '/library/paper.pdf',
    title: 'paper.pdf',
    contentType: 'application/pdf',
  })
  const create = vi.spyOn(lane.ctx.zotero, 'createAnnotations').mockResolvedValueOnce({
    serverId,
    created: [],
    unverified: [
      {
        op: 'create',
        index: 0,
        committed: true,
        retryable: false,
        reason: 'commit-unknown',
        serverId,
      },
    ],
    failed: [],
  })

  await expect(
    lane.ctx.typertGateway.invoke({
      namespace: 'zotero',
      method: 'readerCreateAnnotations',
      peer,
      args: {
        request: {
          sessionId: 'idle-reader-context',
          ref: attachmentRef,
          type: 'highlight',
          color: '#ffd400',
          file: {
            path: 'papers/paper.pdf',
            absolutePath: '/library/paper.pdf',
            version: 'file-v1',
            length: 42,
            fingerprint: `sha256:${'a'.repeat(64)}`,
          },
          pages: [
            {
              pageIndex: 0,
              pageLabel: '1',
              text: 'Selected text',
              textOffset: 0,
              top: 8,
              rects: [{ x: 1, y: 2, width: 3, height: 4 }],
            },
          ],
        },
      },
    }),
  ).resolves.toEqual({
    kind: 'settled',
    operation: 'createAnnotations',
    attachmentRef: `${attachmentRef}?server=${serverId}`,
    serverId,
    pages: [{ pageIndex: 0, status: 'committed-unverified' }],
  })
  expect(create).toHaveBeenCalledWith(
    expect.objectContaining({ attachment: expect.objectContaining({ key: 'ATTACH01' }) }),
    expect.objectContaining({ source: 'owner-submitted' }),
    expect.any(Function),
  )
  expect(lane.mock.requests).toHaveLength(0)
})

it('allows an owner Reader note edit as owner-submitted without Agent approval', async () => {
  lane = await setupHostLane(
    { userWriteEnabled: true },
    {
      typert: true,
      compose: async (ctx) => {
        await ctx.plugin(RemoteAccessService)
        await ctx.plugin(TypertGatewayService)
      },
    },
  )
  await lane.ctx.plugin(ReaderService)
  peer = new Peer(lane.ctx, { principal: { kind: 'owner' } })
  const modify = vi.spyOn(lane.ctx.zotero, 'modifyNote').mockResolvedValueOnce({
    kind: 'applied',
    ref: 'zotero://user/0/item/NOTE0001?server=server-1',
    version: 12,
    libraryVersion: 25,
    serverId: 'server-1',
  })

  await expect(
    lane.ctx.typertGateway.invoke({
      namespace: 'zotero',
      method: 'readerWriteNote',
      peer,
      args: {
        request: {
          sessionId: 'idle-reader-context',
          operation: 'edit',
          ref: 'zotero://user/0/item/NOTE0001',
          expectedVersion: 11,
          edits: [{ offset: 3, text: 'Revised note' }],
        },
      },
    }),
  ).resolves.toMatchObject({
    kind: 'applied',
    operation: 'edit',
    ref: 'zotero://user/0/item/NOTE0001?server=server-1',
  })
  expect(modify).toHaveBeenCalledWith(
    {
      operation: 'edit',
      expectedVersion: 11,
      item: { kind: 'item', key: 'NOTE0001', library: { type: 'user', id: 0 } },
      edits: [{ offset: 3, text: 'Revised note' }],
    },
    expect.objectContaining({ source: 'owner-submitted' }),
  )
  expect(lane.ctx.get('userQuestions')).toBeUndefined()
  expect(lane.mock.requests).toHaveLength(0)
})
