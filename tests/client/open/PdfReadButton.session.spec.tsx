// @vitest-environment jsdom
/** A resolved local file without a sidebar opener explains why it did not open. */
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, expect, it } from 'vitest'
import { PdfReadButton } from '../../../src/client/components/open/PdfReadButton.tsx'
import { zh } from '../../../src/client/locales.ts'
import { mockT } from '../helpers/mock-translate.ts'

afterEach(cleanup)

it('shows the session hint for a resolved file without a sidebar opener', async () => {
  render(
    <PdfReadButton
      attachmentRef="zotero://user/0/item/ABCD1234"
      resolveAttachment={async () => ({
        ok: true,
        value: {
          ref: 'zotero://user/0/item/ABCD1234',
          kind: 'file',
          title: 'paper.pdf',
          contentType: 'application/pdf',
          path: '/tmp/paper.pdf',
        },
      })}
      requireSessionForResolvedFile
      t={mockT}
    />,
  )
  await act(async () => {
    fireEvent.click(screen.getByRole('button', { name: mockT('readPdf') }))
  })
  expect(screen.getByRole('alert').textContent).toBe(zh.libraryNoSessionForOpen)
})
