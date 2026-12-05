// @vitest-environment jsdom
/**
 * Reader details: refusing an unreadable sibling and rendering the minimal
 * record. Recent-reading behavior lives in `ReaderRecent.spec.tsx`; main
 * details rendering lives in `ReaderDetails.spec.tsx`.
 * @module tests/client/reader/ReaderDetails.sessions
 */

import { cleanup, fireEvent, screen } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { ReaderDetails } from '../../../src/client/reader/ReaderDetails.tsx'
import { readerEn } from '../../../src/client/reader/locales.ts'

import { current, details, mount, translated } from './support/reader-details.tsx'

afterEach(cleanup)

it('keeps the current PDF open when the sibling attachment cannot be read', async () => {
  const read = vi.fn<Parameters<typeof ReaderDetails>[0]['details']>().mockResolvedValue({
    ...details,
    attachments: { offset: 0, limit: 2, total: 2, returned: 2, items: [current, translated] },
  })
  const { onSwitch, notify, t } = mount({
    details: read,
    resolve: vi.fn().mockRejectedValue(new Error()),
  })
  fireEvent.click(await screen.findByRole('button', { name: translated.title }))
  await vi.waitFor(() =>
    expect(notify).toHaveBeenLastCalledWith(
      t('attachmentSwitchFailed', { title: translated.title }),
    ),
  )
  expect(onSwitch).not.toHaveBeenCalled()
})

it('renders a minimal record without optional citations, notes, metrics, or attachment switching', async () => {
  mount({
    switchingDisabled: true,
    details: vi.fn().mockResolvedValue({
      ref: details.ref,
      itemType: 'journalArticle',
      title: 'Bare record',
      creators: [],
      tags: [],
      collections: [],
      children: { total: 0 },
      attachments: { offset: 0, limit: 1, total: 0, returned: 0, items: [] },
    }),
  })
  expect(await screen.findByText('Bare record')).toBeTruthy()
  expect(screen.queryByRole('button', { name: readerEn.quoteAbstract })).toBeNull()
  expect(screen.queryByRole('button', { name: readerEn.more })).toBeNull()
})
