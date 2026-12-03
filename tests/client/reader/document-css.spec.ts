import { expect, it } from 'vitest'
import {
  neutralizeInlineStyle,
  snapshotInlineStyle,
  snapshotDocumentCss,
} from '../../../src/client/reader/document-css.ts'

it('replaces network references with an inert URL and keeps inline data', () => {
  expect(snapshotDocumentCss('a{background:url(https://example.org/x.png)}')).toBe(
    'a{background:url(about:invalid)}',
  )
  expect(snapshotDocumentCss("a{background:url('data:image/png;base64,AA')}")).toBe(
    'a{background:url(data:image/png;base64,AA)}',
  )
  expect(snapshotDocumentCss('a{fill:url(#mask)}')).toBe('a{fill:url(#mask)}')
  expect(snapshotDocumentCss('@import url(https://example.org/a.css);p{color:red}')).toBe(
    'p{color:red}',
  )
})

it('fails closed on deeply nested and oversized untrusted stylesheets and inline declarations', () => {
  expect(snapshotDocumentCss('@media{'.repeat(2_000) + 'a{}' + '}'.repeat(2_000))).toBe('')
  expect(snapshotInlineStyle('--x:' + 'fn('.repeat(2_000) + '0' + ')'.repeat(2_000))).toEqual({})
  expect(neutralizeInlineStyle('color:red;'.repeat(2_000))).toBe('')
  expect(snapshotDocumentCss('a{color:red}'.repeat(50_000))).toBe('')
})

it('preserves independent root declarations and targets the snapshot page', () => {
  const css = snapshotDocumentCss(
    'html{line-height:1.15}body{margin:0;font-family:Serif}p{color:red}',
  )
  expect(css).toContain('[data-zotero-document]{line-height:1.15}')
  expect(css).toContain('[data-zotero-document-body]{margin:0;font-family:Serif}')
  expect(css).toContain('p{color:red}')
  expect(snapshotDocumentCss('   ')).toBe('')
})

it('keeps font faces and cannot close the injected style element', () => {
  const css = snapshotDocumentCss(
    '@font-face{font-family:Site;src:url(data:font/woff2;base64,AA)}a::after{content:"</style>"}',
  )
  expect(css?.match(/@font-face/g)).toHaveLength(1)
  expect(css).not.toContain('</style>')
})

it('prevents snapshot rules from styling the shadow host', () => {
  expect(
    snapshotDocumentCss(':host{display:none}:host-context(main) p{color:red}p{color:blue}'),
  ).toBe('p{color:blue}')
})
