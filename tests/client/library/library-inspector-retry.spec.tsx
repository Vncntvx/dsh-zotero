// @vitest-environment jsdom
/** A failed detail load keeps a single failure notice and retry entry across manual retries. */
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { LibraryInspector } from '../../../src/client/components/library/LibraryInspector.tsx'
import type { LibraryItemState } from '../../../src/client/components/library/library-model.ts'
import { LibraryPreferencesContext } from '../../../src/client/library-preferences.tsx'
import { LIBRARY_DEFAULTS, LIBRARY_SECTIONS } from '../../../src/library-preferences.ts'
import { zh } from '../../../src/client/locales.ts'
import { ITEM_DETAIL } from '../helpers/library-panel-harness.tsx'
import { mockT } from '../helpers/mock-translate.ts'

afterEach(() => {
  cleanup()
  vi.useRealTimers()
})

function inspectorView(retry: () => void) {
  const props = {
    t: mockT,
    retry,
    pageChild: vi.fn(),
    childStates: {},
    retryChild: vi.fn(),
    inputActions: undefined,
    locale: { getSnapshot: () => ({ active: 'en' }) },
    openFile: undefined,
    resolveAttachment: undefined,
    openProtocol: vi.fn(async () => true),
  }
  return (inspector: LibraryItemState) => (
    <LibraryPreferencesContext.Provider
      value={{ preferences: { ...LIBRARY_DEFAULTS, detailExpandedSections: LIBRARY_SECTIONS } }}
    >
      <LibraryInspector {...props} inspector={inspector} />
    </LibraryPreferencesContext.Provider>
  )
}

it('keeps the failed detail notice through a manual retry and clears it on success', () => {
  const retry = vi.fn()
  const view = inspectorView(retry)
  const { rerender } = render(view({ phase: 'error', message: 'detail failed' }))
  const retryName = `${zh.libraryInspector}: ${zh.libraryRetry}`
  expect(screen.getAllByRole('alert')).toHaveLength(1)
  expect(screen.getByRole('alert').textContent).toContain(
    mockT('libraryErrorDetail', { message: zh.errorUnknown }),
  )
  fireEvent.click(screen.getByRole('button', { name: retryName }))
  expect(retry).toHaveBeenCalledTimes(1)

  rerender(view({ phase: 'loading' }))
  expect(screen.getByRole('alert').textContent).toContain(
    mockT('libraryErrorDetail', { message: zh.errorUnknown }),
  )
  const busy = screen.getByRole('button', { name: retryName }) as HTMLButtonElement
  expect(busy.disabled).toBe(true)
  expect(busy.getAttribute('aria-busy')).toBe('true')
  expect(screen.queryByText(zh.libraryLoading)).toBeNull()

  rerender(view({ phase: 'ready', detail: ITEM_DETAIL }))
  expect(screen.queryByRole('alert')).toBeNull()
  expect(screen.getByRole('heading', { name: ITEM_DETAIL.title })).toBeTruthy()
})

it('announces one failed manual detail retry without losing the persistent notice', async () => {
  vi.useFakeTimers()
  const view = inspectorView(vi.fn())
  const { rerender } = render(view({ phase: 'error', message: 'detail failed' }))
  fireEvent.click(
    screen.getByRole('button', { name: `${zh.libraryInspector}: ${zh.libraryRetry}` }),
  )
  rerender(view({ phase: 'loading' }))
  rerender(view({ phase: 'error', message: 'detail failed' }))
  await act(async () => {
    vi.advanceTimersByTime(400)
  })
  const alerts = screen.getAllByRole('alert')
  expect(alerts).toHaveLength(2)
  expect(
    alerts.every((alert) =>
      alert.textContent?.includes(mockT('libraryErrorDetail', { message: zh.errorUnknown })),
    ),
  ).toBe(true)
})
