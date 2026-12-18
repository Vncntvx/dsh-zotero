// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { ReaderTab, type ReaderTabFace } from '../../../src/client/reader/ReaderTab.tsx'
import { readerZh } from '../../../src/client/reader/locales.ts'
import { pdfRuntime, propsOf, t } from './support/reader-tab.ts'

// jsdom drops the reflected `inert` property; restore browser semantics so
// imperative writes and React attributes are observable the same way.
if (!('inert' in HTMLElement.prototype)) {
  Object.defineProperty(HTMLElement.prototype, 'inert', {
    configurable: true,
    get(this: HTMLElement) {
      return this.hasAttribute('inert')
    },
    set(this: HTMLElement, value: boolean) {
      if (value) this.setAttribute('inert', '')
      else this.removeAttribute('inert')
    },
  })
}

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

function narrowReader() {
  vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(520)
  const observers: (() => void)[] = []
  vi.stubGlobal(
    'ResizeObserver',
    class {
      constructor(callback: () => void) {
        observers.push(callback)
      }
      observe = vi.fn()
      disconnect = vi.fn()
    },
  )
  return observers
}

it('closes a panel drawer from its own button and returns focus to the toolbar trigger', async () => {
  narrowReader()
  render(<ReaderTab {...propsOf()} />)

  const outline = await screen.findByRole('button', { name: readerZh.outline })
  fireEvent.click(outline)
  const close = screen.getByRole('button', {
    name: t('closePanel', { panel: readerZh.outline }),
  })
  expect(document.activeElement).toBe(close)

  fireEvent.click(close)
  expect(outline.getAttribute('aria-expanded')).toBe('false')
  await waitFor(() => expect(document.activeElement).toBe(outline))
})

it('closes an open drawer with Escape and keeps the page focusable', async () => {
  narrowReader()
  render(<ReaderTab {...propsOf({ details: () => new Promise(() => {}) })} />)

  const reader = await screen.findByRole('region', { name: readerZh.title })
  const outline = screen.getByRole('button', { name: readerZh.outline })
  fireEvent.click(outline)
  expect(outline.getAttribute('aria-expanded')).toBe('true')

  fireEvent.keyDown(reader, { key: 'Escape' })
  expect(outline.getAttribute('aria-expanded')).toBe('false')
  await waitFor(() => expect(document.activeElement).toBe(outline))

  const details = screen.getByRole('button', { name: readerZh.details })
  fireEvent.click(details)
  expect(details.getAttribute('aria-expanded')).toBe('true')
  fireEvent.keyDown(reader, { key: 'Escape' })
  expect(details.getAttribute('aria-expanded')).toBe('false')
})

it('closes an open drawer before opening region capture, marks the background inert while open, and restores it on close', async () => {
  narrowReader()
  const runtime = pdfRuntime()
  const view = render(<ReaderTab {...propsOf({ load: async () => runtime })} />)

  const outline = await screen.findByRole('button', { name: readerZh.outline })
  fireEvent.click(outline)
  const capture = screen.getByRole('button', { name: readerZh.capture })
  fireEvent.click(capture)
  expect(outline.getAttribute('aria-expanded')).toBe('false')

  const dialog = screen.getByRole('dialog', { name: readerZh.capture })
  const pageArea = dialog.parentElement!
  const [surface, floatbar] = Array.from(pageArea.children)
  // jsdom lacks the reflected `inert` property, so imperative writes and React
  // attributes both count as the surface being inert.
  const isInert = (element: Element | null | undefined) =>
    Boolean(element?.hasAttribute('inert') || (element as HTMLElement | null)?.inert)
  expect(isInert(surface)).toBe(true)
  expect(isInert(floatbar)).toBe(true)
  expect(outline.closest('[inert]')).toBeTruthy()

  fireEvent.click(within(dialog).getByRole('button', { name: readerZh.closeCapture }))
  await waitFor(() => expect(document.activeElement).toBe(capture))
  expect(screen.queryByRole('dialog', { name: readerZh.capture })).toBeNull()
  expect(isInert(surface)).toBe(false)
  expect(isInert(floatbar)).toBe(false)
  expect(outline.closest('[inert]')).toBeNull()

  // A reopened capture starts from the restored background, not stale inert state.
  fireEvent.click(capture)
  const reopened = screen.getByRole('dialog', { name: readerZh.capture })
  expect(isInert(surface)).toBe(true)
  fireEvent.keyDown(reopened, { key: 'Escape' })
  await waitFor(() => expect(screen.queryByRole('dialog', { name: readerZh.capture })).toBeNull())
  expect(isInert(surface)).toBe(false)
  expect(isInert(floatbar)).toBe(false)
  expect(outline.closest('[inert]')).toBeNull()
  view.unmount()
})

it('reports find results and closes compact search without reopening the toolbar', async () => {
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe = vi.fn()
      disconnect = vi.fn()
    },
  )
  const runtime = pdfRuntime()
  render(<ReaderTab {...propsOf({ load: async () => runtime })} />)

  const reader = await screen.findByRole('region', { name: readerZh.title })
  await act(async () => {})
  fireEvent.keyDown(reader, { key: 'f', ctrlKey: true })
  const search = screen.getByRole('searchbox', { name: readerZh.find })
  fireEvent.submit(search.closest('form')!)
  expect(runtime.controls.find).not.toHaveBeenCalled()
  fireEvent.change(search, { target: { value: 'effect' } })
  fireEvent.submit(search.closest('form')!)

  const status = runtime.mountPdf.mock.lastCall?.[5]?.onFindStatus
  act(() => status?.({ state: 'found', current: 2, total: 3 }))
  expect(screen.getByRole('status').textContent).toBe(t('findResults', { current: 2, total: 3 }))

  fireEvent.click(screen.getByRole('button', { name: readerZh.closeSearch }))
  expect(screen.queryByRole('searchbox')).toBeNull()
  expect(runtime.controls.closeFind).toHaveBeenCalledOnce()
})

it('labels every native annotation type and filters the list by type and color', async () => {
  const rows = [
    { ref: 'a', type: 'highlight', color: '#FFD400', text: 'Highlight mark' },
    { ref: 'b', type: 'underline', color: '#a5d8ff', text: 'Underline mark' },
    { ref: 'c', type: 'note', color: '#a5d8ff', text: 'Note mark' },
    { ref: 'd', type: 'image', color: '#a5d8ff', text: 'Image mark' },
    { ref: 'e', type: 'text', color: '#a5d8ff', text: 'Text mark' },
    { ref: 'f', type: 'ink', color: '#a5d8ff', text: 'Ink mark' },
    { ref: 'g', type: 'sticky', color: '#a5d8ff', text: 'Other mark' },
  ]
  const annotations = vi.fn<ReaderTabFace['annotations']>().mockResolvedValue({
    items: rows,
    total: rows.length,
    returned: rows.length,
    offset: 0,
    limit: 50,
    userWriteEnabled: false,
  })
  render(<ReaderTab {...propsOf({ annotations })} />)

  fireEvent.click(await screen.findByRole('button', { name: readerZh.annotations }))
  const panel = within(screen.getByRole('complementary', { name: readerZh.annotations }))
  await panel.findByText('Highlight mark')
  for (const label of [
    readerZh.highlight,
    readerZh.underline,
    readerZh.annotationNoteType,
    readerZh.annotationImageType,
    readerZh.annotationTextType,
    readerZh.annotationInkType,
    readerZh.annotationOtherType,
  ])
    expect(panel.getByRole('button', { name: label })).toBeTruthy()

  fireEvent.click(panel.getByRole('button', { name: readerZh.annotationNoteType }))
  expect(panel.getByText('Note mark')).toBeTruthy()
  expect(panel.queryByText('Highlight mark')).toBeNull()

  fireEvent.click(panel.getByRole('button', { name: readerZh.allTypes }))
  fireEvent.click(panel.getByRole('button', { name: t('filterColorValue', { color: '#a5d8ff' }) }))
  expect(panel.getByText('Underline mark')).toBeTruthy()
  expect(panel.queryByText('Highlight mark')).toBeNull()
  fireEvent.click(panel.getByRole('button', { name: readerZh.allColors }))
  fireEvent.click(panel.getByRole('button', { name: t('filterColorValue', { color: '#ffd400' }) }))
  expect(panel.getByText('Highlight mark')).toBeTruthy()
  expect(panel.queryByText('Underline mark')).toBeNull()
})
