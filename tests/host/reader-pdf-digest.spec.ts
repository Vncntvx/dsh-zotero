/** PDF fingerprints use the caller's actual workspace byte grants and cancellation. */
import { createHash } from 'node:crypto'
import { rename, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import RemoteAccessService from '@deepseek-ai/dsh-api-remote-access'
import TypertGatewayService from '@deepseek-ai/dsh-api-gateway'
import WorkspaceFiles from '@deepseek-ai/dsh-api-workspace-files'
import { createLiveSession } from '@deepseek-ai/dsh-agent-loop-testkit'
import { Peer } from '@deepseek-ai/dsh-client-connection'
import { LocalFileSystem } from '@deepseek-ai/dsh-fs-local'
import { SessionId } from '@deepseek-ai/dsh-session/types'
import ReaderService from '../../src/reader/service.js'
import { setupHostLane, type HostLane } from '../helpers/lanes/host-lane.js'
import { deferred } from '../helpers/sync.js'
import { withTempDir } from '../helpers/temp-dir.js'

declare module '@deepseek-ai/dsh-typert-protocol' {
  interface PrincipalMap {
    'pdf-test-guest': { readonly kind: 'pdf-test-guest' }
  }
}

let host: HostLane
beforeEach(async () => {
  host = await setupHostLane(
    {},
    {
      typert: true,
      sessions: 'memory',
      compose: async (ctx) => {
        await ctx.plugin(RemoteAccessService)
        await ctx.plugin(TypertGatewayService)
      },
    },
  )
})
afterEach(async () => await host.teardown())

const sessionId = SessionId('pdf-digest-test')
const body = new Uint8Array(1_500_001).map((_, index) => index % 251)

async function fixture(dir: string) {
  const { ctx } = host
  const path = join(dir, 'paper.pdf')
  await writeFile(path, body)
  await ctx.plugin(LocalFileSystem, { cwd: dir })
  ctx.provide('sandboxPolicy', {
    workspaceRoot: dir,
    resolve: () => ({ mode: 'workspace-write', workspaceRoot: dir }),
  } as never)
  await ctx.plugin(WorkspaceFiles, {
    maxBytes: 400_000,
    maxFileBytes: 32 * 1024 * 1024,
    maxLines: 5000,
    maxEntries: 2000,
    search: {
      maxResults: 512,
      maxEntries: 100_000,
      graceMs: 3000,
      timeoutMs: 30_000,
      stderrMaxBytes: 65_536,
    },
  })
  const reader = ctx.plugin(ReaderService)
  await reader
  await createLiveSession(ctx, { id: sessionId, meta: { cwd: dir, origin: 'subagent' } })
  const owner = new Peer(ctx, { principal: { kind: 'owner' } })
  const read = (peer: Peer, offset: number, length: number) =>
    ctx.typertGateway.invoke({
      namespace: 'workspaceFiles',
      method: 'readBytes',
      args: {
        workspaceFileScopeId: sessionId,
        location: { path },
        options: { range: { offset, length } },
      },
      peer,
    })
  const { absolutePath, version } = (await read(owner, 0, 65536)) as {
    absolutePath: string
    version: string
  }
  const request = { path, sessionId, version, length: body.length, absolutePath }
  const digest = (peer = owner, signal?: AbortSignal) =>
    ctx.typertGateway.invoke({
      namespace: 'zotero',
      method: 'readerPdfDigest',
      args: { request },
      peer,
      signal,
    })
  return { digest, reader, path }
}

it('hashes the same bytes through the native ranges and performs a final EOF check', async () => {
  await withTempDir(async (dir) => {
    const { digest } = await fixture(dir)
    const ranges = vi.spyOn(host.ctx.fs, 'readByteRange')
    await expect(digest()).resolves.toBe(
      `sha256:${createHash('sha256').update(body).digest('hex')}`,
    )
    expect(ranges.mock.calls.map(([, range]) => range)).toEqual([
      ...Array.from({ length: 3 }, (_, i) => ({ offset: i * 400_000, length: 400_000 })),
      { offset: 1_200_000, length: 300_001 },
      { offset: body.length, length: 1 },
    ])
  })
})

it('stops at the very next range after the requesting peer loses its byte grant', async () => {
  await withTempDir(async (dir) => {
    const { digest } = await fixture(dir)
    const guest = new Peer(host.ctx, { principal: { kind: 'pdf-test-guest' } })
    let permitted = true
    host.ctx.remoteAccess.registerPolicy('pdf-test-guest', {
      bindings: () => [
        {
          resource: { kind: 'global' },
          role: { name: 'digest-method', resource: 'global', actions: ['zotero/readerPdfDigest'] },
        },
        ...(permitted
          ? ([
              {
                resource: { kind: 'session', id: sessionId },
                role: {
                  name: 'session-bytes',
                  resource: 'session',
                  actions: ['workspaceFiles/readBytes'],
                },
              },
            ] as const)
          : []),
      ],
    })
    const files = host.ctx.fs
    const native = files.readByteRange.bind(files)
    const ranges = vi.spyOn(files, 'readByteRange').mockImplementation(async (...args) => {
      const result = await native(...args)
      permitted = false
      return result
    })
    await expect(digest(guest)).rejects.toMatchObject({
      code: 'remote-access/denied',
      details: { action: 'workspaceFiles/readBytes' },
    })
    expect(ranges).toHaveBeenCalledOnce()
  })
})

it('discards a digest when an equal-length replacement lands during the read', async () => {
  await withTempDir(async (dir) => {
    const { path, digest } = await fixture(dir)
    const replacement = join(dir, 'replacement.pdf')
    await writeFile(replacement, new Uint8Array(body.length))
    const files = host.ctx.fs
    const native = files.readByteRange.bind(files)
    vi.spyOn(files, 'readByteRange').mockImplementationOnce(async (...args) => {
      const result = await native(...args)
      await rename(replacement, path)
      return result
    })
    await expect(digest()).rejects.toMatchObject({ details: { code: 'ZOTERO_FILE_UNREADABLE' } })
  })
})

it('propagates Reader disposal into an active file read before releasing the service', async () => {
  await withTempDir(async (dir) => {
    const { reader, digest } = await fixture(dir)
    const started = deferred()
    const stopped = deferred()
    const files = host.ctx.fs
    const native = files.readByteRange.bind(files)
    vi.spyOn(files, 'readByteRange').mockImplementation(async (file, range, signal) => {
      if (range.offset === 0) return await native(file, range, signal)
      started.resolve()
      return await new Promise((_resolve, reject) =>
        signal!.addEventListener(
          'abort',
          () => {
            stopped.resolve()
            reject(signal!.reason)
          },
          { once: true },
        ),
      )
    })
    const opening = digest()
    const failed = expect(opening).rejects.toThrow()
    await started.promise
    await reader.dispose()
    await stopped.promise
    await failed
  })
})
