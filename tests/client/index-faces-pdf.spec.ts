import { describe, expect, it, vi } from 'vitest'
import { SessionId } from '@deepseek-ai/dsh-session/types'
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

describe('URL PDF recovery and parsed-document faces', () => {
  it('recovers a URL PDF lease across present, failed, and raced tab states', async () => {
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
    const world = fakeWorld()
    world.sessionList.ids.push('s1')
    world.sessionList.byId.s1 = { cwd: '/work' }
    await applyEntry(world)
    const panel = faceOf<{
      trackPdf: (address: string, lease: string, ref: string) => void
      forgetPdf: (address: string) => void
    }>(world, 'sidebar.right.pane.tab', (entry) => entry.options.key === 'dsh-zotero#library')
    const menu = faceOf<{
      source: (address: string) => string | undefined
      reload: (sessionId: string, tabId: string, address: string) => Promise<void>
    }>(
      world,
      'sidebar.right.tab.menu.item',
      (entry) => entry.options.id === 'dsh-zotero.pdf.recovery',
    )
    const remote = (world.ctx as { remote: { zotero: Record<string, unknown> } }).remote.zotero
    const address = 'dsh-resource://file/session/s1/paper.pdf'
    world.openTabs.push({
      sessionId: 's1',
      tabId: 't1',
      kind: 'pdf',
      contentId: address,
    })

    await expect(menu.reload('s1', 't1', address)).rejects.toThrow()
    panel.trackPdf(address, 'lease-1', 'zotero://user/0/attachment/P1')
    expect(menu.source(address)).toBe('zotero://user/0/attachment/P1')
    await expect(menu.reload('s1', 't1', address)).rejects.toThrow()
    world.libraryScope.publish({ value: { allowUrlPdfRead: true } })

    world.openTabs.length = 0
    await expect(menu.reload('s1', 't1', address)).rejects.toThrow('errorPdfTabClosed')
    world.openTabs.push({ sessionId: 's1', tabId: 't1', kind: 'pdf', contentId: address })
    remote.readUrlPdf = async () => ({
      ok: false,
      error: new Error('read failed'),
    })
    await expect(menu.reload('s1', 't1', address)).rejects.toThrow('read failed')

    const success = (request: { ref: string }) => ({
      ok: true as const,
      value: {
        ref: request.ref,
        lease: 'lease-2',
        path: '/work/paper.pdf',
        url: 'blob:pdf',
        leaseMs: 60_000,
      },
    })
    remote.readUrlPdf = async (request: { ref: string }) => success(request)
    await menu.reload('s1', 't1', address)
    expect(world.openResourceInCalls.at(-1)).toMatchObject({
      sessionId: 's1',
      replaceTab: 't1',
    })
    const nextAddress = world.openResourceInCalls.at(-1)?.address as string
    expect(menu.source(nextAddress)).toBe('zotero://user/0/attachment/P1')
    panel.forgetPdf(nextAddress)

    remote.readUrlPdf = async (request: { ref: string }) => {
      world.openTabs.length = 0
      return success(request)
    }
    await expect(menu.reload('s1', 't1', address)).rejects.toThrow('errorPdfTabClosed')

    world.openTabs.push({ sessionId: 's1', tabId: 't1', kind: 'pdf', contentId: address })
    remote.readUrlPdf = async (request: { ref: string }) => {
      world.openTabs.length = 0
      return success(request)
    }
    ;(world as unknown as { releaseUrlPdfOutcome?: () => unknown }).releaseUrlPdfOutcome = () => ({
      ok: false,
      error: new Error('release failed'),
    })
    await expect(menu.reload('s1', 't1', address)).rejects.toThrow('release failed')
    ;(world as unknown as { releaseUrlPdfOutcome?: () => unknown }).releaseUrlPdfOutcome = undefined

    world.openTabs.push({ sessionId: 's1', tabId: 't1', kind: 'pdf', contentId: address })
    remote.readUrlPdf = (_request: { ref: string }, signal: AbortSignal) =>
      new Promise((_resolve, reject) => {
        signal.addEventListener('abort', () => reject(signal.reason))
      })
    const pending = menu.reload('s1', 't1', address)
    await Promise.resolve()
    world.openTabs.length = 0
    for (const listener of world.openTabListeners) listener()
    await expect(pending).rejects.toThrow('errorPdfTabClosed')
  })

  it('forwards parsed-document translation, PDF lookup, notices and discard retirement', async () => {
    const world = fakeWorld()
    await applyEntry(world)
    const face = faceOf<{
      translations: {
        start: (request: Record<string, unknown>) => unknown
        retire: (predicate: (job: { artifactId: string }) => boolean) => void
      }
      refresh: (address: string) => void
      translate: (request: unknown, signal: AbortSignal) => Promise<unknown>
      item: (request: unknown, signal: AbortSignal) => Promise<unknown>
      locatePdf: (
        sessionId: SessionId,
        ref: string,
        evidence: unknown,
        signal: AbortSignal,
      ) => Promise<boolean>
      notify: (text: string, tone?: 'success') => void
    }>(world, 'sidebar.right.pane.tab', (entry) => String(entry.options.key).endsWith('#parsed'))
    const remote = (world.ctx as { remote: { zotero: Record<string, unknown> } }).remote.zotero
    const signal = new AbortController().signal
    remote.readerTranslate = vi.fn(async () => ({ ok: true, value: { text: 'translated' } }))
    await expect(face.translate({}, signal)).resolves.toEqual({ text: 'translated' })
    remote.readerTranslate = vi.fn(async () => ({
      ok: false,
      error: new Error('translate failed'),
    }))
    await expect(face.translate({}, signal)).rejects.toThrow('translate failed')
    remote.item = vi.fn(async () => ({ ok: true, value: { key: 'ITEMKEY1' } }))
    await expect(face.item({}, signal)).resolves.toMatchObject({ ok: true })

    const aborted = new AbortController()
    aborted.abort()
    await expect(face.locatePdf('s1' as SessionId, 'ref', {}, aborted.signal)).rejects.toThrow()
    world.resolveAttachment = async () => ({ ok: true, value: { ref: 'other' } })
    await expect(face.locatePdf('s1' as SessionId, 'ref', {}, signal)).resolves.toBe(false)
    world.resolveAttachment = async (ref: string) => ({
      ok: true,
      value: { ref, kind: 'file', path: '/paper.pdf' },
    })
    await expect(face.locatePdf('s1' as SessionId, 'ref', {}, signal)).resolves.toBe(false)
    face.refresh('address')
    face.notify('parsed notice', 'success')
    const client = (
      world.rootProps?.useZoteroClient as () => {
        surfaceNotice: { getSnapshot: () => unknown }
      }
    )()
    expect(client.surfaceNotice.getSnapshot()).toMatchObject({ text: 'parsed notice' })

    const manager = faceOf<{
      discarded: (sessionId: string, artifactId: string) => void
      notify: (text: string, tone?: 'success') => void
      openParsed: (sessionId: string, artifactId: string, title: string) => void
    }>(world, 'sidebar.right.pane.tab', (entry) =>
      String(entry.options.key).endsWith('#parsed-manager'),
    )
    face.translations.start({
      sessionId: 's1',
      artifactId: 'a'.repeat(64),
      fingerprint: 'f'.repeat(64),
      target: 'zh-CN',
      engine: 'model',
      title: 'Paper',
      run: () => new Promise(() => {}),
    })
    manager.discarded('s1', 'a'.repeat(64))
    manager.notify('manager notice')
    manager.openParsed('s1', 'a'.repeat(64), 'Paper')
    expect(world.openResourceInCalls.at(-1)?.params).toEqual({ title: 'Paper' })
    const titleRegistration = materialize(world, 'sidebar.right.pane.tab.title').find((entry) =>
      String(entry.options.key).endsWith('#parsed'),
    )
    expect((titleRegistration?.options.inject as () => unknown)()).toHaveProperty('documents')
  })
})
