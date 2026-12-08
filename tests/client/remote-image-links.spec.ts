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

  it('rewrites images inside invalid dollar math, as the host will render them as Markdown', () => {
    const inline = '$![fig](https://example.com/a?x=1&y=2)$'
    const block = '$$\n![fig](https://example.com/b?x=1&y=2)\n$$'
    expect(remoteImageLinks(inline)).toContain('[fig](<https://example.com/a?x=1&y=2>)')
    expect(remoteImageLinks(block)).toContain('[fig](<https://example.com/b?x=1&y=2>)')
    expect(remoteImageLinks(inline)).not.toContain('![fig]')
    expect(remoteImageLinks(block)).not.toContain('![fig]')
  })

  it('leaves valid math untouched and treats parenthesis/bracket delimiters like the host', () => {
    expect(remoteImageLinks('$a+b$')).toBe('$a+b$')
    expect(remoteImageLinks('$![fig](https://example.com/a.png)$')).toBe(
      '$![fig](https://example.com/a.png)$',
    )
    expect(remoteImageLinks('\\(a+b\\)')).toBe('\\(a+b\\)')
    expect(remoteImageLinks('\\[a+b\\]')).toBe('\\[a+b\\]')
    expect(remoteImageLinks('\\(![fig](https://example.com/a?x=1&y=2)\\)')).toContain(
      '[fig](<https://example.com/a?x=1&y=2>)',
    )
    expect(remoteImageLinks('\\[![fig](https://example.com/a?x=1&y=2)\\]')).toContain(
      '[fig](<https://example.com/a?x=1&y=2>)',
    )
  })

  it('does not rewrite code, escapes, or non-remote destinations', () => {
    const source = [
      '`![code](https://example.com/code.png)`',
      '```md',
      '![fence](https://example.com/fence.png)',
      '```',
      '\\![escaped](https://example.com/escaped.png)',
      '![local](images/local.png)',
      '![data](data:image/png;base64,AAAA)',
      '![blob](blob:https://example.com/id)',
    ].join('\n\n')
    expect(remoteImageLinks(source)).toBe(source)
  })

  it('rewrites nested images without leaving an image destination', () => {
    const result = remoteImageLinks(
      '[![fig](https://tracker.example/a.png)](https://target.example)',
    )
    expect(result).not.toContain('![fig]')
    expect(result).not.toContain('<img')
    expect(result).toContain('[fig](<https://tracker.example/a.png>)')
  })

  it('turns every image into a label in placeholder mode', () => {
    const result = remoteImageLinks(
      '![remote](https://example.com/a.png) ![local](images/local.png)',
      'Image',
    )
    expect(result).toBe('remote local')
    expect(result).not.toContain('http')
  })

  it('keeps URL punctuation inside a valid angle-bracket link', () => {
    expect(remoteImageLinks('![paren](https://example.com/a(b).png)')).toContain(
      '[paren](<https://example.com/a(b).png>)',
    )
    expect(remoteImageLinks('![space](<https://example.com/a b.png>)')).toContain(
      '[space](<https://example.com/a%20b.png>)',
    )
    expect(remoteImageLinks('![gt](https://example.com/a%3Eb.png)')).toContain(
      '[gt](<https://example.com/a%3Eb.png>)',
    )
  })
})
