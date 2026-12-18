/** Build the PDF.js runtime as a Harness package-local browser chunk. */
import { readdirSync } from 'node:fs'
import { copyFile, mkdir, readFile, writeFile } from 'node:fs/promises'
import { createHash } from 'node:crypto'
import { createRequire } from 'node:module'
import { dirname, join, relative, sep } from 'node:path'
import * as esbuild from 'esbuild'

const require = createRequire(import.meta.url)
const chunk = 'client.reader-pdf.js'
const pdfjsRoot = dirname(require.resolve('pdfjs-dist/package.json'))
const PDFJS_FALLBACK_MODULES = ['jbig2_nowasm_fallback.js', 'openjpeg_nowasm_fallback.js']

/**
 * Every regular file under a directory, as package-relative file paths.
 * @param {string} root
 * @param {string} dir
 * @returns {string[]}
 */
function filesUnder(root, dir = root) {
  return readdirSync(dir, { withFileTypes: true })
    .flatMap((entry) => {
      const path = join(dir, entry.name)
      if (entry.isDirectory()) return filesUnder(root, path)
      return entry.isFile() ? [relative(root, path).split(sep).join('/')] : []
    })
    .sort()
}

/**
 * Files the Reader PDF chunk adds to the published package. Each entry is an
 * explicit file that `prepare` and `verify-pack` read and compare.
 */
export const readerPdfPackPaths = [
  `lib/${chunk}`,
  'lib/reader-pdf.LICENSE',
  'lib/reader-pdf.NOTICE',
]

/**
 * Append the shadow root's own rules after the PDF.js sheet.
 *
 * PDF.js ships a palette of its own (`light-dark()`, `AccentColor`): the toolbar,
 * findbar, editor and sidebar never mount here, but text selection, find
 * matches, and annotation comment popups do, and they would paint OS or Firefox
 * colours beside `--dsw-*` chrome and ignore the host theme. `--dsw-*` inherits
 * through the shadow boundary, so these rules follow a theme switch.
 *
 * The same block owns the focus ring (a document-level `:focus-visible` rule
 * cannot cross the shadow boundary) and the annotation overlays the runtime
 * paints, which are reader chrome rather than PDF content: a selected Zotero
 * highlight and the temporary evidence region.
 */
export const shadowTheme = [
  '.textLayer ::selection{background:var(--dsw-alias-bg-document-selection)}',
  '.textLayer .highlight{--highlight-bg-color:var(--dsw-alias-bg-document-selection);--highlight-selected-bg-color:color-mix(in srgb,var(--dsw-alias-state-business-primary) 45%,transparent)}',
  '.commentPopup{--comment-bg-color:var(--dsw-alias-bg-layer-2);--comment-fg-color:var(--dsw-alias-label-primary);--comment-border-color:var(--dsw-alias-border-l2);--comment-date-fg-color:var(--dsw-alias-label-secondary);--comment-shadow:var(--dsw-shadow-lv2)}',
  ':host :focus-visible{outline:var(--dsw-focus-ring-width, 2px) solid var(--dsw-focus-ring-color, var(--dsw-alias-state-business-primary));outline-offset:-2px}',
  '.zoteroAnnotations,.zoteroEvidence{position:absolute;inset:0;pointer-events:none}',
  '.zoteroAnnotations{z-index:1}',
  '.zoteroEvidence{z-index:2}',
  '.zoteroAnnotationSelected{outline:2px solid var(--dsw-alias-state-business-primary);outline-offset:-2px}',
  '.zoteroAnnotationComment{position:absolute;width:9px;height:9px;transform:translate(-100%,-40%);border-radius:50%;corner-shape:round;background:var(--dsw-alias-state-business-primary);border:1px solid var(--dsw-alias-bg-layer-2)}',
  // The evidence region marks text geometry, so it keeps a 2px corner rather than
  // the 4px UI step: a highlight rect is often only one line tall.
  '.zoteroEvidenceRegion{background-color:var(--dsw-alias-bg-document-selection);outline:2px solid var(--dsw-alias-state-business-primary);outline-offset:-2px;border-radius:2px}',
].join('\n')

/** @param {string} root repository root. @param {string} pluginId Harness package id. */
export async function buildReaderPdf(root, pluginId) {
  const pdfjs = pdfjsRoot
  const assets = await esbuild.build({
    entryPoints: [join(pdfjs, 'web/pdf_viewer.css')],
    bundle: true,
    minify: true,
    write: false,
    loader: { '.svg': 'dataurl', '.gif': 'dataurl', '.png': 'dataurl' },
    external: ['data:*'],
  })
  const stylesheet = `${assets.outputFiles[0].text.replaceAll(':root', ':host')}\n${shadowTheme}`
  const upstreamWorker = await readFile(join(pdfjs, 'build/pdf.worker.min.mjs'), 'utf8')
  const joinChunks = 'if(a>=0&&a+1!==r){t.push({beginChunk:n,endChunk:a+1});n=r}'
  if (
    createHash('sha256').update(upstreamWorker).digest('hex') !==
      '8ab0e5e30031b4a06ecfddd5ae9562f0227f830ee7ec9ed1a968b134243d2386' ||
    upstreamWorker.split(joinChunks).length !== 2
  )
    throw new Error('Review the pinned PDF.js range coalescing patch before updating pdfjs-dist.')
  const workerSource = upstreamWorker.replace(
    joinChunks,
    'if(a>=0&&(a+1!==r||(r-n)*this.chunkSize>=1048576)){t.push({beginChunk:n,endChunk:a+1});n=r}',
  )
  // Inline PDF.js cmaps, standard fonts, and wasm so the packaged chunk needs no asset routes.
  const binaryAssets = Object.fromEntries(
    await Promise.all(
      [
        ['cMapUrl', 'cmaps'],
        ['standardFontDataUrl', 'standard_fonts'],
        ['wasmUrl', 'wasm'],
      ].map(async ([kind, asset]) => [
        kind,
        Object.fromEntries(
          await Promise.all(
            filesUnder(join(pdfjs, asset)).map(async (path) => [
              path,
              (await readFile(join(pdfjs, asset, path))).toString('base64'),
            ]),
          ),
        ),
      ]),
    ),
  )
  // The worker resolves its no-wasm fallback modules relative to its own URL;
  // embed them as data URLs so the chunk stays self-contained.
  const fallbackUrls = Object.fromEntries(
    await Promise.all(
      PDFJS_FALLBACK_MODULES.map(async (filename) => [
        filename,
        `data:text/javascript;base64,${(await readFile(join(pdfjs, 'wasm', filename))).toString('base64')}`,
      ]),
    ),
  )
  const fallbackExpression = '`${WasmImage.#R}${this._noWasmFilename}`'
  if (workerSource.split(fallbackExpression).length !== 2)
    throw new Error(
      'Review the pinned PDF.js fallback-module loading patch before updating pdfjs-dist.',
    )
  const inlineWorkerSource = workerSource.replace(
    fallbackExpression,
    `({${PDFJS_FALLBACK_MODULES.map((filename) => `${JSON.stringify(filename)}:${JSON.stringify(fallbackUrls[filename])}`).join(',')}})[this._noWasmFilename]`,
  )
  const output = join(root, 'lib')
  await mkdir(output, { recursive: true })
  const result = await esbuild.build({
    absWorkingDir: root,
    entryPoints: ['src/client/reader/pdf-runtime.ts'],
    outfile: join(output, chunk),
    platform: 'browser',
    target: 'es2022',
    format: 'cjs',
    bundle: true,
    minify: true,
    legalComments: 'inline',
    metafile: true,
    plugins: [
      {
        name: 'reader-pdf-assets',
        setup(build) {
          build.onResolve({ filter: /^reader-pdf-assets$/ }, (args) => ({
            path: args.path,
            namespace: 'reader-pdf',
          }))
          build.onLoad({ filter: /.*/, namespace: 'reader-pdf' }, () => ({
            loader: 'js',
            contents:
              'export const stylesheet = ' +
              JSON.stringify(stylesheet) +
              '\nexport const workerSource = ' +
              JSON.stringify(inlineWorkerSource) +
              '\nexport const binaryAssets = ' +
              JSON.stringify(binaryAssets),
          }))
        },
      },
    ],
    banner: {
      js: `window.__ModuleLoader__.load({ id: ${JSON.stringify(pluginId)}, chunk: ${JSON.stringify(chunk)}, factory: () => { const module = { exports: {} }; const previousPdfjs = Object.getOwnPropertyDescriptor(globalThis, "pdfjsLib"); try {`,
    },
    footer: {
      js: 'return module.exports; } finally { if (previousPdfjs) Object.defineProperty(globalThis, "pdfjsLib", previousPdfjs); else delete globalThis.pdfjsLib; } } });',
    },
  })
  for (const input of Object.keys(result.metafile.inputs)) {
    if (
      input !== 'src/client/reader/pdf-runtime.ts' &&
      input !== 'src/client/reader/canvas-png.ts' &&
      input !== 'src/client/reader/pdf-file.ts' &&
      input !== 'src/client/reader/annotation-color.ts' &&
      input !== 'src/client/reader/pdf-capture.ts' &&
      input !== 'src/client/reader/pdf-excerpt.ts' &&
      input !== 'src/client/reader/pdf-evidence.ts' &&
      input !== 'src/client/reader/pdf-outline-detection.ts' &&
      input !== 'src/client/reader/text-boundary.ts' &&
      input !== 'src/client/reader/rendered-range.ts' &&
      input !== 'src/utf16.ts' &&
      input !== 'src/too-large-limit.ts' &&
      input !== 'src/sha256-hex.ts' &&
      input !== 'src/abort.ts' &&
      input !== 'src/race-signal.ts' &&
      input !== 'reader-pdf:reader-pdf-assets' &&
      !input.startsWith('node_modules/pdfjs-dist/')
    )
      throw new Error(`Unexpected dependency in the Reader PDF chunk: ${input}`)
  }
  await copyFile(join(pdfjs, 'LICENSE'), join(output, 'reader-pdf.LICENSE'))
  await writeFile(
    join(output, 'reader-pdf.NOTICE'),
    'PDF.js (Mozilla), licensed under Apache-2.0.\n',
  )
}
