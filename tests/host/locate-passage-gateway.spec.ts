import { expect, it, vi } from 'vitest'
import TypertGatewayService from '@deepseek-ai/dsh-api-gateway'
import RemoteAccessService from '@deepseek-ai/dsh-api-remote-access'
import {
  ConnectionAuthentication,
  HostConnectionService,
  Peer,
} from '@deepseek-ai/dsh-client-connection'
import { buildSessionHeader, SessionId } from '@deepseek-ai/dsh-session'
import type { ZoteroLocatePassageCandidateView } from '../../src/contract.ts'
import { ZOTERO_NOT_FOUND } from '../../src/error-codes.ts'
import type { ZoteroService } from '../../src/service.ts'
import type { ZoteroSearchResult } from '../../src/types.ts'
import { setupHostLane } from '../helpers/lanes/host-lane.ts'
import { deferred } from '../helpers/sync.ts'

declare module '@deepseek-ai/dsh-typert-protocol' {
  interface PrincipalMap {
    'locate-test-guest': { readonly kind: 'locate-test-guest' }
  }
}

const text = 'a sufficiently long selected answer passage'

it('enforces the live session and global grants through the Gateway', async () => {
  const host = await setupHostLane(
    {},
    {
      typert: true,
      sessions: 'memory',
      compose: async (ctx) => {
        ctx.typert.resources.register('session', { field: 'sessionId' })
        await ctx.plugin((scope) => {
          new ConnectionAuthentication(scope)
          new HostConnectionService(scope, [])
        })
        await ctx.plugin(RemoteAccessService)
        await ctx.plugin(TypertGatewayService)
      },
    },
  )
  const cleanup: Array<() => Promise<void>> = []
  try {
    const { ctx } = host
    const sessionId = SessionId('locate-session')
    const firstData = await ctx.sessionData.create(buildSessionHeader(sessionId))
    const firstSession = ctx.sessions.prepare(firstData, { mode: 'create' })
    const detachFirst = ctx.sessions.enter(firstSession)
    ctx.sessions.announce(firstSession)
    cleanup.push(async () => {
      detachFirst()
      await firstData.close()
    })
    const peer = new Peer(ctx, { principal: { kind: 'locate-test-guest' } })
    let sessionAllowed = true
    let globalAllowed = false
    ctx.remoteAccess.registerPolicy('locate-test-guest', {
      bindings: () => [
        ...(sessionAllowed
          ? ([
              {
                resource: { kind: 'session', id: sessionId },
                role: {
                  name: 'session-locate',
                  resource: 'session',
                  actions: ['zotero/locatePassage'],
                },
              },
            ] as const)
          : []),
        ...(globalAllowed
          ? ([
              {
                resource: { kind: 'global' },
                role: {
                  name: 'library-locate',
                  resource: 'global',
                  actions: ['zotero/locatePassage'],
                },
              },
            ] as const)
          : []),
      ],
    })
    const locate = (
      scope: 'session' | 'library',
      id = sessionId,
      caller = peer,
      signal?: AbortSignal,
    ) =>
      ctx.typertGateway.invoke({
        namespace: 'zotero',
        method: 'locatePassage',
        args: { request: { sessionId: id, scope, text } },
        peer: caller,
        ...(signal && { signal }),
      })
    const service = ctx.get('zotero') as ZoteroService
    const search = vi.spyOn(service, 'search')
    await expect(locate('session')).resolves.toEqual({ candidates: [] })
    await expect(locate('session', SessionId('another-session'))).rejects.toMatchObject({
      code: 'remote-access/denied',
    })
    await expect(locate('library')).rejects.toMatchObject({ code: 'remote-access/denied' })
    expect(search).not.toHaveBeenCalled()
    expect(host.mock.requests).toEqual([])
    const owner = new Peer(ctx, { principal: { kind: 'owner' } })
    await expect(locate('session', sessionId, owner)).resolves.toEqual({ candidates: [] })

    const wire = (ctx.get('connection') as HostConnectionService).createSharedFetchHandler('/api')
    const ref = 'zotero://user/0/item/PAPER001'
    const attachmentRef = 'zotero://user/0/attachment/PDF00001'
    const pub = { ref, text, previewTruncated: false }
    const candidates: ZoteroLocatePassageCandidateView[] = [
      {
        ...pub,
        source: 'annotation',
        sourceRef: 'zotero://user/0/annotation/ANNOT001',
        matchedField: 'comment',
        attachmentRef,
        position: {
          pageIndex: 1,
          rects: Array.from({ length: 1024 }, (_, x) => ({ x, y: 2, width: 1, height: 1 })),
        },
      },
      { ...pub, source: 'note', sourceRef: ref, noteVersion: 3, start: 9, end: 9 + text.length },
      { ...pub, source: 'abstract', sourceRef: ref },
      { ...pub, source: 'fulltext', sourceRef: attachmentRef, attachmentRef },
      {
        ...pub,
        source: 'parsed',
        sourceRef: attachmentRef,
        attachmentRef,
        start: 10,
        end: 40,
        artifactId: 'a'.repeat(64),
        fingerprint: 'b'.repeat(64),
      },
    ]
    vi.spyOn(service, 'locatePassage').mockResolvedValueOnce({ candidates })
    const result = await wire.fetch(
      new Request('http://host/api/zotero/locatePassage', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          type: 'client-request',
          rpcId: 'locate-test',
          method: 'zotero/locatePassage',
          payload: { args: { request: { sessionId, scope: 'session', text } } },
        }),
      }),
      owner,
    )
    expect(result.status).toBe(200)
    expect(await result.json()).toMatchObject({ result: { ok: true, value: { candidates } } })
    const emptySearch: ZoteroSearchResult = {
      scope: { kind: 'library', library: { type: 'user', id: 0 } },
      total: 0,
      offset: 0,
      returned: 0,
      items: [],
    }
    search.mockResolvedValue(emptySearch)
    await expect(locate('library', sessionId, owner)).resolves.toEqual({ candidates: [] })
    globalAllowed = true
    await expect(locate('library')).resolves.toEqual({ candidates: [] })
    search.mockImplementationOnce(async () => {
      sessionAllowed = false
      return emptySearch
    })
    await expect(locate('library')).rejects.toMatchObject({ code: 'remote-access/denied' })
    await expect(locate('session')).rejects.toMatchObject({ code: 'remote-access/denied' })
    globalAllowed = false
    await expect(locate('library')).rejects.toMatchObject({ code: 'remote-access/denied' })
    expect(search).toHaveBeenCalledTimes(3)

    const enteredSearch = deferred()
    const releaseSearch = deferred()
    search.mockImplementationOnce(async () => {
      enteredSearch.resolve()
      await releaseSearch.promise
      return emptySearch
    })
    const stale = expect(locate('library', sessionId, owner)).rejects.toMatchObject({
      details: { code: ZOTERO_NOT_FOUND },
    })
    try {
      await enteredSearch.promise
      detachFirst()
      expect(ctx.sessions.get(sessionId)).toBeUndefined()
      const replacementData = await ctx.sessionData.create(buildSessionHeader(sessionId))
      const replacement = ctx.sessions.prepare(replacementData, { mode: 'create' })
      const detachReplacement = ctx.sessions.enter(replacement)
      cleanup.push(async () => {
        detachReplacement()
        await replacementData.close()
      })
      ctx.sessions.announce(replacement)
      expect(ctx.sessions.get(sessionId)).toBe(replacement)
    } finally {
      releaseSearch.resolve()
      await stale
    }
    await expect(locate('session', sessionId, owner)).resolves.toEqual({ candidates: [] })

    for (const reason of [
      null,
      undefined,
      { toRemoteError: false },
      new Error('unknown failure'),
    ]) {
      search.mockRejectedValueOnce(reason)
      await expect(locate('library', sessionId, owner)).rejects.toBe(reason)
    }
    for (const reason of [null, 'cancel without an Error']) {
      await expect(
        locate('library', sessionId, owner, AbortSignal.abort(reason)),
      ).rejects.toMatchObject({ code: 'gateway/cancelled', cause: reason })
    }
  } finally {
    for (const dispose of cleanup) await dispose()
    await host.teardown()
  }
})
