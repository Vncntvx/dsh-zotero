// @vitest-environment jsdom
import { act, cleanup, render, screen, waitFor } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { itemRef } from '../../helpers/server/keys.ts'
import { readerAddress } from '../../../src/client/reader/address.ts'
import { ReaderTab } from '../../../src/client/reader/ReaderTab.tsx'
import type { ReaderTabFace } from '../../../src/client/reader/ReaderTab.tsx'
import { readerZh } from '../../../src/client/reader/locales.ts'
import { propsOf, pdfRuntime, REF, SESSION } from './support/reader-tab.ts'

afterEach(() => cleanup())

it('refreshes a PDF through its tab command and releases the binding on unmount', async () => {
  let refresh: (() => void) | undefined
  const dispose = vi.fn()
  const bindCommands = (commands: { refresh?: () => void }) => {
    refresh = commands.refresh
    return dispose
  }
  const runtime = pdfRuntime()
  const read = vi.fn().mockResolvedValue(new Uint8Array([1]))
  const props = propsOf({ load: async () => runtime, read })
  const view = render(
    <ReaderTab
      {...props}
      useTabInfo={() => {
        const info = props.useTabInfo()
        return { ...info, tab: { ...info.tab, actions: { ...info.tab.actions, bindCommands } } }
      }}
    />,
  )
  await screen.findByRole('textbox', { name: readerZh.page })
  act(() => refresh?.())
  await waitFor(() => expect(read).toHaveBeenCalledTimes(2))
  view.unmount()
  expect(dispose).toHaveBeenCalled()
  act(() => refresh?.())
  expect(read).toHaveBeenCalledTimes(2)
})

it('refreshes a text attachment through its tab command and releases the binding on unmount', async () => {
  let refresh: (() => void) | undefined
  const dispose = vi.fn()
  const bindCommands = (commands: { refresh?: () => void }) => {
    refresh = commands.refresh
    return dispose
  }
  const readTextAttachment = vi.fn<ReaderTabFace['readTextAttachment']>().mockResolvedValue({
    format: 'text',
    data: new TextEncoder().encode('Refreshable document'),
    parentRef: itemRef(),
    eof: true,
  })
  const props = propsOf({ readTextAttachment }, readerAddress(SESSION, REF, 'text'))
  const view = render(
    <ReaderTab
      {...props}
      useTabInfo={() => {
        const info = props.useTabInfo()
        return { ...info, tab: { ...info.tab, actions: { ...info.tab.actions, bindCommands } } }
      }}
    />,
  )
  await screen.findByText('Refreshable document')
  act(() => refresh?.())
  await waitFor(() => expect(readTextAttachment).toHaveBeenCalledTimes(2))
  view.unmount()
  expect(dispose).toHaveBeenCalled()
  act(() => refresh?.())
  expect(readTextAttachment).toHaveBeenCalledTimes(2)
})
