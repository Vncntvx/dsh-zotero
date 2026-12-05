// @vitest-environment jsdom
import { expect, it, vi } from 'vitest'
import { bytes, host, lifetime, pdf, sawPage } from './support/pdf-runtime.ts'
import { mountPdf } from '../../../src/client/reader/pdf-runtime.ts'
import { deferred } from '../../helpers/sync.ts'

const annotation = {
  ref: 'later-highlight',
  type: 'highlight',
  text: 'Later passage',
  position: { pageIndex: 1, rects: [{ x: 16, y: 40, width: 32, height: 20 }] },
}

it('reveals the annotation after loading its page and preserves the scroll position if it is already visible', async () => {
  const controls = await mountPdf(host, bytes, lifetime.signal, sawPage)
  const pane = host.shadowRoot!.querySelector('.pdfViewer')!.parentElement!
  pane.getBoundingClientRect = () => new DOMRect(0, 0, 300, 240)
  const bounds = vi
    .spyOn(HTMLElement.prototype, 'getBoundingClientRect')
    .mockImplementation(function (this: HTMLElement) {
      return this.dataset.annotation === annotation.ref
        ? new DOMRect(500 - pane.scrollLeft, 850 - pane.scrollTop, 60, 20)
        : new DOMRect()
    })
  try {
    pdf.unloadedPages.add(1)
    controls.setAnnotations([annotation])
    controls.setSelectedAnnotation(annotation.ref)
    await controls.revealAnnotation('missing')
    expect(sawPage.mock.lastCall?.[0].page).toBe(1)
    await controls.revealAnnotation(annotation.ref)
    expect(pdf.page).toHaveBeenCalledWith(2)
    expect(sawPage.mock.lastCall?.[0].page).toBe(2)
    expect(
      host
        .shadowRoot!.querySelector('.page[data-page-number="2"] .zoteroAnnotationSelected')
        ?.getAttribute('data-annotation'),
    ).toBe(annotation.ref)
    expect([pane.scrollLeft, pane.scrollTop]).toEqual([400, 770])
    await controls.revealAnnotation(annotation.ref)
    expect([pane.scrollLeft, pane.scrollTop]).toEqual([400, 770])
  } finally {
    bounds.mockRestore()
    await controls.dispose()
  }
})

it('does not jump to a sidebar annotation after a newer PDF navigation', async () => {
  const controls = await mountPdf(host, bytes, lifetime.signal, sawPage)
  pdf.unloadedPages.add(1)
  controls.setAnnotations([annotation])
  const page = deferred<unknown>()
  pdf.page.mockReturnValueOnce(page.promise)
  const locating = controls.revealAnnotation(annotation.ref)
  expect(pdf.page).toHaveBeenCalledWith(2)
  controls.goTo(1)
  page.resolve({})
  await locating
  expect(sawPage.mock.lastCall?.[0].page).toBe(1)
  await controls.dispose()
})
