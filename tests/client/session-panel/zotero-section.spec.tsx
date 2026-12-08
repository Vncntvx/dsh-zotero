// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import type { SourceWorkspace } from '../../../src/sources/model.ts'
import {
  SessionZoteroSection,
  type SessionZoteroFace,
} from '../../../src/client/components/SessionZoteroSection.tsx'
import { mockT } from '../helpers/mock-translate.ts'

const connected = {
  providerId: 'local',
  sourceProjection: { state: 'ready' as const },
  connected: true,
  serverId: 'S1',
  write: { enabled: true, authorized: true },
  userWriteEnabled: false,
}

function workspace(): SourceWorkspace {
  return {
    sources: [],
    sourceTotal: 4,
    exports: [],
    exportTotal: 0,
    exportOperations: { running: 0, failed: 0, stopped: 0 },
    searchOperations: { running: 0, failed: 0, stopped: 0 },
    omittedRows: 0,
    filterCounts: { all: 4, pdf: 4, retrieved: 4, evidence: 4, exported: 0, issues: 0 },
    evidencePassageTotal: 9,
    exportedRefCount: 0,
  }
}

function props(overrides: {
  status?: unknown
  library?: boolean
  projection?: SourceWorkspace
  access?: boolean
}) {
  const openLibrary = vi.fn()
  const probe = vi.fn<SessionZoteroFace['probe']>(async () => ({
    ok: true as const,
    value: (overrides.status ?? connected) as never,
  }))
  const value = {
    probe,
    subscribeLibrary: () => () => {},
    libraryEnabled: () => overrides.library !== false,
    openLibrary,
    presentation: 'docked' as const,
    dismissOverlay: vi.fn(),
    sessionId: 's1',
    useAccess: () => overrides.access !== false,
    useRemoteAccess: () => overrides.access !== false,
    useProjection: () => overrides.projection,
    t: mockT,
  }
  return { value, openLibrary, probe }
}

type ActionProps = Parameters<typeof SessionZoteroSection>[0]

const renderSection = (value: unknown) =>
  render(<SessionZoteroSection {...(value as unknown as ActionProps)} />)

afterEach(cleanup)

it('shows the instance, write mode, session counts, and opens the panel', async () => {
  const p = props({ projection: workspace() })
  renderSection(p.value)
  await screen.findByText(mockT('sessionPanelConnected'))
  expect(screen.getByRole('status').textContent).toContain(mockT('sessionPanelConnected'))
  expect(screen.getByText(mockT('sessionPanelInstance', { serverId: 'S1' }))).toBeTruthy()
  expect(
    screen.getByText(
      [
        mockT('sessionPanelWriteAgent', { status: mockT('writeAuthorizedLabel') }),
        mockT('sessionPanelWriteUser', { status: mockT('sessionPanelWriteUnavailable') }),
      ].join(' · '),
    ),
  ).toBeTruthy()
  expect(screen.getByText(mockT('sessionPanelCounts', { sources: 4, passages: 9 }))).toBeTruthy()
  fireEvent.click(screen.getByRole('button', { name: mockT('sessionPanelOpenLibrary') }))
  expect(p.openLibrary).toHaveBeenCalledTimes(1)
})

it('shows the offline state without an instance row', async () => {
  const p = props({ status: { ...connected, connected: false, serverId: undefined } })
  renderSection(p.value)
  await screen.findByText(mockT('sessionPanelOffline'))
  expect(screen.queryByText(/Instance/u)).toBeNull()
})

it('disables the panel button when the library surface is off', async () => {
  const p = props({ library: false, projection: workspace() })
  renderSection(p.value)
  await screen.findByText(mockT('sessionPanelConnected'))
  const button = screen.getByRole('button', { name: mockT('sessionPanelOpenLibrary') })
  expect(button).toHaveProperty('disabled', true)
  expect(button).toHaveProperty('title', mockT('sessionPanelLibraryUnavailable'))
})

it('renders nothing without the status grant', () => {
  const p = props({ access: false })
  const { container } = renderSection(p.value)
  expect(container.innerHTML).toBe('')
})

it('renders connected state without counts when the projection is absent', async () => {
  const p = props({ projection: undefined })
  renderSection(p.value)
  await screen.findByText(mockT('sessionPanelConnected'))
  expect(screen.queryByText(/篇文献|sources/u)).toBeNull()
})
