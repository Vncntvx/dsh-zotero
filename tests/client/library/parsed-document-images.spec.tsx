// @vitest-environment jsdom
import { parseReceipt } from '../enrichment/support/parse-ports.ts'
import { RemoteError } from '@deepseek-ai/dsh-typert-protocol'
/** One generation owns all its figure bytes and Blob URLs. */
import { act, cleanup, fireEvent, screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { documentRead, parsedRuntime, type ArtifactAnswer } from './support/parsed-document.tsx'
import { deferred } from '../../helpers/sync.ts'
import { mockT } from '../helpers/mock-translate.ts'

const owned: Awaited<ReturnType<typeof parsedRuntime>>[] = []
afterEach(async () => {
  cleanup()
  for (const runtime of owned.splice(0)) await runtime.dispose()
  vi.restoreAllMocks()
})
const image = (name: string, value: number) => ({
  name,
  mediaType: 'image/png' as const,
  bytes: 4,
  base64: btoa(String.fromCharCode(137, 80, 78, value)),
})
const tick = async () => {
  await act(async () => {})
}

describe('prepared parsed figures', () => {
  it('keeps probing after a revision subscriber throws', async () => {
    const runtime = await parsedRuntime(documentRead('# Safe subscribers'))
    owned.push(runtime)
    const diagnostic = vi.spyOn(console, 'error').mockImplementation(() => {})
    const observer = vi.fn()
    const first = runtime.documents.probeRevision.subscribe(() => {
      throw new Error('broken observer')
    })
    const second = runtime.documents.probeRevision.subscribe(observer)
    try {
      runtime.documents.committed(
        'parsed-session',
        { kind: 'attachment', ref: 'zotero://user/0/attachment/ABCD1234' },
        parseReceipt(),
      )
      runtime.documents.committed(
        'parsed-session',
        { kind: 'attachment', ref: 'zotero://user/0/attachment/ABCD1234' },
        parseReceipt(),
      )
      expect(observer).toHaveBeenCalledTimes(2)
      expect(runtime.documents.probeRevision.getSnapshot()).toBe(2)
      expect(diagnostic).toHaveBeenCalledTimes(2)
    } finally {
      first()
      second()
    }
  })
  it('renders remote figures as user-opened links without creating remote image elements', async () => {
    const runtime = await parsedRuntime(
      documentRead(
        '# Remote figures\n\n![tracking](https://example.org/track.png)\n\n![loopback](http://127.0.0.1:23119/api/items)\n\n![reference][ref]\n\n[ref]: https://example.org/ref.png',
      ),
    )
    owned.push(runtime)
    runtime.mount()
    await tick()
    expect(screen.queryAllByRole('img')).toHaveLength(0)
    expect(screen.getByRole('link', { name: 'tracking' }).getAttribute('href')).toBe(
      'https://example.org/track.png',
    )
    expect(screen.getByRole('link', { name: 'reference' }).getAttribute('href')).toBe(
      'https://example.org/ref.png',
    )
  })
  it('publishes the text while the browser is still decoding a figure', async () => {
    const BrowserImage = globalThis.Image
    let figure: { src: string; onload: (() => void) | null }
    vi.stubGlobal(
      'Image',
      class {
        src = ''
        onload = null
        onerror = null
        constructor() {
          figure = this
        }
      },
    )
    vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:decoded')
    vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {})
    try {
      const runtime = await parsedRuntime(
        documentRead('# Decoded\n\n![figure](images/figure.png)', {
          images: [image('images/figure.png', 1)],
        }),
        { decode: undefined },
      )
      owned.push(runtime)
      runtime.mount()
      await tick()
      expect(figure!.src).toBe('blob:decoded')
      expect(screen.queryByRole('img')).toBeNull()
      expect(screen.getByRole('heading', { name: 'Decoded', level: 1 })).toBeDefined()
      await act(async () => {
        figure!.onload!()
      })
      expect(screen.getByRole('heading', { name: 'Decoded', level: 1 })).toBeDefined()
      expect(screen.getByRole('img').getAttribute('src')).toBe('blob:decoded')
    } finally {
      vi.stubGlobal('Image', BrowserImage)
    }
  })

  it('replaces same-name images when a new document generation arrives', async () => {
    const red = image('images/figure.png', 1)
    const blue = image('images/figure.png', 2)
    const first = documentRead('# Generation1\n\n![figure](images/figure.png)', { images: [red] })
    const pending = deferred<ArtifactAnswer>()
    const answer = await first({
      sessionId: 'parsed-session',
      op: 'image',
      lease: '11111111-1111-4111-8111-111111111111',
      name: red.name,
    })
    first.mockImplementationOnce(
      async (request) =>
        await documentRead('# Generation1\n\n![figure](images/figure.png)', { images: [red] })(
          request,
        ),
    )
    first.mockImplementationOnce(async () => await pending.promise)
    const created = vi
      .spyOn(URL, 'createObjectURL')
      .mockReturnValueOnce('blob:red')
      .mockReturnValueOnce('blob:blue')
    const revoked = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {})
    const runtime = await parsedRuntime(first)
    owned.push(runtime)
    runtime.mount()
    await tick()
    expect(screen.queryByRole('img')).toBeNull()
    expect(screen.getByRole('heading', { name: 'Generation1', level: 1 })).toBeDefined()
    pending.resolve(answer)
    await tick()
    expect(screen.getByRole('img').getAttribute('src')).toBe('blob:red')
    first.mockImplementation(
      documentRead('# Generation2\n\n![figure](images/figure.png)', {
        images: [blue],
        artifactId: 'd'.repeat(64),
      }),
    )
    fireEvent.click(
      within(screen.getByRole('region', { name: 'Paper' })).getByRole('button', {
        name: mockT('parsedReload'),
      }),
    )
    await tick()
    expect(screen.getByRole('heading', { name: 'Generation2', level: 1 })).toBeDefined()
    expect(screen.getByRole('img').getAttribute('src')).toBe('blob:blue')
    expect(created).toHaveBeenCalledTimes(2)
    expect(revoked).toHaveBeenCalledWith('blob:red')
    await runtime.dispose()
    expect(revoked).toHaveBeenCalledWith('blob:blue')
  })

  it('does not silently omit figures beyond the old 64-image cap', async () => {
    const images = Array.from({ length: 70 }, (_, index) => image(`images/f${index}.png`, index))
    const text = images.map((image) => `![figure](${image.name})`).join('\n\n')
    const read = documentRead(text, { images })
    vi.spyOn(URL, 'createObjectURL').mockImplementation(() => `blob:${Math.random()}`)
    vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {})
    const runtime = await parsedRuntime(read)
    owned.push(runtime)
    runtime.mount()
    await tick()
    expect(read.mock.calls.filter(([request]) => request.op === 'image')).toHaveLength(70)
    expect(screen.getAllByRole('img')).toHaveLength(70)
  })

  it('keeps text and sibling figures after a declared figure fails and retries on refresh', async () => {
    const images = [image('images/one.png', 1), image('images/two.png', 2)]
    const base = documentRead(
      '# Verified text\n\n![one](images/one.png)\n\n![two](images/two.png)',
      { images },
    )
    const read = vi.fn<import('../../../src/client/parsed-documents.ts').ParsedArtifactRead>(
      async (request, signal) => {
        if (request.op === 'image' && request.name === 'images/two.png')
          return {
            ok: false,
            error: new RemoteError('zotero/enrichment', 'Figure unavailable', {
              code: 'ZOTERO_ENRICHMENT_TASK_FAILED',
            }),
          }
        return await base(request, signal)
      },
    )
    let next = 0
    vi.spyOn(URL, 'createObjectURL').mockImplementation(() => `blob:figure-${++next}`)
    const revoked = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {})
    const runtime = await parsedRuntime(read)
    owned.push(runtime)
    runtime.mount()
    await tick()
    expect(screen.getByRole('heading', { name: 'Verified text' })).toBeTruthy()
    expect(screen.getAllByRole('img')).toHaveLength(1)
    expect(screen.getByRole('alert').textContent).toContain('images/two.png')
    expect(revoked).not.toHaveBeenCalled()
    read.mockImplementation(base)
    fireEvent.click(
      within(screen.getByRole('alert')).getByRole('button', { name: mockT('parsedReload') }),
    )
    await tick()
    expect(screen.getAllByRole('img')).toHaveLength(2)
    expect(revoked).toHaveBeenCalledWith('blob:figure-1')
  })
})
