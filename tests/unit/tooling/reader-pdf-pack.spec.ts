import { readdirSync, readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join, relative, sep } from 'node:path'
import { describe, expect, it } from 'vitest'
import { readerPdfPackPaths } from '../../../scripts/build-reader-pdf.mjs'

const require = createRequire(import.meta.url)
const pdfjsRoot = dirname(require.resolve('pdfjs-dist/package.json'))
const PDFJS_ASSET_DIRS = ['cmaps', 'wasm', 'standard_fonts']

function filesUnder(root: string, dir = root): string[] {
  return readdirSync(dir, { withFileTypes: true })
    .flatMap((entry) => {
      const path = join(dir, entry.name)
      if (entry.isDirectory()) return filesUnder(root, path)
      return entry.isFile() ? [relative(root, path).split(sep).join('/')] : []
    })
    .sort()
}

describe('readerPdfPackPaths', () => {
  it('lists every PDF.js runtime file as a regular package path', () => {
    const assets = readerPdfPackPaths.filter((path) =>
      path.startsWith('lib/assets/vendor/pdfjs-dist/'),
    )
    const expected = PDFJS_ASSET_DIRS.flatMap((asset) =>
      filesUnder(join(pdfjsRoot, asset)).map(
        (path) => `lib/assets/vendor/pdfjs-dist/${asset}/${path}`,
      ),
    ).sort()

    expect(readerPdfPackPaths.every((path) => !path.endsWith('/'))).toBe(true)
    expect(assets.sort()).toEqual(expected)
    expect(expected).toHaveLength(198)
    for (const extension of ['.bcmap', '.pfb', '.wasm', '.ttf'])
      expect(expected.some((path) => path.endsWith(extension))).toBe(true)
  })

  it('keeps the PDF runtime assets covered by the package manifest', () => {
    const manifest = JSON.parse(
      readFileSync(new URL('../../../package.json', import.meta.url), 'utf8'),
    )
    expect(manifest.files).toContain('lib/assets/vendor/pdfjs-dist/**/*')
  })
})
