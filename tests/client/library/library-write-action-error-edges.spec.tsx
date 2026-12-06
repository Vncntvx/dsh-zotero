// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { LibraryRestoreAction } from '../../../src/client/components/library/LibraryWriteUi.tsx'
import { en } from '../../../src/client/locales.ts'
import { makeTranslate } from '../helpers/mock-translate.ts'

afterEach(cleanup)

const t = makeTranslate(en)

it('reports a restore Error without implying that it succeeded', async () => {
  const restore = vi.fn(async () => {
    throw new Error('Restore transport failed.')
  })
  const refresh = vi.fn()
  const report = vi.fn()
  render(
    <LibraryRestoreAction
      t={t}
      ref="zotero://user/0/item/ITEMKEY1"
      restore={restore}
      refresh={refresh}
      report={report}
    />,
  )

  fireEvent.click(screen.getByRole('button', { name: en.libraryRestoreItem }))
  await vi.waitFor(() => expect(report).toHaveBeenCalledOnce())

  expect(report).toHaveBeenCalledExactlyOnceWith({
    kind: 'alert',
    text: 'Restore transport failed.',
  })
  expect(refresh).not.toHaveBeenCalled()
})
