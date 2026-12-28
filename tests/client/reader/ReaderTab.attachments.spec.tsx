// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { ReaderTab, type ReaderTabFace } from '../../../src/client/reader/ReaderTab.tsx'
import { readerAddress } from '../../../src/client/reader/address.ts'
import { readerZh } from '../../../src/client/reader/locales.ts'
import { attachmentRef } from '../../helpers/server/keys.ts'
import { details } from './support/reader-details.tsx'
import { pdfRuntime, propsOf, REF, SESSION } from './support/reader-tab.ts'

afterEach(cleanup)

it('opens a text attachment from the details list in a text reader tab', async () => {
  const html = {
    ref: attachmentRef('HTML0001'),
    title: 'Integration snapshot',
    contentType: 'text/html',
  }
  const readDetails = vi.fn().mockResolvedValue({
    ...details,
    attachments: { offset: 0, limit: 2, total: 2, returned: 2, items: [detailsRow(REF), html] },
  })
  const resolve = vi.fn<ReaderTabFace['resolve']>(async (ref) =>
    ref === html.ref
      ? { path: '/files/snapshot.html', ref, contentType: 'text/html' }
      : { path: '/papers/paper.pdf', ref, contentType: 'application/pdf' },
  )
  const openResource = vi.fn()
  const props = propsOf({
    details: readDetails,
    resolve,
    load: async () => pdfRuntime(),
  })
  render(
    <ReaderTab
      {...props}
      useTabInfo={() => {
        const info = props.useTabInfo()
        return {
          ...info,
          tab: { ...info.tab, actions: { ...info.tab.actions, openResource } },
        }
      }}
    />,
  )

  fireEvent.click(await screen.findByRole('button', { name: readerZh.details }))
  const section = await screen.findByRole('region', {
    name: readerZh.detailsAttachments.replace('{count}', '2'),
  })
  fireEvent.click(within(section).getByRole('button', { name: html.title }))

  await waitFor(() =>
    expect(openResource).toHaveBeenCalledExactlyOnceWith(
      readerAddress(SESSION, html.ref, 'text'),
      expect.objectContaining({ params: { title: html.title } }),
    ),
  )
})

function detailsRow(ref: string) {
  return { ref, title: 'Original', contentType: 'application/pdf' }
}
