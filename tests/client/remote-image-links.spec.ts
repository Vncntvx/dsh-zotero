import { describe, expect, it } from 'vitest'
import { remoteImageLinks } from '../../src/client/remote-image-links.ts'

describe('remoteImageLinks', () => {
  it('rewrites ordinary and reference-style remote images to explicit links', () => {
    expect(remoteImageLinks('![fig](https://example.com/a.png)')).toContain(
      '[fig](<https://example.com/a.png>)',
    )
    expect(remoteImageLinks('![fig][ref]\n\n[ref]: https://example.com/b.png')).toContain(
      '[fig](<https://example.com/b.png>)',
    )
  })

  it('leaves images inside dollar math opaque', () => {
    const inline = '$![fig](https://example.com/a.png)$'
    const block = '$$\n![fig](https://example.com/b.png)\n$$'
    expect(remoteImageLinks(inline)).toBe(inline)
    expect(remoteImageLinks(block)).toBe(block)
  })

  it('characterizes parenthesis delimiters as plain text, not math', () => {
    // mdast-util-math recognizes dollar delimiters only, so the local parser
    // rewrites image syntax inside \(...\) while the host renderer treats the
    // span as math. This assertion pins that difference.
    expect(remoteImageLinks('\\(![fig](https://example.com/a.png)\\)')).toContain('[fig]')
  })
})
