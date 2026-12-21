// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { LibraryRestoreAction } from '../../../src/client/components/library/LibraryWriteUi.tsx'
import { en } from '../../../src/client/locales.ts'
import { makeTranslate } from '../helpers/mock-translate.ts'
import { deferred } from '../../helpers/sync.ts'

afterEach(cleanup)

it('restores the selected Trash root and refreshes after verified restoration', async () => {
  const restore = vi.fn(async () => ({
    ok: true as const,
    value: { kind: 'restored' as const, operation: 'update' as const, message: 'Restored.' },
  }))
  const refresh = vi.fn()
  const report = vi.fn()
  render(
    <LibraryRestoreAction
      t={makeTranslate(en)}
      ref="zotero://user/0/item/ITEMKEY1"
      restore={restore}
      refresh={refresh}
      report={report}
    />,
  )

  fireEvent.click(screen.getByRole('button', { name: en.libraryRestoreItem }))
  await vi.waitFor(() =>
    expect(restore).toHaveBeenCalledExactlyOnceWith({ ref: 'zotero://user/0/item/ITEMKEY1' }),
  )
  expect(refresh).toHaveBeenCalledExactlyOnceWith()
  expect(report).toHaveBeenCalledExactlyOnceWith({ kind: 'status', text: 'Restored.' })
})

it('keeps an unverified restoration visible, refreshes once, and does not retry', async () => {
  const restore = vi.fn(async () => ({
    ok: true as const,
    value: {
      kind: 'committed-unverified' as const,
      operation: 'update' as const,
      ref: 'zotero://user/0/item/ITEMKEY1',
      message: 'Verify the graph in Zotero.',
    },
  }))
  const refresh = vi.fn()
  const report = vi.fn()
  render(
    <LibraryRestoreAction
      t={makeTranslate(en)}
      ref="zotero://user/0/item/ITEMKEY1"
      restore={restore}
      refresh={refresh}
      report={report}
    />,
  )

  fireEvent.click(screen.getByRole('button', { name: en.libraryRestoreItem }))
  await vi.waitFor(() => expect(restore).toHaveBeenCalledTimes(1))
  expect(refresh).toHaveBeenCalledExactlyOnceWith()
  expect(report).toHaveBeenCalledExactlyOnceWith({
    kind: 'alert',
    text: 'Verify the graph in Zotero.',
  })
  const alert = await screen.findByRole('alert')
  expect(alert.textContent).toContain('Verify the graph in Zotero.')
  await vi.waitFor(() =>
    expect(screen.getByRole('button', { name: en.libraryRestoreItem })).toHaveProperty(
      'disabled',
      true,
    ),
  )
})

it('retains a partial restore receipt with instance and per-item outcomes until dismissed', async () => {
  const restore = vi.fn(async () => ({
    ok: true as const,
    value: {
      kind: 'partial' as const,
      operation: 'update' as const,
      ref: 'zotero://user/0/item/ITEMKEY1',
      serverId: 'server-2',
      items: [
        {
          ref: 'zotero://user/0/item/CHILD001',
          status: 'committed-unverified' as const,
          message: 'Check the child in Zotero.',
        },
        { ref: 'zotero://user/0/item/CHILD002', status: 'failed' as const },
      ],
      message: 'Some of the item graph could not be restored.',
    },
  }))
  const report = vi.fn()
  render(
    <LibraryRestoreAction
      t={makeTranslate(en)}
      ref="zotero://user/0/item/ITEMKEY1"
      restore={restore}
      refresh={vi.fn()}
      report={report}
    />,
  )

  fireEvent.click(screen.getByRole('button', { name: en.libraryRestoreItem }))
  const receipt = await screen.findByRole('alert')
  expect(receipt.textContent).toContain('server-2')
  expect(receipt.textContent).toContain('CHILD001')
  expect(receipt.textContent).toContain('committed-unverified')
  expect(receipt.textContent).toContain('CHILD002')
  fireEvent.click(screen.getByRole('button', { name: en.libraryWriteManuallyResolved }))
  expect(screen.queryByRole('alert')).toBeNull()
  expect(restore).toHaveBeenCalledOnce()
})

it('reports a remote restore failure without refreshing the Trash view', async () => {
  const restore = vi.fn(async () => ({
    ok: false as const,
    error: { message: 'Restore endpoint unavailable.' },
  }))
  const refresh = vi.fn()
  const report = vi.fn()
  render(
    <LibraryRestoreAction
      t={makeTranslate(en)}
      ref="zotero://user/0/item/ITEMKEY1"
      restore={restore as never}
      refresh={refresh}
      report={report}
    />,
  )

  fireEvent.click(screen.getByRole('button', { name: en.libraryRestoreItem }))
  await vi.waitFor(() => expect(restore).toHaveBeenCalledOnce())
  expect(report).toHaveBeenCalledExactlyOnceWith({
    kind: 'alert',
    text: 'Restore endpoint unavailable.',
  })
  expect(refresh).not.toHaveBeenCalled()
})

it('reports a non-Error restore exception without losing the action', async () => {
  const restore = vi.fn(async () => {
    throw 'connection lost'
  })
  const refresh = vi.fn()
  const report = vi.fn()
  render(
    <LibraryRestoreAction
      t={makeTranslate(en)}
      ref="zotero://user/0/item/ITEMKEY1"
      restore={restore}
      refresh={refresh}
      report={report}
    />,
  )

  fireEvent.click(screen.getByRole('button', { name: en.libraryRestoreItem }))
  await vi.waitFor(() => expect(report).toHaveBeenCalledOnce())
  expect(report).toHaveBeenCalledWith({ kind: 'alert', text: 'connection lost' })
  expect(
    (screen.getByRole('button', { name: en.libraryRestoreItem }) as HTMLButtonElement).disabled,
  ).toBe(false)
  expect(refresh).not.toHaveBeenCalled()
})

it('prevents a second restore while the first write is still settling', async () => {
  const finish = deferred<{
    ok: true
    value: { kind: 'restored'; message: string }
  }>()
  const restore = vi.fn(() => finish.promise)
  const refresh = vi.fn()
  render(
    <LibraryRestoreAction
      t={makeTranslate(en)}
      ref="zotero://user/0/item/ITEMKEY1"
      restore={restore}
      refresh={refresh}
      report={vi.fn()}
    />,
  )
  const button = screen.getByRole('button', { name: en.libraryRestoreItem })

  fireEvent.click(button)
  fireEvent.click(button)
  expect(restore).toHaveBeenCalledOnce()
  expect((button as HTMLButtonElement).disabled).toBe(true)

  await act(async () => {
    finish.resolve({ ok: true, value: { kind: 'restored', message: 'Restored.' } })
    await finish.promise
  })
  expect(refresh).toHaveBeenCalledOnce()
})
