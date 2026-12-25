// @vitest-environment jsdom
import { act, cleanup, render, screen } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { createElement } from 'react'
import { en, zh } from '../../../src/client/locales.ts'
import { makeTranslate } from '../helpers/mock-translate.ts'
import { deferred } from '../../helpers/sync.ts'

vi.mock('../../../src/client/components/library/load-library-write-ui.ts', () => ({
  loadLibraryWriteUi: vi.fn(),
}))
vi.mock('../../../src/client/components/library/load-library-panel.ts', () => ({
  loadLibraryPanel: vi.fn(),
}))

import { loadLibraryWriteUi } from '../../../src/client/components/library/load-library-write-ui.ts'
import { loadLibraryPanel } from '../../../src/client/components/library/load-library-panel.ts'
import { LibraryPanelLoader } from '../../../src/client/components/library/LibraryPanelLoader.tsx'
import { LibraryRestoreActionLoader } from '../../../src/client/components/library/LibraryWriteUiLoader.tsx'

afterEach(cleanup)

it('loads the deferred panel and recovery action from its client chunk', async () => {
  const marker = (name: string) => () => createElement('div', { 'data-loaded': name })
  vi.mocked(loadLibraryWriteUi).mockResolvedValue({
    LibraryRestoreAction: marker('restore'),
  } as never)
  vi.mocked(loadLibraryPanel).mockResolvedValue({
    ZoteroLibraryPanel: marker('panel'),
  } as never)
  const t = makeTranslate(en)
  const noop = vi.fn(async () => ({
    ok: true as const,
    value: { kind: 'applied' as const, message: 'ok' },
  }))
  render(
    <>
      {createElement(LibraryPanelLoader, { t } as never)}
      {createElement(LibraryRestoreActionLoader, {
        t,
        ref: 'ref',
        restore: noop,
        refresh: vi.fn(),
        report: vi.fn(),
      } as never)}
    </>,
  )
  await act(async () => {})
  for (const name of ['panel', 'restore'])
    expect(document.querySelector(`[data-loaded="${name}"]`)).toBeTruthy()
  expect(screen.queryByRole('status')).toBeNull()
})

it('shows a persistent localized load failure for the library panel chunk', async () => {
  vi.mocked(loadLibraryPanel).mockRejectedValueOnce(new Error('chunk unavailable'))
  const view = render(createElement(LibraryPanelLoader, { t: makeTranslate(en) } as never))
  await act(async () => {})
  expect(screen.getByRole('alert').textContent).toContain(
    'The library panel module could not be loaded.',
  )
  view.unmount()
  vi.mocked(loadLibraryPanel).mockRejectedValueOnce(new Error('chunk unavailable'))
  render(createElement(LibraryPanelLoader, { t: makeTranslate(zh) } as never))
  await act(async () => {})
  expect(screen.getByRole('alert').textContent).toContain('文献面板模块未能加载')
  expect(screen.getByRole('alert').textContent).not.toContain('panel module failed to load')
})

it('settles the deferred recovery action when the shared chunk fails to load', async () => {
  vi.mocked(loadLibraryWriteUi).mockRejectedValue(new Error('chunk unavailable'))
  const t = makeTranslate(en)
  const noop = vi.fn(async () => ({
    ok: true as const,
    value: { kind: 'applied' as const, message: 'ok' },
  }))
  render(
    <>
      {createElement(LibraryRestoreActionLoader, {
        t,
        ref: 'ref',
        restore: noop,
        refresh: vi.fn(),
        report: vi.fn(),
      } as never)}
    </>,
  )
  await act(async () => {})

  expect(loadLibraryWriteUi).toHaveBeenCalledTimes(1)
  expect(screen.queryByRole('status')).toBeNull()
  expect(screen.queryByRole('alert')).toBeNull()
})

it('settles write controls when the loaded chunk omits their requested exports', async () => {
  vi.mocked(loadLibraryWriteUi).mockResolvedValue({} as never)
  const t = makeTranslate(en)
  const noop = vi.fn(async () => ({
    ok: true as const,
    value: { kind: 'applied' as const, message: 'ok' },
  }))
  render(
    <>
      {createElement(LibraryRestoreActionLoader, {
        t,
        ref: 'ref',
        restore: noop,
        refresh: vi.fn(),
        report: vi.fn(),
      } as never)}
    </>,
  )
  await act(async () => {})

  expect(loadLibraryWriteUi).toHaveBeenCalledTimes(1)
  expect(screen.queryByRole('status')).toBeNull()
  expect(screen.queryByRole('button')).toBeNull()
})

it('does not publish a deferred write chunk after the loader unmounts', async () => {
  const pending = deferred<NonNullable<Awaited<ReturnType<typeof loadLibraryWriteUi>>>>()
  vi.mocked(loadLibraryWriteUi).mockReturnValueOnce(pending.promise)
  const t = makeTranslate(en)
  const noop = vi.fn(async () => ({
    ok: true as const,
    value: { kind: 'applied' as const, message: 'ok' },
  }))
  const view = render(
    <>
      {createElement(LibraryRestoreActionLoader, {
        t,
        ref: 'ref',
        restore: noop,
        refresh: vi.fn(),
        report: vi.fn(),
      } as never)}
    </>,
  )

  view.unmount()
  pending.resolve({
    LibraryRestoreAction: () => null,
  } as never)
  await act(async () => pending.promise)

  expect(loadLibraryWriteUi).toHaveBeenCalledTimes(1)
})
