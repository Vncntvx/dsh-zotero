// @vitest-environment jsdom
import { expect, it, vi } from 'vitest'
import { host, lifetime, pdf, revoke, sawPage, terminate } from './support/pdf-runtime.ts'
import { mountPdf } from '../../../src/client/reader/pdf-runtime.ts'
import type { PdfFile } from '../../../src/client/reader/pdf-file.ts'
import { deferred } from '../../helpers/sync.ts'

const fingerprint = `sha256:${'a'.repeat(64)}`

function file(digest: PdfFile['digest']): PdfFile {
  return {
    identity: { absolutePath: '/library/paper.pdf', version: 'v1' },
    initialData: new Uint8Array([1, 2]),
    length: 4,
    read: vi.fn(async () => new Uint8Array([3, 4])),
    digest,
  }
}

it('renders and accepts navigation while the digest is pending, then reports the verified version', async () => {
  const completion = deferred<string>()
  const input = file(() => completion.promise)
  const restore = vi.fn()
  const controls = await mountPdf(host, input, lifetime.signal, sawPage, {
    restore,
    onPosition: vi.fn(),
  })
  try {
    await vi.waitFor(() =>
      expect(sawPage).toHaveBeenCalledWith(
        expect.objectContaining({ page: 1, fingerprint: undefined }),
      ),
    )
    expect(restore).not.toHaveBeenCalled()
    const { range, ...options } = pdf.load.mock.lastCall![0]
    expect(options).toMatchObject({ disableAutoFetch: true, disableStream: true })
    expect(range).toMatchObject({ length: 4, initialData: input.initialData })
    range.requestDataRange(2, 4)
    await vi.waitFor(() => expect(pdf.onDataRange).toHaveBeenCalledWith(2, new Uint8Array([3, 4])))
    controls.goTo(2)
    completion.resolve(fingerprint)
    await vi.waitFor(() =>
      expect(sawPage).toHaveBeenLastCalledWith(expect.objectContaining({ page: 2, fingerprint })),
    )
    expect(restore).toHaveBeenCalledExactlyOnceWith(fingerprint, true)
  } finally {
    completion.resolve(fingerprint)
    await controls.dispose()
  }
  expect(revoke).toHaveBeenCalledOnce()
  expect(terminate).toHaveBeenCalledOnce()
})

it('cancels the digest and an active range when the mounted viewer closes', async () => {
  const pending = () =>
    vi.fn(
      (signal: AbortSignal) =>
        new Promise<never>((_, reject) => {
          signal.addEventListener('abort', () => reject(signal.reason), { once: true })
        }),
    )
  const digest = pending()
  const read = pending()
  const controls = await mountPdf(
    host,
    { ...file(digest), read: (_begin, _end, signal) => read(signal) },
    lifetime.signal,
    sawPage,
  )
  pdf.load.mock.lastCall![0].range.requestDataRange(2, 4)
  await controls.dispose()
  expect(digest.mock.lastCall?.[0].aborted).toBe(true)
  expect(read.mock.lastCall?.[0].aborted).toBe(true)
  expect(pdf.destroy).toHaveBeenCalledOnce()
  expect(pdf.destroyBridge).toHaveBeenCalledOnce()
  expect(terminate).toHaveBeenCalledOnce()
  expect(host.shadowRoot?.querySelector('.pdfViewer')).toBeNull()
})

it('publishes the verified fingerprint and position when the reader navigates during page restoration', async () => {
  const digest = deferred<string>()
  const restoring = deferred<Awaited<ReturnType<typeof pdf.page>>>()
  pdf.unloadedPages.add(1)
  pdf.page.mockImplementationOnce(() => restoring.promise)
  const restore = vi.fn(() => ({
    pageIndex: 1,
    pageOffset: 0.5,
    zoom: 2,
    fitMode: 'free' as const,
    rotation: 0 as const,
  }))
  const onPosition = vi.fn()
  const controls = await mountPdf(
    host,
    file(() => digest.promise),
    lifetime.signal,
    sawPage,
    {
      restore,
      onPosition,
    },
  )
  try {
    digest.resolve(fingerprint)
    await vi.waitFor(() => expect(pdf.page).toHaveBeenCalledWith(2))
    expect(restore).toHaveBeenCalledExactlyOnceWith(fingerprint, false)
    controls.goTo(1)
    restoring.resolve(await pdf.page(2))
    await vi.waitFor(() => {
      expect(sawPage).toHaveBeenLastCalledWith(expect.objectContaining({ page: 1, fingerprint }))
      expect(onPosition).toHaveBeenLastCalledWith(
        expect.objectContaining({ pageIndex: 0, fitMode: 'width' }),
      )
    })
    controls.goTo(2)
    expect(onPosition).toHaveBeenLastCalledWith(expect.objectContaining({ pageIndex: 1 }))
  } finally {
    await controls.dispose()
  }
})

it('fails a mounted viewer when a later range identifies a changed file', async () => {
  const completion = deferred<string>()
  const failed = vi.fn()
  const reason = new Error('PDF version changed between pages')
  const digest = vi.fn(() => completion.promise)
  const read = vi.fn().mockRejectedValue(reason)
  const controls = await mountPdf(
    host,
    { ...file(digest), read },
    lifetime.signal,
    sawPage,
    undefined,
    { onFailure: failed },
  )
  try {
    pdf.load.mock.lastCall![0].range.requestDataRange(2, 4)
    await vi.waitFor(() => expect(failed).toHaveBeenCalledExactlyOnceWith(reason))
    expect(pdf.onDataRange).not.toHaveBeenCalled()
    expect(digest).toHaveBeenCalledWith(expect.objectContaining({ aborted: true }))
  } finally {
    completion.resolve(fingerprint)
    await controls.dispose()
  }
  expect(terminate).toHaveBeenCalledOnce()
})

it.each([
  { result: '', message: 'fingerprint is invalid' },
  {
    result: Object.assign(new Error('File changed on the host'), {
      code: 'zotero/file-unreadable',
    }),
    message: 'File changed on the host',
  },
])(
  'tears down the viewer when the digest cannot attest the document',
  async ({ result, message }) => {
    const completion = deferred<string>()
    const failed = vi.fn()
    const controls = await mountPdf(
      host,
      file(() => completion.promise),
      lifetime.signal,
      sawPage,
      undefined,
      {
        onFailure: failed,
      },
    )
    if (result instanceof Error) completion.reject(result)
    else completion.resolve(result)
    await vi.waitFor(() =>
      expect(failed).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining({ message: expect.stringContaining(message) }),
      ),
    )
    await controls.dispose()
    expect(sawPage.mock.calls.every(([view]) => view.fingerprint === undefined)).toBe(true)
    expect(host.shadowRoot?.querySelector('.pdfViewer')).toBeNull()
    expect(terminate).toHaveBeenCalledOnce()
  },
)

it('keeps rendered pages available when fingerprint infrastructure fails transiently', async () => {
  const completion = deferred<string>()
  const failed = vi.fn()
  const controls = await mountPdf(
    host,
    file(() => completion.promise),
    lifetime.signal,
    sawPage,
    undefined,
    { onFailure: failed },
  )
  completion.reject(new Error('Digest worker unavailable'))
  await Promise.resolve()
  await Promise.resolve()
  expect(failed).not.toHaveBeenCalled()
  expect(host.shadowRoot?.querySelector('.pdfViewer')).not.toBeNull()
  await controls.dispose()
})
