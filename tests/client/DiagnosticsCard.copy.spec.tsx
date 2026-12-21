// @vitest-environment jsdom
/**
 * The diagnostics copy bundle: the text it assembles from the section's probe
 * answer, the copied feedback, and the unavailable/refused clipboard arms.
 */

import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { RemoteResult } from '@deepseek-ai/dsh-typert-protocol'
import { DiagnosticsCard } from '../../src/client/components/DiagnosticsCard.tsx'
import type { ZoteroDiagnosticsView, ZoteroStatusView } from '../../src/client/remote.ts'
import { zh } from '../../src/client/locales.ts'
import { entry, okView } from './helpers/diagnostics-fixtures.ts'
import { statusView } from '../helpers/status-view.ts'
import { deferred } from '../helpers/sync.ts'
import { mockT } from './helpers/mock-translate.ts'
import { zoteroClientStub } from './helpers/zotero-client.ts'

afterEach(cleanup)

const t = mockT
const report = zoteroClientStub().reportClientError

function card(
  diagnostics: () => Promise<RemoteResult<ZoteroDiagnosticsView>>,
  status?: ZoteroStatusView,
) {
  return <DiagnosticsCard t={t} diagnostics={diagnostics} status={status} report={report} />
}

describe('DiagnosticsCard copy', () => {
  it('copies the diagnostics bundle to the clipboard', async () => {
    const write = deferred<void>()
    const writeText = vi.fn<(text: string) => Promise<void>>().mockReturnValue(write.promise)
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText },
      configurable: true,
    })
    const diagnostics = vi.fn(async (): Promise<RemoteResult<ZoteroDiagnosticsView>> =>
      okView({ entries: [entry(1, 'info', 'transport.built')], total: 1 }),
    )
    const { container } = render(card(diagnostics, statusView({ connected: true })))
    await waitFor(() => expect(container.textContent).toContain('transport.built'))
    fireEvent.click(screen.getByText(zh.diagnosticsCopyBundle))
    await waitFor(() => expect(writeText).toHaveBeenCalled())
    const text = writeText.mock.calls[0]?.[0] ?? ''
    expect(text).toContain('dsh-zotero diagnostics')
    expect(text).toContain('zotero: - · - · connected')
    expect(text).toContain('#1')
    expect(text).toContain('transport.built')
    // Freeze the feedback timer and drain the whole clipboard continuation
    // chain inside this act flush: the host helper awaits its inner write and
    // the lane awaits the helper before it paints the done phase. A real-timer
    // wait races the 1.5s feedback window when CI workers stall.
    vi.useFakeTimers()
    try {
      await act(async () => {
        write.resolve()
        await Promise.resolve()
        await Promise.resolve()
        await Promise.resolve()
      })
      expect(screen.getByText(zh.copied)).toBeTruthy()
    } finally {
      vi.useRealTimers()
    }
  })

  it('leaves the copy button inert when the clipboard is unavailable', async () => {
    Object.defineProperty(navigator, 'clipboard', { value: undefined, configurable: true })
    const diagnostics = vi.fn(async (): Promise<RemoteResult<ZoteroDiagnosticsView>> =>
      okView({ entries: [entry(1, 'info', 'transport.built')], total: 1 }),
    )
    const { container } = render(card(diagnostics))
    await waitFor(() => expect(container.textContent).toContain('transport.built'))
    expect(() => fireEvent.click(screen.getByText(zh.diagnosticsCopyBundle))).not.toThrow()
    expect(container.textContent).not.toContain(zh.copied)
  })

  it('keeps the button state when the clipboard refuses', async () => {
    const writeText = vi
      .fn<(text: string) => Promise<void>>()
      .mockRejectedValue(new Error('denied'))
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true })
    const diagnostics = vi.fn(async (): Promise<RemoteResult<ZoteroDiagnosticsView>> =>
      okView({ entries: [entry(1, 'info', 'transport.built')], total: 1 }),
    )
    const { container } = render(card(diagnostics))
    await waitFor(() => expect(container.textContent).toContain('transport.built'))
    fireEvent.click(screen.getByText(zh.diagnosticsCopyBundle))
    await waitFor(() => expect(writeText).toHaveBeenCalled())
    expect(container.textContent).not.toContain(zh.copied)
  })

  it('copies the bundle with the section probe facts and repeated entries', async () => {
    const write = deferred<void>()
    const writeText = vi.fn<(text: string) => Promise<void>>().mockReturnValue(write.promise)
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true })
    const diagnostics = vi.fn(async (): Promise<RemoteResult<ZoteroDiagnosticsView>> =>
      okView({
        entries: [
          { ...entry(2, 'error', 'http.failure', 3), detail: { errorCode: 'ZOTERO_TIMEOUT' } },
          entry(1, 'info', 'transport.built'),
        ],
        total: 2,
        debug: true,
      }),
    )
    const status = statusView({
      connected: false,
      zoteroVersion: '7.0',
      diagnosis: 'ZOTERO_NOT_RUNNING: down',
    })
    const { container } = render(card(diagnostics, status))
    await waitFor(() => expect(container.textContent).toContain('http.failure'))
    fireEvent.click(screen.getByText(zh.diagnosticsCopyBundle))
    await waitFor(() => expect(writeText).toHaveBeenCalled())
    const text = writeText.mock.calls[0]?.[0] ?? ''
    // The disconnected probe facts and the on-flag ride the header; repeated
    // entries and detail JSON ride the body.
    expect(text).toContain('disconnected')
    expect(text).toContain('zotero: 7.0')
    // The header names the one matching verbosity.
    expect(text).toContain(zh.diagnosticsDebugOn)
    expect(text).toContain('(×3)')
    expect(text).toContain('{"errorCode":"ZOTERO_TIMEOUT"}')
    // Same freeze-and-drain as the first copy test: the done label is transient.
    vi.useFakeTimers()
    try {
      await act(async () => {
        write.resolve()
        await Promise.resolve()
        await Promise.resolve()
        await Promise.resolve()
      })
      expect(screen.getByText(zh.copied)).toBeTruthy()
    } finally {
      vi.useRealTimers()
    }
  })
})

it('renders the JSON detail with copy controls after expanding it', async () => {
  const diagnostics = vi.fn(async (): Promise<RemoteResult<ZoteroDiagnosticsView>> =>
    okView({
      entries: [{ ...entry(1, 'info', 'transport.built'), detail: { attempt: 1 } }],
      total: 1,
    }),
  )
  const { container } = render(card(diagnostics))
  await waitFor(() => expect(container.textContent).toContain('transport.built'))
  fireEvent.click(screen.getAllByRole('button', { name: zh.diagnosticsDetail })[0]!)
  const row = container.querySelectorAll('[role="treeitem"]')[0]!
  fireEvent.mouseOver(row)
  await waitFor(() => expect(container.querySelector('[data-json-copy-button]')).toBeTruthy())
  expect(container.querySelector('[data-json-copy-button]')?.getAttribute('title')).toBe(
    zh.jsonCopyValue,
  )
})
