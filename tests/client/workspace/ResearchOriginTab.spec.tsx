// @vitest-environment jsdom
/** Sidebar research-origin review: registration, chrome and access/error states. */
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { createElement, type ComponentType } from 'react'
import { afterEach, expect, it, vi } from 'vitest'
import type {
  ZoteroResearchOriginRequest,
  ZoteroResearchOriginResult,
} from '../../../src/contract.ts'
import { mockT } from '../helpers/mock-translate.ts'
import {
  closeResearchOrigin,
  openResearchOrigin,
  registerResearchOriginTab,
} from '../../../src/client/components/workspace/ResearchOriginTab.tsx'

afterEach(cleanup)

const request: ZoteroResearchOriginRequest = {
  sessionId: 'current',
  scope: 'workspace',
  artifactId: 'question',
  revision: 'a'.repeat(64),
  kind: 'settlement',
}
const signal = new AbortController().signal

function registration() {
  const inspect = vi.fn(async (): Promise<{ ok: true; value: ZoteroResearchOriginResult }> => ({
    ok: true,
    value: { kind: 'unrecorded' },
  }))
  const createTab = vi.fn(() => vi.fn())
  const components: Record<string, ComponentType<Record<string, unknown>>> = {}
  const registerSlot = vi.fn(
    (
      options: { name: string; key?: string },
      component: ComponentType<Record<string, unknown>>,
    ) => {
      components[options.name] = component
      return vi.fn()
    },
  )
  const openWorkspace = vi.fn(() => Promise.resolve())
  const openContent = vi.fn()
  const close = vi.fn()
  const mounted = { value: 'current' }
  const openTabs: { value: Array<{ sessionId: string; kind: string; tabId: string }> } = {
    value: [],
  }
  const ctx = {
    sidebarRightTabs: { register: createTab },
    slots: {
      inject: vi.fn((_name: string, callback: () => unknown) => callback()),
      register: registerSlot,
    },
    remote: { zotero: { researchOrigin: inspect } },
    sessions: { id: 'sessions' },
    locale: { getSnapshot: () => ({ active: 'en' }) },
    uiWorkspace: { openWorkspace },
    sidebarRight: {
      mounted: { getSnapshot: () => mounted.value },
      openContent,
      openTabs: { getSnapshot: () => openTabs.value },
      close,
    },
  }
  const dispose = registerResearchOriginTab(ctx as never, mockT)
  return {
    ctx,
    dispose,
    inspect,
    createTab,
    registerSlot,
    components,
    openWorkspace,
    openContent,
    close,
    mounted,
    openTabs,
  }
}

interface RenderOptions {
  inspect?: (request: ZoteroResearchOriginRequest, signal: AbortSignal) => Promise<unknown>
  tab?: Record<string, unknown>
  sessionId?: string
  access?: (id: string, action: string) => boolean
  listed?: Record<string, unknown>
  sessions?: Record<string, unknown>
  renderSlot?: () => unknown
  props?: Record<string, unknown>
}

function renderPane(options: RenderOptions = {}) {
  const fixture = registration()
  const tab = {
    id: 'tab-1',
    sessionId: 'current',
    kind: 'zotero-research-origin',
    visible: true,
    navigation: {
      params: { request, returnId: 'trigger', originId: 'origin-session' },
      revision: 1,
    },
    actions: { close: vi.fn() },
    signal,
    ...options.tab,
  }
  const listed = options.listed ?? { 'origin-session': { id: 'origin-session' } }
  const props = {
    sessionId: options.sessionId ?? 'current',
    useTabInfo: () => ({ tab }),
    t: mockT,
    inspect: options.inspect ?? fixture.inspect,
    sessions: {
      retain: vi.fn(() => ({ ready: Promise.resolve(), release: vi.fn() })),
      subagentAddress: vi.fn(() => undefined),
      ...options.sessions,
    },
    language: () => 'en',
    useSessions: (select: (state: { byId: Record<string, unknown> }) => unknown) =>
      select({ byId: listed }),
    useSessionAccess: options.access ?? (() => true),
    SessionProvider: ({ children }: { children: unknown }) =>
      createElement('div', { 'data-session-provider': true }, children as never),
    renderSlot: options.renderSlot ?? (() => createElement('div', { 'data-slot': true })),
    renderFactorySlot: () => createElement('div', { 'data-factory': true }),
    ...options.props,
  }
  const view = render(createElement(fixture.components['sidebar.right.pane.tab']!, props))
  fixture.dispose()
  return { ...fixture, view, tab, props }
}

it('registers the tab type, tab pane, conversation slot and face', () => {
  const fixture = registration()
  expect(fixture.createTab).toHaveBeenCalledWith({
    id: 'dsh-zotero#research-origin',
    kind: 'zotero-research-origin',
    title: expect.any(Function),
  })
  const tab = (fixture.createTab.mock.calls as unknown[][])[0]?.[0] as { title: () => string }
  expect(tab.title()).toBe(mockT('researchReviewTitle'))
  const pane = fixture.registerSlot.mock.calls.find(
    ([options]) => options.name === 'sidebar.right.pane.tab',
  )!
  const options = pane[0] as unknown as {
    children: Record<string, unknown>
    inject: () => {
      inspect: (r: ZoteroResearchOriginRequest, s: AbortSignal) => unknown
      sessions: unknown
      language: () => string
    }
  }
  expect(options.children).toEqual({
    'zotero.research.origin.conversation': { kind: 'single', scope: 'session' },
  })
  const face = options.inject()
  expect(face.sessions).toBe(fixture.ctx.sessions)
  expect(face.language()).toBe('en')
  void face.inspect(request, signal)
  expect(fixture.inspect).toHaveBeenCalledWith(request, signal)
  const conversation = fixture.registerSlot.mock.calls.find(
    ([options]) => options.name === 'zotero.research.origin.conversation',
  )!
  const convOptions = conversation[0] as unknown as {
    inject: () => { onWorkspaceSelected: (id: string, adopt?: boolean) => unknown }
  }
  convOptions.inject().onWorkspaceSelected('session', true)
  expect(fixture.openWorkspace).toHaveBeenCalledWith('session', true)
  fixture.dispose()
})

it('opens and closes the review only while the requesting session is mounted', () => {
  const fixture = registration()
  openResearchOrigin(fixture.ctx as never, request, 'trigger', 'origin')
  expect(fixture.openContent).toHaveBeenCalledWith(
    'zotero-research-origin',
    { request, returnId: 'trigger', originId: 'origin' },
    { key: 'research-origin' },
  )
  fixture.mounted.value = 'other'
  openResearchOrigin(fixture.ctx as never, request, 'trigger')
  expect(fixture.openContent).toHaveBeenCalledTimes(1)
  closeResearchOrigin(fixture.ctx as never, 'current')
  expect(fixture.close).not.toHaveBeenCalled()
  fixture.mounted.value = 'current'
  closeResearchOrigin(fixture.ctx as never, 'current')
  expect(fixture.close).not.toHaveBeenCalled()
  fixture.openTabs.value = [
    { sessionId: 'current', kind: 'zotero-research-origin', tabId: 'tab-9' },
  ]
  closeResearchOrigin(fixture.ctx as never, 'current')
  expect(fixture.close).toHaveBeenCalledWith('tab-9')
})

it('renders nothing without selection params, matching session and visibility', () => {
  for (const [params, sessionId, visible] of [
    [undefined, 'current', true],
    [{ request, returnId: 'trigger' }, 'other', true],
    [{ request, returnId: 'trigger' }, 'current', false],
  ] as const) {
    const { view } = renderPane({
      sessionId,
      tab: { visible, navigation: { params, revision: 1 } },
    })
    expect(view.container.firstChild).toBeNull()
    view.unmount()
  }
})

it('renders nothing when another tab kind carries matching research-origin params', () => {
  const { view } = renderPane({ tab: { kind: 'zotero-reader' } })
  expect(view.container.firstChild).toBeNull()
})

it('closes the tab and restores focus to the recorded trigger or summary fallback', async () => {
  const frames: FrameRequestCallback[] = []
  vi.spyOn(window, 'requestAnimationFrame').mockImplementation((callback) => {
    frames.push(callback)
    return frames.length
  })
  const first = renderPane()
  const trigger = document.createElement('button')
  trigger.id = 'trigger'
  document.body.appendChild(trigger)
  const focus = vi.spyOn(trigger, 'focus').mockImplementation(() => {})
  fireEvent.click(screen.getByRole('button', { name: mockT('researchReturn') }))
  expect(first.tab.actions.close).toHaveBeenCalledOnce()
  await act(async () => frames.shift()?.(0))
  expect(focus).toHaveBeenCalledWith({ preventScroll: true })
  first.view.unmount()
  trigger.remove()
  vi.clearAllMocks()
  const second = renderPane()
  const fallback = document.createElement('div')
  fallback.dataset.zoteroResearchSummary = ''
  document.body.appendChild(fallback)
  const fallbackFocus = vi.spyOn(fallback, 'focus')
  fireEvent.click(screen.getByRole('button', { name: mockT('researchReturn') }))
  await act(async () => frames.shift()?.(0))
  expect(fallbackFocus).toHaveBeenCalledWith({ preventScroll: false })
  second.view.unmount()
  vi.restoreAllMocks()
})

it('shows loading until inspect settles, then renders a call record and focuses its heading', async () => {
  let resolve!: (value: unknown) => void
  const inspect = vi.fn(
    () =>
      new Promise((done) => {
        resolve = done
      }),
  )
  renderPane({ inspect })
  expect(screen.getByText(mockT('researchOriginLoading'))).toBeTruthy()
  await act(async () => {
    resolve({
      ok: true,
      value: {
        kind: 'call',
        sessionId: 'origin-session',
        callId: 'call-1',
        tool: 'job_output',
        seq: 4,
        time: 1_700_000_000_000,
        text: 'first page',
      },
    })
  })
  expect(screen.getByRole('heading', { name: 'job_output' })).toBeTruthy()
  expect(screen.getByText('job_output')).toBeTruthy()
  expect(screen.getByText('call-1')).toBeTruthy()
  expect(screen.getByText('first page')).toBeTruthy()
})

it('hides source content until current and target access plus session capability allow reading', () => {
  const denied = renderPane({ access: (id) => id !== 'current' })
  expect(denied.view.getByText(mockT('researchOriginDenied'))).toBeTruthy()
  expect(denied.inspect).not.toHaveBeenCalled()
  denied.view.unmount()
  const sessionDenied = renderPane({
    access: (id, action) =>
      id === 'current' && (action === 'session/list' || action === 'zotero/researchOrigin'),
  })
  expect(sessionDenied.view.getByText(mockT('researchOriginDenied'))).toBeTruthy()
  expect(sessionDenied.inspect).not.toHaveBeenCalled()
  sessionDenied.view.unmount()
  const targetDenied = renderPane({
    access: (id, action) => id === 'current' || action !== 'zotero/researchOrigin',
  })
  expect(targetDenied.view.getByText(mockT('researchOriginDenied'))).toBeTruthy()
  expect(targetDenied.inspect).not.toHaveBeenCalled()
})

it('surfaces result failures and retries on demand', async () => {
  const inspect = vi
    .fn()
    .mockResolvedValueOnce({ ok: false, error: { code: 'FAILED' } })
    .mockResolvedValueOnce({ ok: true, value: { kind: 'ambiguous' } })
  renderPane({ inspect })
  await screen.findByRole('alert')
  expect(screen.getByText(mockT('researchOriginReadFailed'))).toBeTruthy()
  fireEvent.click(screen.getByRole('button', { name: mockT('sourcePageRetry') }))
  await screen.findByText(mockT('researchOriginAmbiguous'))
  expect(inspect).toHaveBeenCalledTimes(2)
})

it('treats a rejected inspect promise as a retryable read failure', async () => {
  const inspect = vi
    .fn()
    .mockRejectedValueOnce(new Error('offline'))
    .mockResolvedValueOnce({ ok: true, value: { kind: 'budget' } })
  renderPane({ inspect })
  await screen.findByRole('alert')
  fireEvent.click(screen.getByRole('button', { name: mockT('sourcePageRetry') }))
  await screen.findByText(mockT('researchOriginBudget'))
})

it('ignores a late rejection after the tab closes', async () => {
  let reject!: (error: Error) => void
  const inspect = vi.fn(
    () =>
      new Promise((_, fail) => {
        reject = fail
      }),
  )
  const { view } = renderPane({ inspect })
  view.unmount()
  await act(async () => reject(new Error('late')))
})

it('labels every non-call status distinctly', async () => {
  for (const [kind, key] of [
    ['denied', 'researchOriginDenied'],
    ['unrecorded', 'researchOriginUnrecorded'],
    ['missing', 'researchOriginUnavailable'],
    ['budget', 'researchOriginBudget'],
  ] as const) {
    const { view } = renderPane({
      inspect: async () => ({ ok: true, value: { kind } }),
    })
    await screen.findByText(mockT(key))
    view.unmount()
  }
})
