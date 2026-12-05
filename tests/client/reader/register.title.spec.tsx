// @vitest-environment jsdom
/**
 * Reader tab chips: the opener's title while navigation params live, the
 * remembered title while the tab is open, and the host-persisted record title
 * after a reload restores the tab without params.
 * @module tests/client/reader/register.title
 */

import { cleanup, render } from '@testing-library/react'
import type { ComponentType } from 'react'
import { createElement } from 'react'
import { afterEach, expect, it } from 'vitest'
import { readerAddress } from '../../../src/client/reader/address.ts'
import { ATTACHMENT, REF, SESSION, SIGNAL, register } from './support/register.ts'

afterEach(cleanup)

const ADDRESS = readerAddress(SESSION, REF)
const OTHER = readerAddress(SESSION, 'zotero://user/0/attachment/9999?server=instance-a')

function chip(
  reader: ReturnType<typeof register>,
  address: string,
  params: { title: string } | undefined,
  title?: string,
) {
  const entry = reader.registerSlot.mock.calls.find(
    ([options]) => options?.name === 'sidebar.right.pane.tab.title',
  )
  const Title = entry?.[1] as ComponentType<Record<string, unknown>>
  const { container } = render(
    createElement(Title, {
      useTabInfo: () => ({ tab: { title, navigation: { address, params } } }),
      t: (key: string) => key,
    }),
  )
  return container.textContent
}

it('shows the opener title a fresh tab carries', async () => {
  const reader = register()
  await expect(reader.open(SESSION, ATTACHMENT, 'sidebar', SIGNAL)).resolves.toBe(true)
  expect(chip(reader, ADDRESS, { title: ATTACHMENT.title })).toBe(ATTACHMENT.title)
  reader.dispose()
})

it('shows the host-persisted title for a restored tab whose navigation params are gone', async () => {
  const reader = register()
  await expect(reader.open(SESSION, ATTACHMENT, 'sidebar', SIGNAL)).resolves.toBe(true)
  expect(chip(reader, ADDRESS, undefined, ATTACHMENT.title)).toBe(ATTACHMENT.title)
  reader.dispose()
})

it('uses the host title before the localized fallback', () => {
  const reader = register()
  expect(chip(reader, OTHER, undefined, 'Host title')).toBe('Host title')
  expect(chip(reader, OTHER, undefined)).toBe('title')
  reader.dispose()
})

it('captures the remembered name in the tab record the host persists', async () => {
  const reader = register()
  await expect(reader.open(SESSION, ATTACHMENT, 'sidebar', SIGNAL)).resolves.toBe(true)
  const definition = reader.registerTab.mock.calls[0]?.[0] as { title: (address: string) => string }
  expect(definition.title(ADDRESS)).toBe(ATTACHMENT.title)
  reader.dispose()
})
