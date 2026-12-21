import { describe, expect, it, vi } from 'vitest'
import { applyEntry, fakeWorld, type FakeApplyWorld } from './helpers/apply-world.ts'
import { itemAddress } from '../../src/client/item-resources.ts'

const { writeClipboard } = vi.hoisted(() => ({ writeClipboard: vi.fn() }))
vi.mock('@deepseek-ai/dsh-client-ui-primitives/client', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  writeClipboard,
}))

function materialize(world: FakeApplyWorld, name: string) {
  for (const entry of world.injected.filter((item) => item.name === name)) entry.register()
  return world.registered.filter((entry) => entry.name === name)
}

function faceOf<T>(
  world: FakeApplyWorld,
  name: string,
  predicate: (entry: { options: Record<string, unknown> }) => boolean = () => true,
): T {
  const entry = materialize(world, name).find((item) => predicate(item))
  if (entry === undefined) throw new Error(`No ${name} registration matched.`)
  return (entry.options.inject as () => T)()
}

const signal = new AbortController().signal

describe('client entry menu, action, and supervision wiring', () => {
  it('invokes slot factory wrappers, guides, crash intake, and journal refresh', async () => {
    const world = fakeWorld()
    await applyEntry(world)
    const remote = (world.ctx as { remote: { zotero: Record<string, unknown> } }).remote.zotero
    const report = vi.fn(async () => ({ ok: true, value: undefined }))
    remote.reportClientError = report

    const overlay = materialize(world, 'shell.overlay')
      .map((entry) => (entry.options.inject as (() => Record<string, unknown>) | undefined)?.())
      .filter((value): value is Record<string, unknown> => value !== undefined)
    expect(overlay.length).toBeGreaterThanOrEqual(2)
    for (const face of overlay) (face.dismiss as () => void)()

    const turnTail = faceOf<{ openRef: unknown; openParsed?: unknown }>(
      world,
      'conversation.chat.turnTail',
    )
    expect('openRef' in turnTail).toBe(true)
    const label = materialize(world, 'conversation.view')[0]?.options.label as () => string
    expect(label()).toBeTypeOf('string')
    const composer = faceOf<{ onOpen: () => void }>(world, 'conversation.input.left')
    composer.onOpen()
    expect(world.openTabCalls.at(-1)).toEqual({ kind: 'zotero-library' })
    const deliverables = faceOf<{
      onOpenLibrary: () => void
      reportContractMismatch: (url: string) => void
    }>(world, 'deliverables.file.actions')
    deliverables.onOpenLibrary()
    deliverables.reportContractMismatch('https://example.org/bad')
    for (const name of [
      'sidebar.right.tab.document.actions',
      'sidebar.right.tab.document.unpreviewable',
    ]) {
      const face = faceOf<{ onOpenLibrary: () => void }>(world, name)
      face.onOpenLibrary()
    }
    expect(world.openTabCalls.length).toBeGreaterThanOrEqual(4)

    const definitions = world.sidebarRightTabDefinitions as Array<{
      kind?: string
      title?: () => string
      canOpen?: (address: string) => boolean
      guide?: Array<{ title: () => string; description: () => string }>
    }>
    const library = definitions.find((definition) => definition.kind === 'zotero-library')!
    expect(library.canOpen?.('sidebar://zotero-library')).toBe(true)
    expect(library.canOpen?.('sidebar://elsewhere')).toBe(false)
    expect(library.guide?.[0]?.title()).toBeTypeOf('string')
    expect(library.guide?.[0]?.description()).toBeTypeOf('string')
    const abstract = definitions.find((definition) => definition.kind === 'zotero-meta-abstract')
    if (abstract?.title !== undefined) expect(abstract.title()).toBeTypeOf('string')

    for (const listener of world.entryErrorListeners) {
      listener('foreign', { registrant: 'other' }, new Error('ignore'), { abdicated: false })
      listener('own', { registrant: 'dsh-zotero' }, new Error('own'), { abdicated: false })
    }
    await Promise.resolve()
    expect(report).toHaveBeenCalledTimes(1)

    const config = faceOf<{
      library: { refreshJournalMetrics: () => Promise<unknown> }
    }>(world, 'plugins.bundle.config')
    remote.refreshJournalMetrics = vi.fn(async () => ({
      ok: true,
      value: { status: 'finished', results: [] },
    }))
    await config.library.refreshJournalMetrics()
    remote.refreshJournalMetrics = vi.fn(async () => ({
      ok: true,
      value: { status: 'failed', results: [] },
    }))
    await config.library.refreshJournalMetrics()
    remote.refreshJournalMetrics = vi.fn(async () => ({
      ok: false,
      error: new Error('refresh failed'),
    }))
    await expect(config.library.refreshJournalMetrics()).rejects.toThrow('refresh failed')

    const provider = world.resourceProviders.find(
      (candidate) => (candidate as { protocol?: string }).protocol === 'zotero-item',
    ) as {
      open: (address: string, options: { signal: AbortSignal }) => AsyncIterable<unknown>
    }
    const address = itemAddress('s1', 'zotero://user/0/item/ITEMKEY1')!
    const frames: unknown[] = []
    for await (const frame of provider.open(address, { signal })) {
      frames.push(frame)
      if (frames.length >= 2) break
    }
    expect(frames.length).toBeGreaterThanOrEqual(1)
  })

  it('resolves and runs every library and Zotero context-menu contribution', async () => {
    const world = fakeWorld()
    await applyEntry(world)
    const remote = (world.ctx as { remote: { zotero: Record<string, unknown> } }).remote.zotero
    const openProtocol = vi.fn(async () => ({ ok: true, value: undefined }))
    remote.openProtocol = openProtocol
    const find = (id: string) => world.contextMenuRegistrations.find((entry) => entry.id === id)!
    const menuSignal = new AbortController().signal

    const file = find('dsh-zotero.file')
    expect(file.resolve({ path: '/notes.txt', sessionId: 's1' }, menuSignal)).toEqual([])
    const fileItems = file.resolve({ path: '/refs.bib', sessionId: 's1' }, menuSignal)
    expect(fileItems).toHaveLength(1)
    fileItems[0].run()
    expect(world.openTabCalls.at(-1)).toEqual({ sessionId: 's1', kind: 'zotero-library' })

    const add = find('dsh-zotero.item.addToChat')
    expect(add.resolve({ addToChat: undefined }, menuSignal)).toEqual([])
    const addItems = add.resolve({ addToChat: () => false }, menuSignal)
    addItems[0].run()
    expect(world.notifications.at(-1)?.success).toBe(false)

    const open = find('dsh-zotero.item.open')
    expect(open.resolve({ ref: 'invalid' }, menuSignal)).toEqual([])
    const openItems = open.resolve({ ref: 'zotero://user/0/item/ITEMKEY1?server=S1' }, menuSignal)
    await openItems[0].run()
    expect(openProtocol).toHaveBeenCalledWith('zotero://select/library/items/ITEMKEY1')

    const copy = find('dsh-zotero.item.copy')
    expect(copy.resolve({ ref: 'invalid' }, menuSignal)).toEqual([])
    const copyItems = copy.resolve({ ref: 'zotero://user/0/item/ITEMKEY1?server=S1' }, menuSignal)
    writeClipboard.mockResolvedValueOnce(true).mockResolvedValueOnce(false)
    await copyItems[0].run()
    expect(world.notifications.at(-1)?.success).toBe(true)
    await copyItems[0].run()
    expect(world.notifications.at(-1)?.success).toBe(false)

    const locate = find('dsh-zotero.item.locate')
    const locateItems = locate.resolve({ ref: 'zotero://user/0/item/ITEMKEY1' }, menuSignal)
    world.status = async () => ({ ok: false, value: undefined })
    await expect(locateItems[0].run()).rejects.toThrow()
    world.status = async () => ({ ok: true, value: { connected: true } })
    await expect(locateItems[0].run()).rejects.toThrow()
    world.status = async () => ({ ok: true, value: { connected: true, serverId: 'S1' } })
    await locateItems[0].run()
    expect(world.openResourceCalls.at(-1)).toContain('zotero-library')
  })

  it('runs slot, icon, and menu disposers and tolerates a missing parse surface', async () => {
    const world = fakeWorld()
    const ctx = world.ctx as { get: (name: string) => unknown }
    const originalGet = ctx.get.bind(ctx)
    ctx.get = (name: string) => (name === 'jobs' ? undefined : originalGet(name))
    const dispose = await applyEntry(world)
    for (const entry of world.injected.filter((item) => item.name === 'contextMenu.icon')) {
      entry.register()
    }
    const manager = materialize(world, 'sidebar.right.pane.tab').filter(
      (entry) => entry.options.key !== undefined,
    )
    expect(manager.length).toBeGreaterThan(0)
    materialize(world, 'plugins.bundle.config')
    await dispose()
    expect(world.contextMenuDisposes).toBeGreaterThanOrEqual(5)
    expect(world.sidebarRightTabDisposes).toBeGreaterThan(0)
  })
})
