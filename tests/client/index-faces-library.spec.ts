import { describe, expect, it, vi } from 'vitest'
import { LIBRARY_TAB_KIND } from '../../src/client/library-tab.ts'
import { applyEntry, fakeWorld, type FakeApplyWorld } from './helpers/apply-world.ts'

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

describe('session, sources, and library panel faces', () => {
  it('drives the session panel section and conversation sources face callbacks', async () => {
    const world = fakeWorld()
    await applyEntry(world)
    const section = faceOf<{
      probe: () => Promise<unknown>
      libraryEnabled: () => boolean
      subscribeLibrary: (listener: () => void) => () => void
      openLibrary: () => void
    }>(world, 'conversation.session.panel.section')
    expect(section.libraryEnabled()).toBeTypeOf('boolean')
    const listener = vi.fn()
    const unsubscribe = section.subscribeLibrary(listener)
    world.libraryScope.publish({ value: { rightSidebarEnabled: true } })
    expect(listener).toHaveBeenCalled()
    unsubscribe()
    section.openLibrary()
    expect(world.openTabCalls).toContainEqual({ kind: LIBRARY_TAB_KIND })
    const registration = materialize(world, 'conversation.session.panel.section')[0]!
    expect((registration.options.label as () => string)()).toBeTypeOf('string')

    const sources = faceOf<{
      exportCitation: (request: unknown) => Promise<unknown>
      sourcePage: (request: unknown, signal: AbortSignal) => Promise<unknown>
      researchLanguage: () => string
      openResearchOrigin: (request: unknown, returnId: string, originId?: string) => void
      closeResearchOrigin: (sessionId: string) => void
      readUrlPdf: (request: unknown, signal: AbortSignal) => Promise<unknown>
      releaseUrlPdf: (lease: string) => Promise<void>
    }>(world, 'conversation.view')
    await expect(sources.exportCitation({ refs: [], format: 'citation' })).resolves.toMatchObject({
      ok: true,
    })
    await expect(sources.sourcePage({}, signal)).resolves.toMatchObject({ ok: true })
    expect(sources.researchLanguage()).toBe('en')
    world.mountedSessionId = 's1'
    sources.openResearchOrigin({ sessionId: 's1', artifactId: 'a', revision: 'b' }, 'return')
    expect(world.openContentCalls).toHaveLength(1)
    world.openTabs.push({
      sessionId: 's1',
      tabId: 'tab-origin',
      kind: 'zotero-research-origin',
      contentId: 'origin',
    })
    sources.closeResearchOrigin('s1')
    expect(world.closeCalls).toEqual(['tab-origin'])
    await expect(
      sources.readUrlPdf({ ref: 'zotero://user/0/attachment/P1' }, signal),
    ).resolves.toMatchObject({
      ok: true,
    })
    await expect(sources.releaseUrlPdf('lease-1')).resolves.toBeUndefined()
    ;(world as unknown as { releaseUrlPdfOutcome?: () => unknown }).releaseUrlPdfOutcome = () => ({
      ok: false,
      error: new Error('lease gone'),
    })
    await expect(sources.releaseUrlPdf('lease-2')).rejects.toThrow('lease gone')
  })

  it('forwards library panel item resources, mutations, and library change invalidation', async () => {
    const world = fakeWorld()
    await applyEntry(world)
    const panel = faceOf<{
      changes: (listener: (frame: unknown) => void) => () => void
      openParsedManager: () => void
      journalMetrics: (request: unknown, signal: AbortSignal) => Promise<unknown>
      restoreItem: (request: unknown, signal: AbortSignal) => Promise<unknown>
      writeItemTags: (request: unknown, signal: AbortSignal) => Promise<unknown>
      writeItemCollections: (request: unknown, signal: AbortSignal) => Promise<unknown>
      readItem: (ref: string, signal: AbortSignal) => Promise<unknown>
      holdItem: (ref: string, signal: AbortSignal) => void
      invalidate: () => void
      invalidateLibrary: (library: unknown, refs?: readonly string[]) => void
    }>(world, 'sidebar.right.pane.tab', (entry) => entry.options.key === 'dsh-zotero#library')
    const frames: unknown[] = []
    const errorLog = vi.spyOn(console, 'error').mockImplementation(() => {})
    let unsubscribe = () => {}
    try {
      const unsubscribeThrowing = panel.changes(() => {
        throw new Error('listener boom')
      })
      unsubscribe = panel.changes((frame) => frames.push(frame))
      panel.invalidateLibrary({ type: 'user', id: 0 }, ['zotero://user/0/item/ITEMKEY1'])
      panel.invalidate()
      expect(frames).toHaveLength(2)
      expect(errorLog).toHaveBeenCalled()
      unsubscribeThrowing()
    } finally {
      errorLog.mockRestore()
    }
    unsubscribe()
    panel.invalidateLibrary({ type: 'user', id: 0 })
    expect(frames).toHaveLength(2)

    panel.openParsedManager()
    expect(world.openResourceInCalls.at(-1)?.address).toContain('zotero-parsed-manager')
    await expect(panel.journalMetrics({}, signal)).resolves.toMatchObject({ ok: true })
    await expect(panel.restoreItem({}, signal)).resolves.toMatchObject({ ok: true })
    await expect(panel.writeItemTags({}, signal)).resolves.toMatchObject({ ok: true })
    await expect(panel.writeItemCollections({}, signal)).resolves.toMatchObject({ ok: true })
    await expect(panel.readItem('zotero://user/0/item/ITEMKEY1', signal)).resolves.toMatchObject({
      ok: true,
    })
    panel.holdItem('zotero://user/0/item/ITEMKEY1', signal)
    expect(world.pinnedResources).toHaveLength(1)
  })

  it('clears and refreshes through the library tab menu with bound or probe-backed actions', async () => {
    const world = fakeWorld()
    await applyEntry(world)
    const panel = faceOf<{
      bindRefresh: (
        sessionId: string,
        tabId: string,
        refresh: () => void,
        clear: () => void,
      ) => () => void
    }>(world, 'sidebar.right.pane.tab', (entry) => entry.options.key === 'dsh-zotero#library')
    const menu = faceOf<{
      onClear: (sessionId: string, tabId: string) => Promise<void>
      onRefresh: (sessionId: string, tabId: string) => void
    }>(
      world,
      'sidebar.right.tab.menu.item',
      (entry) => entry.options.id === 'dsh-zotero.library.menu',
    )

    await expect(menu.onClear('s1', 't1')).rejects.toThrow()
    world.status = async () => ({ ok: false, value: undefined })
    await expect(menu.onClear('s1', 't1')).rejects.toThrow()
    world.status = async () => ({ ok: true, value: { connected: true, serverId: 'S1' } })
    const storage = new Map<string, string>()
    vi.stubGlobal('localStorage', {
      get length() {
        return storage.size
      },
      key: (index: number) => [...storage.keys()][index] ?? null,
      getItem: (key: string) => storage.get(key) ?? null,
      setItem: (key: string, value: string) => void storage.set(key, value),
      removeItem: (key: string) => void storage.delete(key),
    })
    await expect(menu.onClear('s1', 't1')).resolves.toBeUndefined()
    menu.onRefresh('s1', 't1')

    const refresh = vi.fn()
    const clear = vi.fn()
    panel.bindRefresh('s1', 't1', refresh, clear)
    await menu.onClear('s1', 't1')
    expect(clear).toHaveBeenCalled()
    menu.onRefresh('s1', 't1')
    expect(refresh).toHaveBeenCalled()
  })

  it('reports a missing connection generation and follows a generation change stream', async () => {
    const missing = fakeWorld()
    missing.grantedActions.add('zotero/libraryChanges')
    const missingWarn = vi.spyOn(
      (missing.ctx as { logger: { warn: (...args: unknown[]) => void } }).logger,
      'warn',
    )
    await applyEntry(missing)
    expect(missingWarn).toHaveBeenCalledWith(
      'Zotero library changes need the client connection generation service.',
    )

    const world = fakeWorld()
    world.grantedActions.add('zotero/libraryChanges')
    const connection = (world.ctx as { connection: Record<string, unknown> }).connection
    connection.generation = {
      getSnapshot: () => ({ id: 1 }),
      subscribe: () => () => {},
    }
    const remote = (world.ctx as { remote: { zotero: Record<string, unknown> } }).remote
    const dispose = vi.fn(async () => {})
    remote.zotero.libraryChanges = () => ({
      async *[Symbol.asyncIterator]() {
        yield { kind: 'baseline', sequence: 0 }
        yield {
          kind: 'committed',
          source: 'owner',
          sequence: 1,
          library: { type: 'user', id: 0 },
          refs: [],
        }
      },
      dispose,
    })
    const warn = vi.spyOn(
      (world.ctx as { logger: { warn: (...args: unknown[]) => void } }).logger,
      'warn',
    )
    await applyEntry(world)
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(dispose).toHaveBeenCalled()
    expect(warn).not.toHaveBeenCalledWith('Zotero library change stream ended', expect.anything())

    const failing = fakeWorld()
    failing.grantedActions.add('zotero/libraryChanges')
    const failingConnection = (failing.ctx as { connection: Record<string, unknown> }).connection
    failingConnection.generation = {
      getSnapshot: () => ({ id: 1 }),
      subscribe: () => () => {},
    }
    const failure = new Error('stream broke')
    const failingRemote = (failing.ctx as { remote: { zotero: Record<string, unknown> } }).remote
    failingRemote.zotero.libraryChanges = () => ({
      async *[Symbol.asyncIterator]() {
        yield { kind: 'baseline', sequence: 0 }
        throw failure
      },
      dispose: vi.fn(async () => {}),
    })
    const failingWarn = vi.spyOn(
      (failing.ctx as { logger: { warn: (...args: unknown[]) => void } }).logger,
      'warn',
    )
    await applyEntry(failing)
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(failingWarn).toHaveBeenCalledWith('Zotero library change stream ended', failure)
  })
})
