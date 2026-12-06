// @vitest-environment jsdom
import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import {
  CONNECTED,
  ITEM_DETAIL,
  mountPanel,
  searchPage,
} from '../helpers/library-panel-harness.tsx'
import type { ZoteroSearchResultView } from '../../../src/contract.ts'
import { zh } from '../../../src/client/locales.ts'

vi.mock('../../../src/client/components/library/load-library-write-ui.ts', async () => {
  const actual = await import('../../../src/client/components/library/LibraryWriteUi.tsx')
  return { loadLibraryWriteUi: async () => actual }
})

afterEach(() => {
  cleanup()
  localStorage.clear()
  vi.resetAllMocks()
})

it('omits manual item creation, field editing, linked-note creation and moving items to Trash with owner writes enabled in the personal library', async () => {
  const status = vi.fn(async () => ({
    ok: true as const,
    value: { ...CONNECTED, userWriteEnabled: true },
  }))
  mountPanel({
    status,
    item: vi.fn(async () => ({ ok: true, value: { ...ITEM_DETAIL, version: 3 } })),
  })

  fireEvent.click(await screen.findByText('FlashAttention-2'))
  await screen.findByRole('heading', { name: /FlashAttention-2/ })
  expect(status).toHaveBeenCalled()
  for (const name of ['新建条目', '编辑字段', '新建笔记', /移入回收站/]) {
    expect(screen.queryByRole('button', { name })).toBeNull()
  }
})

it('offers only Restore and Open in Zotero in the Trash inspector header', async () => {
  const restoreItem = vi.fn(async () => ({
    ok: true as const,
    value: { kind: 'restored' as const, message: 'Restored.' },
  }))
  const status = vi.fn(async () => ({
    ok: true as const,
    value: { ...CONNECTED, userWriteEnabled: true },
  }))
  const search = vi.fn(async ({ scope }: { scope: ZoteroSearchResultView['scope'] }) => ({
    ok: true,
    value:
      scope.kind === 'trash'
        ? searchPage({
            scope,
            items: [{ ...searchPage().items[0]!, title: 'Trashed paper' }],
            total: 1,
            returned: 1,
          })
        : searchPage(),
  }))
  mountPanel({ status, search }, undefined, { restoreItem })

  await screen.findByText('FlashAttention-2')
  act(() => {
    screen.getByText(zh.libraryTrash).click()
  })
  await waitFor(() => {
    expect(search).toHaveBeenLastCalledWith(
      expect.objectContaining({ scope: { kind: 'trash' } }),
      expect.anything(),
    )
  })
  fireEvent.click(await screen.findByText('Trashed paper'))
  const restore = await screen.findByRole('button', { name: zh.libraryRestoreItem })
  const header = restore.closest('header')!
  const open = within(header).getByRole('button', { name: zh.openInZotero })
  expect(within(header).getAllByRole('button')).toEqual([restore, open])
  expect(restore.className).toBe(open.className)
  fireEvent.click(restore)
  expect(restoreItem).toHaveBeenCalledExactlyOnceWith({ ref: ITEM_DETAIL.ref })
  await screen.findByText('Restored.')
})
