// @vitest-environment jsdom
import { cleanup, render } from '@testing-library/react'
import { MarkdownText } from '@deepseek-ai/dsh-client-ui-primitives/client'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { remoteImageLinks } from '../../src/client/remote-image-links.ts'

const labels = {
  code: { copyLabel: 'Copy', copiedLabel: 'Copied' },
  footnotes: 'Footnotes',
}

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

function renderGated(markdown: string) {
  return render(<MarkdownText text={remoteImageLinks(markdown)} labels={labels} omitHtml />)
}

describe('remote image render gate', () => {
  it.each([
    '![x](https://tracker.example/a.png)',
    '$![x](https://tracker.example/a.png)$',
    '$![x](https://tracker.example/a?x=1&y=2)$',
    '$$\n![x](https://tracker.example/a?x=1&y=2)\n$$',
    '\\(![x](https://tracker.example/a?x=1&y=2)\\)',
    '\\[![x](https://tracker.example/a?x=1&y=2)\\]',
    '[![x](https://tracker.example/a.png)](https://target.example)',
  ])('never renders a remote image for %s', (markdown) => {
    const fetchSpy = vi.fn()
    const imageSpy = vi.fn()
    vi.stubGlobal('fetch', fetchSpy)
    vi.stubGlobal('Image', imageSpy)
    const { container } = renderGated(markdown)
    expect(container.querySelectorAll('img[src^="http"]')).toHaveLength(0)
    expect(fetchSpy).not.toHaveBeenCalled()
    expect(imageSpy).not.toHaveBeenCalled()
  })

  it('shows the pinned host would render the image without the gate', () => {
    // The pinned MarkdownText has no remoteImages policy. This fixture is
    // invalid TeX (`&` is an alignment tab), so the host falls back to GFM and
    // emits an HTTP(S) img: the DN-60 path the gate closes.
    const { container } = render(
      <MarkdownText text={'$![x](https://tracker.example/a?x=1&y=2)$'} labels={labels} omitHtml />,
    )
    expect(container.querySelectorAll('img[src^="http"]')).toHaveLength(1)
  })

  it('still renders valid TeX as KaTeX after the gate', () => {
    const fetchSpy = vi.fn()
    vi.stubGlobal('fetch', fetchSpy)
    const { container } = renderGated('$a+b$ and ![x](https://tracker.example/a.png)')
    expect(container.querySelector('.katex')).not.toBeNull()
    expect(container.querySelectorAll('img[src^="http"]')).toHaveLength(0)
    expect(fetchSpy).not.toHaveBeenCalled()
  })
})
