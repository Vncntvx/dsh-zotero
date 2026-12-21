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
  // Saved pages use varied font mime types.
  expect(snapshotDocumentCss("a{src:url('data:application/x-font-woff2;base64,AA')}")).toContain(
    'data:application/x-font-woff2;base64,AA',
  )
  expect(snapshotDocumentCss('a{fill:url(#mask)}')).toBe('a{fill:url(#mask)}')
  expect(snapshotDocumentCss('@import url(https://example.org/a.css);p{color:red}')).toBe(
    'p{color:red}',
  )
})

it('fails closed on deeply nested stylesheets and inline declarations', () => {
  expect(snapshotDocumentCss('@media{'.repeat(2_000) + 'a{}' + '}'.repeat(2_000))).toBe('')
  expect(snapshotInlineStyle('--x:' + 'fn('.repeat(2_000) + '0' + ')'.repeat(2_000))).toEqual({})
  expect(neutralizeInlineStyle('color:red;'.repeat(2_000))).toBe('')
})

it('rewrites a stylesheet without a size ceiling', () => {
  const large = `p{color:blue}${'/* filler */'.repeat(450_000)}`
  expect(large.length).toBeGreaterThan(5 * 1024 * 1024)
  expect(snapshotDocumentCss(large)).toContain('p{color:blue}')
})

it('drops only the block it cannot parse', () => {
  const broken = '@media{'.repeat(2_000) + 'a{}' + '}'.repeat(2_000)
  expect(snapshotDocumentCss([broken, 'p{color:red}'])).toBe('p{color:red}')
})

it('keeps a saved page theme above the old 512 KiB limit', () => {
  const theme =
    ':root{--page:1}@font-face{font-family:Serif;src:url(data:application/x-font-woff2;base64,' +
    'A'.repeat(600_000) +
    ')}body{font-family:Serif}'
  expect(theme.length).toBeGreaterThan(512 * 1024)
  const css = snapshotDocumentCss(theme)
  expect(css).toContain('[data-zotero-document]{--page:1}')
  expect(css).toContain('[data-zotero-document-body]{font-family:Serif}')
  expect(css.length).toBeGreaterThan(600_000)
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

it('snapshots inline declarations, turns camel case and drops raw or image sources', () => {
  expect(snapshotInlineStyle('color:red;font-size:12px;--custom: 1')).toEqual({
    color: 'red',
    fontSize: '12px',
    '--custom': '1',
  })
  expect(snapshotInlineStyle('background:image-set(url(https://example.org/a.png))')).toEqual({})
  expect(
    snapshotInlineStyle('color: red !important; background: url(https://example.org/a.png)'),
  ).toEqual({ color: 'red', background: 'url(about:invalid)' })
  expect(neutralizeInlineStyle('color:red;font-size:12px')).toBe('color:red;font-size:12px')
  expect(neutralizeInlineStyle('background:image(url(https://example.org/a.png))')).toBe('')
  expect(snapshotDocumentCss([' ', 'p{color:red}', ''])).toBe('p{color:red}')
  expect(snapshotDocumentCss('p{color:rgb(1,2,3)}')).toContain('p{color:rgb(1,2,3)}')
})
