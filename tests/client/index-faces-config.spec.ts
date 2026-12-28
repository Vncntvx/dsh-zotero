import { describe, expect, it, vi } from 'vitest'
import { SessionId } from '@deepseek-ai/dsh-session/types'
import { READER_SETTINGS_NAMESPACE } from '../../src/settings-namespace.ts'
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
  const entries = materialize(world, name)
  const entry = entries.find((item) => predicate(item))
  if (entry === undefined) throw new Error(`No ${name} registration matched.`)
  return (entry.options.inject as () => T)()
}

describe('client entry component wrappers and configuration faces', () => {
  it('renders every context-menu icon wrapper and tab-title fallback', async () => {
    const world = fakeWorld()
    await applyEntry(world)
    const icons = materialize(world, 'contextMenu.icon')
    expect(icons).toHaveLength(10)
    for (const entry of icons) {
      const component = entry.component as () => unknown
      expect(component()).toBeTruthy()
    }
    const library = world.sidebarRightTabDefinitions.find(
      (definition) => (definition as { kind?: string }).kind === 'zotero-library',
    ) as { title: () => string }
    expect(typeof library.title()).toBe('string')
    const parsedManager = world.sidebarRightTabDefinitions.find(
      (definition) => (definition as { kind?: string }).kind === 'zotero-parsed-manager',
    ) as { title: () => string }
    expect(typeof parsedManager.title()).toBe('string')
  })

  it('forwards configuration actions, credential invalidations, and model operations', async () => {
    const world = fakeWorld()
    world.grantedActions.add('models/catalog')
    world.servedNamespaces = new Set([
      'zotero',
      'zotero-library',
      'scholarly',
      'enrichment',
      READER_SETTINGS_NAMESPACE,
    ])
    const remote = (
      world.ctx as {
        remote: { zotero: Record<string, unknown>; models: { catalog: () => Promise<unknown> } }
      }
    ).remote
    const catalog = vi.spyOn(remote.models, 'catalog')
    const methods = [
      'semanticModelStatus',
      'downloadSemanticModel',
      'verifySemanticModel',
      'cancelSemanticModelDownload',
      'deleteSemanticModel',
    ]
    const spies = Object.fromEntries(
      methods.map((method) => [method, vi.spyOn(remote.zotero, method as never)]),
    ) as Record<string, ReturnType<typeof vi.spyOn>>
    const revoke = vi.spyOn(remote.zotero, 'revokeWriteGrant' as never)
    const dispose = await applyEntry(world)
    const face = faceOf<{
      revokeWriteGrant: () => Promise<unknown>
      enrichment: {
        checkModelStatus: () => Promise<void>
        downloadModel: () => Promise<void>
        verifyModel: () => Promise<void>
        cancelModelDownload: () => Promise<void>
        deleteModel: () => Promise<void>
      }
      reader: { refreshTranslationModels: () => void }
    }>(world, 'plugins.bundle.config')

    await face.revokeWriteGrant()
    expect(revoke).toHaveBeenCalled()
    for (const listener of world.remoteListeners.get('credentials/reference-updated') ?? []) {
      listener('secret-ref')
    }
    await Promise.resolve()

    await face.enrichment.checkModelStatus()
    await face.enrichment.downloadModel()
    await face.enrichment.verifyModel()
    await face.enrichment.cancelModelDownload()
    await face.enrichment.deleteModel()
    for (const method of methods) expect(spies[method], method).toHaveBeenCalled()
    expect(catalog).toHaveBeenCalled()
    remote.models.catalog = async () => ({ ok: false, error: new Error('catalog failed') })
    face.reader.refreshTranslationModels()
    await Promise.resolve()
    await dispose()
  })

  it('drives the chat-evidence interaction and opens each evidence source kind', async () => {
    const world = fakeWorld(undefined, undefined, { conversation: true })
    ;(world.ctx as { remote: Record<string, unknown> }).remote.workspaceFiles = {}
    await applyEntry(world)
    const interaction = world.interactionDefinitions.find(
      (definition) => definition.id === 'zotero-evidence',
    ) as {
      onInteraction: (request: Record<string, unknown>) => void
    }
    const preventDefault = vi.fn()
    const open = vi.fn()
    interaction.onInteraction({ trigger: 'other', readText: () => 'quote' })
    interaction.onInteraction({ trigger: 'contextmenu', readText: () => '   ' })
    interaction.onInteraction({
      trigger: 'contextmenu',
      readText: () => 'quote',
      sessionId: 's1',
      preventDefault,
      open,
    })
    expect(preventDefault).toHaveBeenCalled()
    expect(open).toHaveBeenCalled()

    const chat = faceOf<{
      locatePassage: (request: unknown, signal: AbortSignal) => Promise<unknown>
      notify: (text: string) => void
      openEvidence: (
        sessionId: SessionId,
        cwd: string | undefined,
        candidate: Record<string, unknown>,
        signal: AbortSignal,
        canReadUrlPdf: boolean,
      ) => Promise<void>
    }>(world, 'conversation.chat.text-interaction')
    await chat.locatePassage(
      { sessionId: 's1', scope: 'library', text: 'quote' },
      new AbortController().signal,
    )
    chat.notify('hello')
    const client = (
      world.rootProps?.useZoteroClient as () => {
        surfaceNotice: { getSnapshot: () => unknown }
      }
    )()
    expect(client.surfaceNotice.getSnapshot()).toMatchObject({ text: 'hello' })

    const signal = new AbortController().signal
    const parsed = {
      source: 'parsed',
      artifactId: 'a'.repeat(64),
      attachmentRef: 'zotero://user/0/attachment/P1',
      fingerprint: 'f'.repeat(64),
      text: 'quote',
      start: 0,
      end: 5,
      title: 'Paper',
    }
    const aborted = new AbortController()
    aborted.abort()
    await expect(
      chat.openEvidence('s1' as SessionId, undefined, parsed, aborted.signal, false),
    ).rejects.toThrow()
    await chat.openEvidence('s1' as SessionId, undefined, parsed, signal, false)
    expect(world.openResourceInCalls.at(-1)).toMatchObject({
      sessionId: 's1',
      params: expect.objectContaining({
        parsedPassage: expect.objectContaining({ quote: 'quote' }),
      }),
    })
    await expect(
      chat.openEvidence(
        's1' as SessionId,
        undefined,
        {
          source: 'note',
          sourceRef: 'zotero://user/0/note/N1',
          text: 'quote',
          start: 0,
          end: 5,
        },
        signal,
        false,
      ),
    ).rejects.toThrow()
    const abstract = {
      source: 'abstract',
      sourceRef: 'zotero://user/0/item/I1',
      text: 'quote',
      title: 'Paper',
    }
    world.libraryScope.publish({ value: { rightSidebarEnabled: false } })
    await expect(
      chat.openEvidence('s1' as SessionId, undefined, abstract, signal, false),
    ).rejects.toThrow()
    world.libraryScope.publish({ value: { rightSidebarEnabled: true } })
    await chat.openEvidence('s1' as SessionId, undefined, abstract, signal, false)
    expect(world.openResourceInCalls.at(-1)).toMatchObject({ sessionId: 's1' })

    const item = {
      source: 'journal',
      ref: 'zotero://user/0/item/I1',
      text: 'quote',
      title: 'Paper',
    }
    world.resolveAttachment = async (ref: string) => ({
      ok: true,
      value: { ref, kind: 'file', path: '/paper.pdf', title: 'Paper' },
    })
    await expect(
      chat.openEvidence('s1' as SessionId, '/work', item, signal, false),
    ).rejects.toThrow()
    world.resolveAttachment = async (ref: string) => ({
      ok: true,
      value: { ref, kind: 'web', url: 'https://example.org/paper.pdf', title: 'Paper' },
    })
    world.libraryScope.publish({ value: { rightSidebarEnabled: true, allowUrlPdfRead: true } })
    await expect(
      chat.openEvidence('s1' as SessionId, '/work', item, signal, true),
    ).rejects.toThrow()
    ;(world as unknown as { releaseUrlPdfOutcome?: () => unknown }).releaseUrlPdfOutcome = () => ({
      ok: false,
      error: new Error('lease gone'),
    })
    await expect(
      chat.openEvidence('s1' as SessionId, '/work', item, signal, true),
    ).rejects.toThrow()
  })
})
