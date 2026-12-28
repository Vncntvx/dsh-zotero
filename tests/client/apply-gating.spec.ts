/**
 * The browser-half entry's `webEnabled` gating: which surfaces the flag hides
 * or restores live, the registration shape it controls, and the library
 * surface's withdrawal shape. The wiring seams these tests share live in
 * `helpers/apply-world.ts`.
 */

import { describe, expect, it, vi } from 'vitest'
import type { SourcesTabFace } from '../../src/client/components/SourcesTab.tsx'
import { applyEntry, fakeWorld } from './helpers/apply-world.ts'
import { fakeScope } from './helpers/fake-scope.ts'

function libraryPaneEntry(world: ReturnType<typeof fakeWorld>, name = 'sidebar.right.pane.tab') {
  const entry = world.injected.find(
    (item) => item.name === name && item.register()?.options.key === 'dsh-zotero#library',
  )
  expect(entry, name).toBeDefined()
  return entry!
}

describe('the browser-half entry behind the webEnabled gate', () => {
  it('passes the trail pager cancellation signal to the Remote endpoint', async () => {
    const world = fakeWorld()
    const sourcePage = vi.fn()
    const { remote } = world.ctx as { remote: { zotero: Partial<SourcesTabFace> } }
    remote.zotero.sourcePage = sourcePage
    await applyEntry(world)
    world.injected.find((entry) => entry.name === 'conversation.view')?.register()
    const tab = world.registered.find((entry) => entry.name === 'conversation.view')
    const inject = tab?.options.inject as () => SourcesTabFace
    const request = { sessionId: 's', target: { kind: 'research-list' } } as const
    const { signal } = new AbortController()
    await inject().sourcePage!(request, signal)
    expect(sourcePage.mock.calls[0]?.[1]).toBe(signal)
  })

  it('keeps optional models and jobs out of the core UI fiber dependencies', async () => {
    const world = fakeWorld()
    await applyEntry(world)
    expect(world.injectDeps.flat()).not.toContain('remote:models')
    expect(world.injectDeps.flat()).not.toContain('jobs')
  })

  it('mounts the core UI when the optional model and job services are absent', async () => {
    const world = fakeWorld()
    const ctx = world.ctx as { remote: { models?: unknown }; get: (name: string) => unknown }
    ctx.remote.models = undefined
    const originalGet = ctx.get
    ctx.get = (name) => (name === 'connection' ? originalGet(name) : undefined)
    await applyEntry(world)
    expect(world.injected.some((entry) => entry.name === 'conversation.view')).toBe(true)
  })

  it('registers the Zotero conversation tab while webEnabled is not off', async () => {
    const world = fakeWorld()
    const statusSpy = vi.fn(async () => ({ ok: true, value: {} }))
    world.status = statusSpy
    await applyEntry(world)
    const tab = world.injected.find((entry) => entry.name === 'conversation.view')
    expect(tab).toBeDefined()
    tab?.register()
    const registration = world.registered.find((entry) => entry.name === 'conversation.view')
    expect(registration?.options.id).toBe('zotero')
    expect(registration?.options.order).toBe(30)
    expect(registration?.options.locale).toBe('zotero')
    expect((registration?.options.label as () => string)()).toBe('nav')
    // The ownership stamp the crash intake filters on: declared explicitly
    // rather than inherited from the fiber name, so a harness-side rename
    // cannot silently move which crashes the intake claims.
    expect(registration?.options.registrant).toBe('dsh-zotero')
    const face = registration?.options.inject as () => {
      status: () => Promise<unknown>
    }
    const faceObj = face()
    expect(faceObj.status).toBeTypeOf('function')
    await faceObj.status()
    expect(statusSpy).toHaveBeenCalled()
  })

  it('registers the tab while the namespace is loading or unavailable', async () => {
    for (const status of ['loading', 'unavailable'] as const) {
      const world = fakeWorld()
      world.scope = fakeScope({ status })
      await applyEntry(world)
      expect(
        world.injected.some((entry) => entry.name === 'conversation.view'),
        `tab on ${status}`,
      ).toBe(true)
    }
  })

  it('skips the gated surfaces when the namespace disables webEnabled', async () => {
    const world = fakeWorld()
    world.scope = fakeScope({
      value: { webEnabled: false },
      user: { webEnabled: false },
    })
    await applyEntry(world)
    expect(
      world.injected
        .filter(
          (entry) =>
            ![
              'sidebar.right.pane.tab',
              'sidebar.right.pane.tab.title',
              'sidebar.right.tab.menu.item',
              'conversation.input.left',
              'deliverables.file.actions',
              'sidebar.right.tab.document.actions',
              'sidebar.right.tab.document.unpreviewable',
              'contextMenu.icon',
            ].includes(entry.name),
        )
        .map((entry) => entry.name),
    ).toEqual([
      'shell.overlay',
      'shell.overlay',
      'tool.call.toolview',
      'shell.overlay',
      'shell.overlay',
      'plugins.bundle.activation',
      'plugins.bundle.config',
      'plugins.row.config',
      'plugins.row.config',
      'plugins.row.config',
      'plugins.detail.section',
      'zotero.research.origin.conversation',
      'conversation.user.text.node',
      'conversation.input.reference.icon',
      'conversation.session.panel.section',
      'conversation.session.panel.activity.icon',
      'conversation.session.panel.activity.icon',
    ])
  })

  it('withdraws the tab live when webEnabled turns off and restores it on', async () => {
    const world = fakeWorld()
    await applyEntry(world)
    expect(world.injected.some((entry) => entry.name === 'conversation.view')).toBe(true)

    // Toggle the flag: the gate subscription withdraws the tab. The fake scope
    // publishes its listeners synchronously inside the write, so the awaited
    // write is the whole wait: the tab is withdrawn by the time it resolves.
    await world.scope.set('webEnabled', false)
    expect(world.injected.find((entry) => entry.name === 'conversation.view')?.active).toBe(false)
    expect(world.injected.find((entry) => entry.name === 'sidebar.right.pane.tab')?.active).toBe(
      true,
    )
    expect(
      world.injected.find((entry) => entry.name === 'sidebar.right.pane.tab.title')?.active,
    ).toBe(true)
    expect(
      world.injected.find((entry) => entry.name === 'conversation.chat.turnTail')?.active,
    ).toBe(false)
    expect(world.injectDisposes).toBe(2)

    // Toggle back on: the tab returns (a fresh live registration).
    await world.scope.set('webEnabled', true)
    expect(world.injected.filter((e) => e.name === 'conversation.view').some((e) => e.active)).toBe(
      true,
    )
    expect(world.injected.some((e) => e.name === 'conversation.chat.turnTail' && e.active)).toBe(
      true,
    )
  })

  it('toggles the library surface through library config', async () => {
    const world = fakeWorld()
    await applyEntry(world)
    const libraryPane = libraryPaneEntry(world)
    const libraryTitle = libraryPaneEntry(world, 'sidebar.right.pane.tab.title')
    const researchOrigin = world.injected.find(
      (e) =>
        e.name === 'sidebar.right.pane.tab' &&
        e.register()?.options.key === 'dsh-zotero#research-origin',
    )

    expect(libraryPane.active).toBe(true)
    expect(researchOrigin?.active).toBe(true)

    // Disable right sidebar
    await world.libraryScope.set('rightSidebarEnabled', false)
    expect(libraryPane.active).toBe(false)
    expect(libraryTitle.active).toBe(false)
    expect(researchOrigin?.active).toBe(true)
    // Every tab type in the group goes with the switch.
    expect(world.sidebarRightTabDisposes).toBe(4)

    // Re-enable right sidebar
    await world.libraryScope.set('rightSidebarEnabled', true)
    expect(
      world.injected.filter((e) => e.name === 'sidebar.right.pane.tab').some((e) => e.active),
    ).toBe(true)
  })

  it('ignores the sidebar toggle when it rides the zotero namespace', async () => {
    // Namespace regression fence: the toggle lives in the `library` section,
    // so writing it through the `zotero` form must move nothing. The first
    // broken wiring read both forms from one scope and passed every toggle
    // test while the real client listened to a namespace no host serves.
    const world = fakeWorld()
    await applyEntry(world)
    const libraryPane = libraryPaneEntry(world)
    await world.scope.set('rightSidebarEnabled', false)
    expect(libraryPane.active).toBe(true)
  })

  it('registers no library surface while the library namespace is not served', async () => {
    const world = fakeWorld()
    world.servedNamespaces = new Set(['zotero', 'scholarly'])
    await applyEntry(world)
    const librarySurfaces = [
      'sidebar.right.pane.tab',
      'sidebar.right.pane.tab.title',
      'sidebar.right.tab.menu.item',
      'conversation.input.left',
      'deliverables.file.actions',
      'sidebar.right.tab.document.actions',
      'sidebar.right.tab.document.unpreviewable',
      'contextMenu.icon',
    ]
    for (const name of librarySurfaces) {
      if (name === 'sidebar.right.pane.tab' || name === 'sidebar.right.pane.tab.title') {
        expect(
          world.injected.find(
            (e) => e.name === name && e.register()?.options.key === 'dsh-zotero#library',
          ),
          name,
        ).toBeUndefined()
      } else {
        expect(
          world.injected.find((e) => e.name === name),
          name,
        ).toBeUndefined()
      }
    }
    expect(
      (world.sidebarRightTabDefinitions as { id: string }[]).filter(
        (definition) => definition.id !== 'dsh-zotero#research-origin',
      ),
    ).toEqual([])

    // The row coming back restores every surface in one group.
    world.servedNamespaces?.add('library')
    // Re-apply: the whileServed watch is re-armed by a fresh apply, the same
    // way a reload re-runs it after the row is enabled.
    await applyEntry(world)
    expect(libraryPaneEntry(world).active).toBe(true)
  })
})
