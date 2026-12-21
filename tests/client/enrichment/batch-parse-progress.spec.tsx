// @vitest-environment jsdom
import { act, cleanup, fireEvent, screen, within } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { RemoteError } from '@deepseek-ai/dsh-typert-protocol'
import type { ZoteroBatchParseView } from '../../../src/contract.ts'
import { en } from '../../../src/client/locales.ts'
import { createSnapshotStore } from '@deepseek-ai/dsh-client-store'
import { CATALOG, maintenance, pdfs } from './support/document-maintenance.ts'
import { SESSION, world } from './support/parsed-manager-world.tsx'

afterEach(cleanup)

it('reopens a running batch, cancels, pages failures, and can start a new selection', async () => {
  const remote = maintenance()
  const operationId = CATALOG
  const summary = { operationId, total: 51, parsed: 2, reused: 1, failed: 26, skipped: 0 }
  let state: ZoteroBatchParseView['state'] = 'running'
  const view = (offset: number): ZoteroBatchParseView => ({
    ...summary,
    state,
    skipped: state === 'cancelled' ? 22 : 0,
    ...(state === 'running' ? { current: pdfs[50] } : {}),
    failures: pdfs
      .slice(offset, Math.min(26, offset + 25))
      .map((target) => ({ target, code: 'parse', message: 'Missing PDF' })),
  })
  remote.batchParseStatus.mockImplementation(async ({ offset }) => ({
    ok: true,
    value: view(offset),
  }))
  remote.cancelBatchParse.mockImplementation(async () => {
    state = 'cancelled'
    remote.publishBatch(view(0))
    return { ok: true, value: view(0) }
  })
  remote.publishBatch(view(0))
  world({ maintenance: remote })
  function open() {
    fireEvent.click(screen.getByRole('button', { name: en.batchTitle }))
    return within(screen.getByRole('dialog', { name: en.batchTitle }))
  }
  const first = open()
  await first.findByText('Processing PDF 51')
  fireEvent.click(first.getByText(en.parseClose, { selector: 'button' }))
  fireEvent.click(screen.getByRole('button', { name: en.batchViewProgress }))
  const ui = within(screen.getByRole('dialog', { name: en.batchTitle }))
  await ui.findByText('Processing PDF 51')
  fireEvent.click(ui.getByRole('button', { name: en.parseCancel }))
  await ui.findByText(en.parseKilled)
  expect(remote.cancelBatchParse).toHaveBeenCalledWith({ sessionId: SESSION, operationId })
  fireEvent.click(ui.getByRole('button', { name: en.batchNext }))
  await ui.findByText('PDF 26 · Missing PDF')
  fireEvent.click(ui.getByRole('button', { name: en.batchNew }))
  await ui.findByRole('checkbox', { name: 'PDF 1' })
  expect(remote.startBatchParse).not.toHaveBeenCalled()
})

it('routes a newly activated batch to the already mounted manager', async () => {
  const remote = maintenance()
  const first = {
    operationId: CATALOG,
    state: 'running' as const,
    total: 1,
    parsed: 0,
    reused: 0,
    failed: 0,
    skipped: 0,
    failures: [],
  }
  const secondId = 'a7a08c5f-c61f-4b5e-ab59-42c4b5e8f5aa'
  const second = { ...first, operationId: secondId, total: 4 }
  remote.publishBatch(first)
  remote.cancelBatchParse.mockResolvedValue({ ok: true, value: { ...second, state: 'stopping' } })
  const destination = createSnapshotStore<
    { readonly sessionId: string; readonly operationId: string } | undefined
  >(undefined)
  world({ maintenance: remote, batchDestination: destination })
  await screen.findByText(/0\/1 processed/)
  act(() => {
    remote.publishBatch(second)
    destination.set({ sessionId: SESSION, operationId: secondId })
  })
  const dialog = within(await screen.findByRole('dialog', { name: en.batchTitle }))
  fireEvent.click(dialog.getByRole('button', { name: en.parseCancel }))
  await vi.waitFor(() =>
    expect(remote.cancelBatchParse).toHaveBeenCalledWith({
      sessionId: SESSION,
      operationId: secondId,
    }),
  )
  expect(destination.getSnapshot()).toBeUndefined()
})

it('updates batch progress with the dialog closed and refreshes the document list on completion', async () => {
  const remote = maintenance()
  const summary = {
    operationId: CATALOG,
    state: 'running' as const,
    total: 4,
    parsed: 0,
    reused: 0,
    failed: 0,
    skipped: 0,
    failures: [],
  }
  remote.publishBatch(summary)
  const { management } = world({ maintenance: remote })
  const view = within(await screen.findByRole('region', { name: en.batchProgress }))
  const bar = view.getByRole('progressbar', { name: en.batchProgress })
  expect(bar.getAttribute('aria-valuenow')).toBe('0')
  act(() => remote.publishBatch({ ...summary, parsed: 1, reused: 1 }))
  await view.findByText('Batch parsing · 2/4 processed')
  expect(view.getByRole('progressbar').getAttribute('aria-valuenow')).toBe('2')
  const dialog = screen.queryByRole('dialog', { name: en.batchTitle })
  expect(dialog).toBeNull()
  act(() => remote.publishBatch({ ...summary, state: 'completed', parsed: 3, reused: 1 }))
  await vi.waitFor(
    () => {
      expect(screen.queryByRole('region', { name: en.batchProgress })).toBeNull()
      expect(management.listParsedDocuments).toHaveBeenCalledTimes(2)
    },
    { timeout: 3000 },
  )
  expect(remote.batchParseStatus).not.toHaveBeenCalled()
})

it('retains the last progress count when status reads fail and retries from the toolbar', async () => {
  const remote = maintenance()
  const batch = {
    operationId: CATALOG,
    state: 'running' as const,
    total: 4,
    parsed: 1,
    reused: 1,
    failed: 0,
    skipped: 0,
    failures: [],
  }
  remote.publishBatch(batch)
  world({ maintenance: remote })
  const view = within(await screen.findByRole('region', { name: en.batchProgress }))
  act(() => remote.failBatchStream(new RemoteError('gateway/internal', 'Disconnected', {})))
  await view.findByText(en.batchProgressPaused)
  expect(view.getByRole('progressbar').getAttribute('aria-valuenow')).toBe('2')
  fireEvent.click(screen.getByRole('button', { name: en.parsedManagerRefresh }))
  act(() => remote.publishBatch({ ...batch, parsed: 2 }))
  await view.findByText('Batch parsing · 3/4 processed')
})
