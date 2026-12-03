// @vitest-environment jsdom
import { expect, it, vi } from 'vitest'
import { bytes, host, lifetime, pdf, sawPage } from './support/pdf-runtime.ts'
import { mountPdf } from '../../../src/client/reader/pdf-runtime.ts'

it('measures every page and refits when pdf.js reports the page set loaded', async () => {
  const controls = await mountPdf(host, bytes, lifetime.signal, sawPage)
  const raf = vi.spyOn(window, 'requestAnimationFrame')
  pdf.bus!.dispatch('pagesloaded')
  await vi.waitFor(() => expect(raf).toHaveBeenCalled())
  raf.mockRestore()
  await controls.dispose()
})

it('keeps the saved page usable when its page object cannot be materialized', async () => {
  vi.stubGlobal('crypto', {})
  pdf.unloadedPages.add(1)
  pdf.page.mockRejectedValueOnce(new Error('page unavailable'))
  const controls = await mountPdf(host, bytes, lifetime.signal, sawPage, {
    restore: () => ({ pageIndex: 1, pageOffset: 0, fitMode: 'free', zoom: 1, rotation: 0 }),
    onPosition: vi.fn(),
  })
  expect(pdf.page).toHaveBeenCalledWith(2)
  expect(host.shadowRoot?.querySelector('.pdfViewer')?.parentElement?.scrollTop).toBe(0)
  await controls.dispose()
})
