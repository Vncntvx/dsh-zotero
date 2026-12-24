// @vitest-environment jsdom
/** Research-origin paging, producer handoff, session retention and conversation slot arms. */
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { createElement, type ComponentType } from 'react'
import { afterEach, expect, it, vi } from 'vitest'
import type { ZoteroResearchOriginRequest } from '../../../src/contract.ts'
import { mockT } from '../helpers/mock-translate.ts'
import { registerResearchOriginTab } from '../../../src/client/components/workspace/ResearchOriginTab.tsx'

afterEach(cleanup)

const request: ZoteroResearchOriginRequest = {
  sessionId: 'current',
  scope: 'workspace',
  artifactId: 'question',
  revision: 'a'.repeat(64),
  kind: 'settlement',
}
const signal = new AbortController().signal

interface Overrides {
  request?: ZoteroResearchOriginRequest
  inspect?: (request: ZoteroResearchOriginRequest, signal: AbortSignal) => Promise<unknown>
  access?: (id: string, action: string) => boolean
  listed?: Record<string, unknown>
  sessions?: Record<string, unknown>
}

function pane(options: Overrides = {}) {
  const inspect =
    options.inspect ??
    vi.fn(async () => ({ ok: true as const, value: { kind: 'unrecorded' as const } }))
  const components: Record<string, ComponentType<Record<string, unknown>>> = {}
  const ctx = {
    sidebarRightTabs: { register: vi.fn(() => vi.fn()) },
    slots: {
      inject: (_name: string, callback: () => unknown) => callback(),
      register: (slot: { name: string }, component: ComponentType<Record<string, unknown>>) => {
        components[slot.name] = component
        return vi.fn()
      },
    },
    remote: { zotero: { researchOrigin: vi.fn() } },
    sessions: {},
    locale: { getSnapshot: () => ({ active: 'en' }) },
    uiWorkspace: { openWorkspace: vi.fn() },
    sidebarRight: {
      mounted: { getSnapshot: () => 'current' },
      openContent: vi.fn(),
      openTabs: { getSnapshot: () => [] },
      close: vi.fn(),
    },
  }
  registerResearchOriginTab(ctx as never, mockT)
  const requestValue = options.request ?? request
  const tab = {
    id: 'tab-1',
    sessionId: 'current',
    kind: 'zotero-research-origin',
    visible: true,
    navigation: {
      params: { request: requestValue, returnId: 'trigger', originId: 'origin-session' },
      revision: 1,
    },
    actions: { close: vi.fn() },
    signal,
  }
  const listed = options.listed ?? { 'origin-session': { id: 'origin-session' } }
  const sessions = {
    retain: vi.fn(() => ({ ready: Promise.resolve(), release: vi.fn() })),
    subagentAddress: vi.fn(() => undefined),
    ...options.sessions,
  }
  const provider = vi.fn(({ children }: { children: unknown }) =>
    createElement('div', { 'data-session-provider': true }, children as never),
  )
  const view = render(
    createElement(components['sidebar.right.pane.tab']!, {
      sessionId: 'current',
      useTabInfo: () => ({ tab }),
      t: mockT,
      inspect,
      sessions,
      language: () => 'en',
      useSessions: (select: (state: { byId: Record<string, unknown> }) => unknown) =>
        select({ byId: listed }),
      useSessionAccess: options.access ?? (() => true),
      SessionProvider: provider,
      renderSlot: () => createElement('div', { 'data-slot': true }),
      renderFactorySlot: () => createElement('div', { 'data-factory': true }),
    }),
  )
  return { view, inspect, sessions, provider, components, request: requestValue }
}

const call = (overrides: Record<string, unknown> = {}) => ({
  kind: 'call' as const,
  sessionId: 'origin-session',
  callId: 'call-1',
  tool: 'search',
  seq: 4,
  time: 1_700_000_000_000,
  text: 'page one',
  ...overrides,
})

it('pages call text, appends matching continuation and hides the control at the same offset', async () => {
  const inspect = vi
    .fn()
    .mockResolvedValueOnce({ ok: true, value: call({ nextOffset: 8000 }) })
    .mockResolvedValueOnce({ ok: true, value: call({ text: 'page two', nextOffset: 8000 }) })
  const { view } = pane({ inspect })
  const more = await screen.findByRole('button', { name: mockT('sourcePageMore') })
  fireEvent.click(more)
  await waitFor(() => expect(inspect).toHaveBeenCalledTimes(2))
  expect(inspect.mock.calls[1]?.[0]).toMatchObject({ kind: 'settlement', offset: 8000 })
  expect(await screen.findByText('page onepage two')).toBeTruthy()
  expect(screen.queryByRole('button', { name: mockT('sourcePageMore') })).toBeNull()
  view.unmount()
})

it('replaces accumulated text when the paged call identity changes', async () => {
  const inspect = vi
    .fn()
    .mockResolvedValueOnce({ ok: true, value: call({ nextOffset: 8000 }) })
    .mockResolvedValueOnce({
      ok: true,
      value: call({ callId: 'call-2', seq: 5, text: 'fresh', nextOffset: 16000 }),
    })
  const { view } = pane({ inspect })
  fireEvent.click(await screen.findByRole('button', { name: mockT('sourcePageMore') }))
  expect(await screen.findByText('fresh')).toBeTruthy()
  expect(screen.queryByText('page one')).toBeNull()
  view.unmount()
})

it('switches a settlement produced by job_output to its producer call and clears page state', async () => {
  const inspect = vi
    .fn()
    .mockResolvedValueOnce({
      ok: true,
      value: call({ callId: 'job-1', tool: 'job_output', text: 'output', nextOffset: 8000 }),
    })
    .mockResolvedValueOnce({ ok: true, value: { kind: 'missing' } })
  const { view } = pane({
    request: { ...request, sourceId: 'source-1', rowId: 'row-1' },
    inspect,
  })
  fireEvent.click(await screen.findByRole('button', { name: mockT('researchOpenProducer') }))
  await screen.findByText(mockT('researchOriginUnavailable'))
  expect(inspect.mock.calls[1]?.[0]).toMatchObject({ kind: 'producer', offset: undefined })
  view.unmount()
})

it('keeps producer navigation off non-job_output calls and non-settlement requests', async () => {
  const plain = pane({
    request: { ...request, sourceId: 'source-1', rowId: 'row-1' },
    inspect: async () => ({ ok: true, value: call() }),
  })
  await screen.findByText('page one')
  expect(screen.queryByRole('button', { name: mockT('researchOpenProducer') })).toBeNull()
  plain.view.unmount()
  const producer = pane({
    request: { ...request, sourceId: 'source-1', rowId: 'row-1', kind: 'producer' },
    inspect: async () => ({ ok: true, value: call({ tool: 'job_output' }) }),
  })
  await screen.findByText('page one')
  expect(screen.queryByRole('button', { name: mockT('researchOpenProducer') })).toBeNull()
  producer.view.unmount()
})

it('reports a session result as unavailable until the target session is listed', async () => {
  const { view } = pane({
    request: { ...request, kind: 'session' },
    inspect: async () => ({ ok: true, value: { kind: 'session', sessionId: 'origin-session' } }),
    listed: {},
  })
  await screen.findByText(mockT('researchOriginUnavailable'))
  view.unmount()
})

it('retains a listed session through the provider and releases it on unmount', async () => {
  const owned = { ready: Promise.resolve(), release: vi.fn() }
  const retain = vi.fn(() => owned)
  const subagentAddress = vi.fn(() => 'subagent-address')
  const { view, provider } = pane({
    request: { ...request, kind: 'session' },
    inspect: async () => ({ ok: true, value: { kind: 'session', sessionId: 'origin-session' } }),
    sessions: { retain, subagentAddress },
  })
  await waitFor(() => expect(provider).toHaveBeenCalled())
  expect(retain).toHaveBeenCalledWith(
    'subagent-address',
    expect.objectContaining({ source: 'zoteroResearchOrigin', facets: { conversation: true } }),
  )
  expect(document.querySelector('[data-slot]')).toBeTruthy()
  view.unmount()
  expect(owned.release).toHaveBeenCalled()
})

it('falls back to the resolved session id when no subagent address exists', async () => {
  const retain = vi.fn(() => ({ ready: Promise.resolve(), release: vi.fn() }))
  const { view } = pane({
    request: { ...request, kind: 'session' },
    inspect: async () => ({ ok: true, value: { kind: 'session', sessionId: 'origin-session' } }),
    sessions: { retain, subagentAddress: vi.fn(() => undefined) },
  })
  await waitFor(() => expect(retain).toHaveBeenCalledWith('origin-session', expect.anything()))
  view.unmount()
})

it('reports retention failures from both synchronous throws and ready rejection', async () => {
  const throwing = pane({
    request: { ...request, kind: 'session' },
    inspect: async () => ({ ok: true, value: { kind: 'session', sessionId: 'origin-session' } }),
    sessions: {
      retain: () => {
        throw new Error('denied')
      },
    },
  })
  await throwing.view.findByRole('alert')
  throwing.view.unmount()
  const rejected = pane({
    request: { ...request, kind: 'session' },
    inspect: async () => ({ ok: true, value: { kind: 'session', sessionId: 'origin-session' } }),
    sessions: {
      retain: () => ({ ready: Promise.reject(new Error('lost')), release: vi.fn() }),
    },
  })
  await rejected.view.findByRole('alert')
  rejected.view.unmount()
})

it('requires follow, page and list capabilities for session results', () => {
  const followMissing = pane({
    request: { ...request, kind: 'session' },
    access: (id, action) => action !== 'session/follow',
    inspect: vi.fn(async () => ({
      ok: true,
      value: { kind: 'session', sessionId: 'origin-session' },
    })),
  })
  expect(followMissing.view.getByText(mockT('researchOriginDenied'))).toBeTruthy()
  expect(followMissing.inspect).not.toHaveBeenCalled()
  followMissing.view.unmount()
  const pageMissing = pane({
    request: { ...request, kind: 'session' },
    access: (id, action) => action !== 'session/events',
    inspect: async () => ({ ok: true, value: { kind: 'session', sessionId: 'origin-session' } }),
  })
  expect(pageMissing.view.getByText(mockT('researchOriginDenied'))).toBeTruthy()
  pageMissing.view.unmount()
  const listMissing = pane({
    request: { ...request, kind: 'session' },
    access: (id, action) => action !== 'session/list',
    inspect: async () => ({ ok: true, value: { kind: 'session', sessionId: 'origin-session' } }),
  })
  expect(listMissing.view.getByText(mockT('researchOriginDenied'))).toBeTruthy()
  listMissing.view.unmount()
})

it('renders the conversation slot in idle/error states and embeds chat when open', () => {
  const fixture = pane()
  fixture.view.unmount()
  const Conversation = fixture.components['zotero.research.origin.conversation']!
  const renderFactorySlot = vi.fn(() => createElement('div', { 'data-factory': true }))
  const onWorkspaceSelected = vi.fn()
  const error = render(
    createElement(Conversation, {
      useSession: (select: (state: { openState: string }) => unknown) =>
        select({ openState: 'error' }),
      renderFactorySlot,
      onWorkspaceSelected,
      t: mockT,
    }),
  )
  expect(error.getByRole('alert').textContent).toBe(mockT('researchOriginReadFailed'))
  error.unmount()
  const loading = render(
    createElement(Conversation, {
      useSession: (select: (state: { openState: string }) => unknown) =>
        select({ openState: 'loading' }),
      renderFactorySlot,
      onWorkspaceSelected,
      t: mockT,
    }),
  )
  expect(loading.getByRole('status').textContent).toBe(mockT('researchOriginLoading'))
  loading.unmount()
  const open = render(
    createElement(Conversation, {
      useSession: (select: (state: { openState: string }) => unknown) =>
        select({ openState: 'open' }),
      renderFactorySlot,
      onWorkspaceSelected,
      t: mockT,
    }),
  )
  expect(open.container.querySelector('[data-factory]')).toBeTruthy()
  expect(renderFactorySlot).toHaveBeenCalledWith(
    'conversation.content',
    { variant: 'embedded', phase: 'active', hero: false, onWorkspaceSelected },
    { slots: { views: expect.any(Function) } },
  )
  const views = (
    (renderFactorySlot.mock.calls as unknown[][])[0]?.[2] as {
      slots: { views: (props: unknown) => unknown }
    }
  ).slots.views
  const renderSlot = vi.fn(() => createElement('span', { 'data-chat': true }))
  const chat = render(createElement(views as never, { renderSlot }))
  expect(chat.container.querySelector('[data-chat]')).toBeTruthy()
  expect(renderSlot).toHaveBeenCalledWith('conversation.session', { view: 'chat' })
  open.unmount()
  chat.unmount()
  fixture.view.unmount()
})

it('aborts an in-flight read and returns to loading when access is revoked', async () => {
  let allowed = true
  let signalSeen: AbortSignal | undefined
  let resolve!: (value: unknown) => void
  const inspect = vi.fn((_request: unknown, readSignal: AbortSignal) => {
    signalSeen = readSignal
    return new Promise((done) => {
      resolve = done
    })
  })
  const first = pane({ access: () => allowed, inspect })
  await act(async () => resolve({ ok: true, value: { kind: 'unrecorded' } }))
  expect(screen.getByText(mockT('researchOriginUnrecorded'))).toBeTruthy()
  allowed = false
  act(() => {
    first.view.rerender(
      createElement(first.components['sidebar.right.pane.tab']!, {
        sessionId: 'current',
        useTabInfo: () => ({
          tab: {
            id: 'tab-1',
            sessionId: 'current',
            kind: 'zotero-research-origin',
            visible: true,
            navigation: { params: { request, returnId: 'trigger' }, revision: 1 },
            actions: { close: vi.fn() },
            signal,
          },
        }),
        t: mockT,
        inspect,
        sessions: first.sessions,
        language: () => 'en',
        useSessions: (select: (state: { byId: Record<string, unknown> }) => unknown) =>
          select({ byId: {} }),
        useSessionAccess: () => allowed,
        SessionProvider: first.provider,
        renderSlot: () => createElement('div', { 'data-slot': true }),
        renderFactorySlot: () => createElement('div', { 'data-factory': true }),
      }),
    )
  })
  expect(screen.getByText(mockT('researchOriginDenied'))).toBeTruthy()
  expect(signalSeen?.aborted).toBe(true)
  first.view.unmount()
})
