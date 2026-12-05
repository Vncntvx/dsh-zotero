// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { ReaderCapture } from '../../../src/client/reader/ReaderCapture.tsx'
import type { PdfCapture } from '../../../src/client/reader/pdf-capture.ts'
import { readerEn } from '../../../src/client/reader/locales.ts'
import { deferred } from '../../helpers/sync.ts'
import { makeTranslate } from '../helpers/mock-translate.ts'

afterEach(() => cleanup())

it('toggles source attribution and disables the Pill while capture is pending', async () => {
  const source = {
    attachmentRef: 'zotero://user/0/attachment/ABCDEFGH',
    instanceId: 'capture-fixture',
    itemRef: 'zotero://user/0/item/ABCDEFGH',
    libraryRef: 'zotero://user/0/',
    fingerprint: 'reader-fixture',
    title: 'Study PDF',
  }
  const captureResult: PdfCapture = {
    png: new Blob(['image'], { type: 'image/png' }),
    width: 100,
    height: 80,
    regions: [{ pageIndex: 0, pageLabel: '1', rects: [{ x: 1, y: 2, width: 3, height: 4 }] }],
    text: 'Selected passage',
    textIncomplete: false,
  }
  const pending = deferred<PdfCapture>()
  const capture = vi.fn().mockReturnValue(pending.promise)
  const view = render(
    <ReaderCapture
      t={makeTranslate(readerEn)}
      source={source}
      tabSignal={new AbortController().signal}
      capture={capture}
      onClose={vi.fn()}
    />,
  )
  const overlay = screen.getByRole('dialog', { name: readerEn.capture }).firstElementChild!
  vi.spyOn(overlay, 'getBoundingClientRect').mockReturnValue(new DOMRect(10, 20, 100, 80))
  Object.defineProperty(overlay, 'setPointerCapture', { value: vi.fn() })
  const includeSource = screen.getByRole('button', { name: readerEn.captureIncludeSource })
  expect(includeSource.getAttribute('aria-pressed')).toBe('false')
  fireEvent.click(includeSource)
  expect(includeSource.getAttribute('aria-pressed')).toBe('true')
  fireEvent.pointerDown(overlay, {
    pointerId: 4,
    isPrimary: true,
    button: 0,
    clientX: 100,
    clientY: 80,
  })
  fireEvent.pointerUp(overlay, { pointerId: 4, clientX: 0, clientY: 40 })
  expect(capture).toHaveBeenCalledExactlyOnceWith(
    { x: 10, y: 40, width: 90, height: 40 },
    expect.any(AbortSignal),
    source.title,
    undefined,
  )
  expect(includeSource.matches(':disabled')).toBe(true)
  view.unmount()
  await act(async () => pending.resolve(captureResult))
})
