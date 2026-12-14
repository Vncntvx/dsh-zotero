import { expect, it, vi } from 'vitest'
import { extractPdfText } from '../../src/scholarly/fulltext/markup.ts'

const { destroy, extractText } = vi.hoisted(() => ({
  destroy: vi.fn(),
  extractText: vi.fn(async () => ({ text: [' First page ', ' Second page '] })),
}))

vi.mock('unpdf', () => ({
  extractText,
  getDocumentProxy: vi.fn(async () => ({ loadingTask: { destroy } })),
}))

it('preserves page order and body text from multi-page PDFs, then destroys the loading task', async () => {
  await expect(extractPdfText(new Uint8Array([1]))).resolves.toBe(
    '[page 1]\nFirst page\n\n[page 2]\nSecond page',
  )
  expect(destroy).toHaveBeenCalledOnce()
  expect(extractText).toHaveBeenCalledWith(expect.any(Object), { mergePages: false })
})
