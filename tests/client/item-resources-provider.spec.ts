// @vitest-environment jsdom
/**
 * The zotero-item resource provider: address validation, access revocation,
 * change-driven rereads, revision floors, and teardown.
 */
import { createRequire } from 'node:module'
import * as store from '@deepseek-ai/dsh-client-store'
import { SlotTestRuntime } from '@deepseek-ai/dsh-client-test-runtime'
import { expect, it, vi } from 'vitest'
import type {
  ZoteroItemDetailView,
  ZoteroLibraryChangeView,
  ZoteroRemoteContract,
} from '../../src/contract.ts'
import {
  itemAddress,
  itemResources,
  latestItemRevision,
  readItemResource,
} from '../../src/client/item-resources.ts'
import type { SubscribeLibraryChanges } from '../../src/client/components/library/library-changes.ts'

const ref = 'zotero://user/0/item/ABCDEFGH?server=S1'
const detail = (title: string): ZoteroItemDetailView => ({
  ref,
  itemType: 'journalArticle',
  title,
  creators: [],
  abstractTruncated: false,
  tags: [],
  collections: [],
  children: { total: 0 },
})

interface Harness {
  runtime: SlotTestRuntime
  read: ReturnType<typeof vi.fn<ZoteroRemoteContract['item']>>
  pin: AbortController
  receive(frame: ZoteroLibraryChangeView): void
  setAccess(on: boolean): void
  changesSubscriberCount(): number
  dispose(): Promise<void>
}

let resourcePlugin: typeof import('@deepseek-ai/dsh-client-resources/client') | undefined
let loading: Promise<typeof import('@deepseek-ai/dsh-client-resources/client')> | undefined

function loadResourcePlugin(): Promise<typeof import('@deepseek-ai/dsh-client-resources/client')> {
  loading ??= (async () => {
    Object.defineProperty(window, '__ModuleLoader__', {
      configurable: true,
      value: {
        load({ factory }: { factory: (require: (name: string) => unknown) => unknown }) {
          resourcePlugin = factory((name) => {
            if (name === '@deepseek-ai/dsh-client-store') return store
            throw new Error(`Unexpected platform import: ${name}`)
          }) as typeof resourcePlugin
        },
      },
    })
    const bundlePath = createRequire(import.meta.url).resolve(
      '@deepseek-ai/dsh-client-resources/client',
    )
    await import(/* @vite-ignore */ bundlePath)
    if (resourcePlugin === undefined) throw new Error('Resource bundle did not register')
    return resourcePlugin
  })()
  return loading
}

async function boot(initialAccess = true): Promise<Harness> {
  const runtime = await SlotTestRuntime.create()
  const resources = await loadResourcePlugin()
  await runtime.ctx.plugin(resources)

  const listeners = new Set<(frame: ZoteroLibraryChangeView) => void>()
  const changes: SubscribeLibraryChanges = (listener) => {
    listeners.add(listener)
    return () => {
      listeners.delete(listener)
    }
  }
  const recent: { revision: number; frame: ZoteroLibraryChangeView }[] = []
  const receive = (frame: ZoteroLibraryChangeView) => {
    recent.push({ revision: recent.length + 1, frame })
    if (recent.length > 64) recent.shift()
    for (const listener of listeners) listener(frame)
  }
  let granted = initialAccess
  const accessListeners = new Set<() => void>()
  const access = {
    getSnapshot: () => granted,
    subscribe: (listener: () => void) => {
      accessListeners.add(listener)
      return () => {
        accessListeners.delete(listener)
      }
    },
  }
  const read = vi.fn<ZoteroRemoteContract['item']>(async () => ({
    ok: true,
    value: detail('first'),
  }))
  const pin = new AbortController()
  runtime.ctx.resources.register(
    itemResources(
      read,
      () => access,
      changes,
      (target) => latestItemRevision(recent, target),
    ),
  )
  runtime.ctx.resources.pin(itemAddress('session', ref), pin.signal)
  return {
    runtime,
    read,
    pin,
    receive,
    setAccess: (on) => {
      granted = on
      for (const listener of accessListeners) listener()
    },
    changesSubscriberCount: () => listeners.size,
    dispose: async () => {
      pin.abort()
      await runtime.dispose()
    },
  }
}

it('fails an address that does not decode to a canonical item address before reading', async () => {
  const h = await boot()
  try {
    const address = `dsh-resource://zotero-item/v1/session/${encodeURIComponent('zotero://user/0/item/BAD')}`
    await expect(
      readItemResource(h.runtime.ctx.resources, address, new AbortController().signal),
    ).rejects.toMatchObject({ code: 'zotero/item-address' })
    expect(h.read.mock.calls.every(([request]) => request.ref === ref)).toBe(true)
  } finally {
    await h.dispose()
  }
})

it('reports denied without reading and rereads once access returns', async () => {
  const h = await boot(false)
  try {
    const address = itemAddress('session', ref)
    const signal = new AbortController().signal
    const first = readItemResource(h.runtime.ctx.resources, address, signal)
    first.catch(() => {})
    await vi.waitFor(() => {
      expect(h.runtime.ctx.resources.source(address).getSnapshot().status).not.toBe('loading')
    })
    expect(h.read).not.toHaveBeenCalled()
    expect(h.runtime.ctx.resources.source(address).getSnapshot()).toMatchObject({
      status: 'live',
      value: { phase: 'denied' },
    })
    await expect(first).rejects.toThrow('Zotero item access is unavailable.')
    h.setAccess(true)
    await vi.waitFor(() =>
      expect(h.runtime.ctx.resources.source(address).getSnapshot()).toMatchObject({
        status: 'live',
        value: { phase: 'ready' },
      }),
    )
    await expect(readItemResource(h.runtime.ctx.resources, address, signal)).resolves.toMatchObject(
      { title: 'first' },
    )
  } finally {
    await h.dispose()
  }
})

it('rereads on a matching change and on a resync frame, but not on an unrelated one', async () => {
  const h = await boot()
  try {
    const address = itemAddress('session', ref)
    const signal = new AbortController().signal
    h.read.mockResolvedValueOnce({ ok: true, value: detail('first') })
    await expect(readItemResource(h.runtime.ctx.resources, address, signal)).resolves.toMatchObject(
      {
        title: 'first',
      },
    )
    h.receive({
      kind: 'committed',
      source: 'agent',
      sequence: 1,
      library: { type: 'user', id: 0 },
      serverId: 'S1',
      refs: ['zotero://user/0/item/UNRELAT1?server=S1'],
    })
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(h.read).toHaveBeenCalledTimes(1)
    h.read.mockResolvedValueOnce({ ok: true, value: detail('second') })
    h.receive({
      kind: 'committed',
      source: 'agent',
      sequence: 2,
      library: { type: 'user', id: 0 },
      serverId: 'S1',
      refs: [ref],
    })
    await expect(
      readItemResource(h.runtime.ctx.resources, address, signal, 2),
    ).resolves.toMatchObject({ title: 'second' })
    h.read.mockResolvedValueOnce({ ok: true, value: detail('third') })
    h.receive({ kind: 'resync', sequence: 3 })
    await expect(
      readItemResource(h.runtime.ctx.resources, address, signal, 3),
    ).resolves.toMatchObject({ title: 'third' })
    expect(h.read).toHaveBeenCalledTimes(3)
  } finally {
    await h.dispose()
  }
})

it('aborts the in-flight read when access is revoked and yields denied', async () => {
  const h = await boot()
  try {
    const address = itemAddress('session', ref)
    let readSignal: AbortSignal | undefined
    h.read.mockImplementationOnce(
      (_request, signal) =>
        new Promise((_resolve, reject) => {
          readSignal = signal
          signal?.addEventListener('abort', () => reject(new Error('aborted')), { once: true })
        }),
    )
    const pending = readItemResource(h.runtime.ctx.resources, address, new AbortController().signal)
    pending.catch(() => {})
    await vi.waitFor(() => expect(h.read).toHaveBeenCalledTimes(1))
    h.setAccess(false)
    await vi.waitFor(() => expect(readSignal?.aborted).toBe(true))
    await vi.waitFor(() =>
      expect(h.runtime.ctx.resources.source(address).getSnapshot()).toMatchObject({
        status: 'live',
        value: { phase: 'denied' },
      }),
    )
  } finally {
    await h.dispose()
  }
})

it('releases its change and access subscriptions when the pin is revoked', async () => {
  const h = await boot()
  try {
    const address = itemAddress('session', ref)
    await readItemResource(h.runtime.ctx.resources, address, new AbortController().signal)
    expect(h.changesSubscriberCount()).toBe(1)
    h.pin.abort()
    await vi.waitFor(() => expect(h.changesSubscriberCount()).toBe(0))
    const reads = h.read.mock.calls.length
    h.receive({
      kind: 'committed',
      source: 'owner',
      sequence: 1,
      library: { type: 'user', id: 0 },
      refs: [ref],
    })
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(h.read.mock.calls.length).toBe(reads)
  } finally {
    await h.dispose()
  }
})

it('keeps a stale ready value from satisfying a newer revision floor', async () => {
  const h = await boot()
  try {
    const address = itemAddress('session', ref)
    const controller = new AbortController()
    h.read.mockResolvedValueOnce({ ok: true, value: detail('old') })
    await expect(
      readItemResource(h.runtime.ctx.resources, address, new AbortController().signal),
    ).resolves.toMatchObject({ title: 'old' })
    const waiting = readItemResource(h.runtime.ctx.resources, address, controller.signal, 1)
    let settled = false
    void waiting.then(
      () => (settled = true),
      () => (settled = true),
    )
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(settled).toBe(false)
    h.read.mockResolvedValueOnce({ ok: true, value: detail('new') })
    h.receive({
      kind: 'committed',
      source: 'owner',
      sequence: 1,
      library: { type: 'user', id: 0 },
      serverId: 'S1',
      refs: [ref],
    })
    await expect(waiting).resolves.toMatchObject({ title: 'new' })
  } finally {
    await h.dispose()
  }
})
