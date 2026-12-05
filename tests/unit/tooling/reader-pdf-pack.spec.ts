import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { readerPdfPackPaths } from '../../../scripts/build-reader-pdf.mjs'

describe('readerPdfPackPaths', () => {
  it('ships the self-contained runtime and its license files', () => {
    expect(readerPdfPackPaths.every((path) => !path.endsWith('/'))).toBe(true)
    expect(readerPdfPackPaths).toEqual([
      'lib/client.reader-pdf.js',
      'lib/reader-pdf.LICENSE',
      'lib/reader-pdf.NOTICE',
    ])
  })

  it('does not publish a separate PDF.js asset tree', () => {
    const manifest = JSON.parse(
      readFileSync(new URL('../../../package.json', import.meta.url), 'utf8'),
    )
    expect(manifest.files).not.toContain('lib/assets/vendor/pdfjs-dist/**/*')
  })
})
