// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { LibraryRestoreAction } from '../../../src/client/components/library/LibraryWriteUi.tsx'
import { en } from '../../../src/client/locales.ts'
import { makeTranslate } from '../helpers/mock-translate.ts'

afterEach(cleanup)

const t = makeTranslate(en)
const item = {
  ref: 'zotero://user/0/item/ITEM00001?server=server-1',
  serverId: 'server-1',
  version: 3,
  descendants: [],
}
it('reports a declined restore as an alert and retains the selected item', async () => {
  const restore = vi.fn(async () => ({
    ok: true as const,
    value: {
      kind: 'declined' as const,
      operation: 'update' as const,
      message: 'Restore declined.',
    },
  }))
  const report = vi.fn()
  const refresh = vi.fn()
  render(
    <LibraryRestoreAction
      t={t}
      ref={item.ref}
      restore={restore}
      refresh={refresh}
      report={report}
    />,
  )

  await act(async () => {
    fireEvent.click(screen.getByRole('button', { name: en.libraryRestoreItem }))
  })
  expect(report).toHaveBeenCalledExactlyOnceWith({ kind: 'status', text: 'Restore declined.' })
  expect(refresh).not.toHaveBeenCalled()
})

it('reports failed restoration as an alert without refreshing', async () => {
  const restore = vi.fn(async () => ({
    ok: true as const,
    value: { kind: 'failed' as const, operation: 'update' as const, message: 'Restore failed.' },
  }))
  const report = vi.fn()
  const refresh = vi.fn()
  render(
    <LibraryRestoreAction
      t={t}
      ref={item.ref}
      restore={restore}
      refresh={refresh}
      report={report}
    />,
  )

  await act(async () =>
    fireEvent.click(screen.getByRole('button', { name: en.libraryRestoreItem })),
  )

  expect(report).toHaveBeenCalledExactlyOnceWith({ kind: 'alert', text: 'Restore failed.' })
  expect(refresh).not.toHaveBeenCalled()
})
