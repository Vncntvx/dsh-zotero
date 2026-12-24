// @vitest-environment jsdom
import { act, cleanup, render, screen } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { ReaderTab, type ReaderTabFace } from '../../../src/client/reader/ReaderTab.tsx'
import { readerAddress } from '../../../src/client/reader/address.ts'
import { readerZh } from '../../../src/client/reader/locales.ts'
import type { PdfSelection } from '../../../src/client/reader/pdf-runtime.ts'
import { menuService, openSelectionMenu, selectionActions } from './support/reader-menu.ts'
import {
  pdfRuntime,
  propsOf,
  REF,
  selection,
  SESSION,
  writableAnnotations,
} from './support/reader-tab.ts'

afterEach(() => cleanup())

async function openSelection(ref: string, excerpt: PdfSelection = selection) {
  const runtime = pdfRuntime(excerpt)
  const menu = menuService()
  const annotations = vi.fn<ReaderTabFace['annotations']>().mockResolvedValue(writableAnnotations)
  const createAnnotations = vi.fn<ReaderTabFace['createAnnotations']>()
  const props = propsOf(
    { annotations, createAnnotations, load: async () => runtime, contextMenus: menu.contextMenus },
    readerAddress(SESSION, ref),
  )
  await act(async () => render(<ReaderTab {...props} />))
  await act(async () => {})
  return { menu, runtime, createAnnotations }
}

it('explains when a selection cannot carry an annotation', async () => {
  const { menu, runtime } = await openSelection(REF, { ...selection, canAnnotate: false })
  openSelectionMenu(runtime)
  const actions = selectionActions(menu)
  expect(actions.some(({ id }) => id === 'highlight')).toBe(false)
  const unavailable = actions.find(({ id }) => id === 'annotationUnavailable')!
  expect(unavailable.disabled).toBe(true)
  expect(unavailable.label).toBe(readerZh.selectionAnnotationUnavailable)
})

it('does not create annotation drafts from a group-library selection', async () => {
  const groupRef = 'zotero://group/42/attachment/ABCD1234'
  const { menu, runtime, createAnnotations } = await openSelection(groupRef)
  openSelectionMenu(runtime)
  const actions = selectionActions(menu)
  expect(actions.some(({ id }) => id === 'highlight' || id === 'underline')).toBe(false)
  expect(screen.queryByRole('form', { name: readerZh.addHighlight })).toBeNull()
  expect(createAnnotations).not.toHaveBeenCalled()
})
