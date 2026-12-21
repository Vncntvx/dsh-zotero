// @vitest-environment jsdom
import { createRequire } from 'node:module'
import * as store from '@deepseek-ai/dsh-client-store'
import { SlotTestRuntime } from '@deepseek-ai/dsh-client-test-runtime'
import { expect, it, vi } from 'vitest'
import type { ZoteroItemDetailView, ZoteroLibraryChangeView } from '../../src/contract.ts'
import {
  itemAddress,
  itemResources,
  latestItemRevision,
  readItemResource,
} from '../../src/client/item-resources.ts'
import type { SubscribeLibraryChanges } from '../../src/client/components/library/library-changes.ts'

const ref = 'zotero://user/0/item/ABCDEFGH'
const detail: ZoteroItemDetailView = {
  ref,
  itemType: 'journalArticle',
  title: 'Kept item',
  creators: [],
  abstractTruncated: false,
  tags: [],
  collections: [],
  children: { total: 0 },
}

function unrelatedFrame(sequence: number): ZoteroLibraryChangeView {
  return {
    kind: 'committed',
    source: 'owner',
    sequence,
    library: { type: 'user', id: 0 },
    refs: [`zotero://user/0/item/UNRELAT${String(sequence % 1000).padStart(1, 'A')}`],
  }
}

it('reports no minimum revision after the recent change buffer fills with unrelated changes', () => {
  const recent = Array.from({ length: 64 }, (_, index) => ({
    revision: index + 1,
    frame: unrelatedFrame(index + 1),
  }))
  expect(latestItemRevision(recent, ref)).toBe(0)
})

it('returns a mounted item after 64 unrelated changes invalidate the revision floor', async () => {
  const runtime = await SlotTestRuntime.create()
  let resources:
    Pick<typeof import('@deepseek-ai/dsh-client-resources/client'), 'apply' | 'inject'> | undefined
  Object.defineProperty(window, '__ModuleLoader__', {
    configurable: true,
    value: {
      load({ factory }: { factory: (require: (name: string) => unknown) => unknown }) {
        resources = factory((name) => {
          if (name === '@deepseek-ai/dsh-client-store') return store
          throw new Error(`Unexpected platform import: ${name}`)
        }) as typeof resources
      },
    },
  })
  const bundlePath = createRequire(import.meta.url).resolve(
    '@deepseek-ai/dsh-client-resources/client',
  )
  await import(/* @vite-ignore */ bundlePath)
  if (resources === undefined) throw new Error('Resource bundle did not register')
  await runtime.ctx.plugin(resources)
  const listeners = new Set<(frame: ZoteroLibraryChangeView) => void>()
  const changes: SubscribeLibraryChanges = (listener) => {
    listeners.add(listener)
    return () => {
      listeners.delete(listener)
    }
  }
  const recent: { revision: number; frame: ZoteroLibraryChangeView }[] = []
  let revision = 0
  const receive = (frame: ZoteroLibraryChangeView) => {
    revision += 1
    recent.push({ revision, frame })
    if (recent.length > 64) recent.shift()
    for (const listener of listeners) listener(frame)
  }
  const access = {
    getSnapshot: () => true,
    subscribe: () => () => {},
  }
  const read = vi.fn(async () => ({ ok: true as const, value: detail }))
  const pin = new AbortController()
  try {
    runtime.ctx.resources.register(
      itemResources(
        read,
        () => access,
        changes,
        (target) => latestItemRevision(recent, target),
      ),
    )
    const address = itemAddress('session', ref)
    runtime.ctx.resources.pin(address, pin.signal)
    const signal = new AbortController().signal
    await expect(readItemResource(runtime.ctx.resources, address, signal)).resolves.toEqual(detail)
    for (let sequence = 1; sequence <= 64; sequence += 1) receive(unrelatedFrame(sequence))
    await expect(
      readItemResource(runtime.ctx.resources, address, signal, latestItemRevision(recent, ref)),
    ).resolves.toEqual(detail)
    expect(read).toHaveBeenCalledTimes(1)
  } finally {
    pin.abort()
    await runtime.dispose()
  }
})
