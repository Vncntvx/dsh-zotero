import assert from 'node:assert/strict'
import { mkdir, mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { build } from 'esbuild'
import { chromium, firefox, webkit } from 'playwright'
import { clientTestAliasesOf } from './client-test-platform.mjs'
import { collectBrowserErrors } from './shared/browser-smoke.mjs'

const engineName = process.env.READER_DOCUMENT_BROWSER ?? 'chromium'
/** @type {Record<string, typeof chromium>} */
const engines = { chromium, firefox, webkit }
const engine = engines[engineName]
if (!engine) throw new Error(`Unknown reader document browser: ${engineName}`)

const worker = await build({
  stdin: {
    contents: `
      import { createTextDocumentWorker } from './src/client/reader/text-document-bytes.ts'
      addEventListener('message', createTextDocumentWorker())
    `,
    resolveDir: process.cwd(),
  },
  bundle: true,
  write: false,
  platform: 'browser',
  conditions: ['worker'],
  target: 'es2022',
  format: 'esm',
})
const bundle = await build({
  stdin: {
    contents: `
      import { createElement } from 'react'
      import { flushSync } from 'react-dom'
      import { createRoot } from 'react-dom/client'
      import { MarkdownDelegateProvider, MarkdownText } from '@deepseek-ai/dsh-client-ui-primitives/client'
      import { buildAttachmentHtml } from './src/client/reader/inert-document-html.tsx'
      import { snapshotDocumentCss } from './src/client/reader/document-css.ts'
      import { scrollToRenderedRange } from './src/client/reader/rendered-range.ts'
      import { documentSelectionRange } from './src/client/reader/selection-range.ts'
      import { createTextSearch, prepareTextDocument } from './src/client/reader/text-document.ts'
      import { textMatchWindow } from './src/client/reader/text-document-bytes.ts'
      import { indexTextNodes, textMatchRange } from './src/client/reader/text-search.ts'
      function renderMarkdown(root, text) {
        const view = createRoot(root)
        flushSync(() => view.render(createElement(MarkdownDelegateProvider, null,
          createElement(MarkdownText, { text, omitHtml: true }))))
      }
      window.readerDocumentSmoke = { buildAttachmentHtml, snapshotDocumentCss, scrollToRenderedRange, documentSelectionRange, createTextSearch, prepareTextDocument, textMatchWindow, indexTextNodes, textMatchRange, renderMarkdown }
    `,
    resolveDir: process.cwd(),
    sourcefile: 'reader-document-smoke.ts',
  },
  bundle: true,
  write: false,
  format: 'iife',
  jsx: 'automatic',
  define: {
    'process.env.NODE_ENV': '"production"',
    'import.meta.env': '{"MODE":"production"}',
    __DSH_ZOTERO_TEXT_WORKER__: JSON.stringify(worker.outputFiles[0].text),
  },
  loader: { '.woff2': 'dataurl', '.woff': 'dataurl', '.ttf': 'dataurl' },
  plugins: [
    {
      name: 'empty-stylesheets',
      setup(build) {
        for (const { find, replacement } of clientTestAliasesOf())
          build.onResolve({ filter: find }, () => ({ path: replacement }))
        build.onLoad({ filter: /\.css$/ }, () => ({ contents: 'export default {}', loader: 'js' }))
      },
    },
  ],
})

const firefoxDataRoot =
  engineName === 'firefox'
    ? await mkdtemp(join(tmpdir(), 'dsh-reader-document-firefox-'))
    : undefined
let browser
try {
  const appData = firefoxDataRoot && join(firefoxDataRoot, 'app-data')
  const localAppData = firefoxDataRoot && join(firefoxDataRoot, 'local-app-data')
  if (appData && localAppData) await Promise.all([mkdir(appData), mkdir(localAppData)])
  browser = await engine.launch({
    headless: true,
    ...(appData &&
      localAppData && {
        env: { ...process.env, MOZ_APP_DATA: appData, MOZ_LOCAL_APP_DATA: localAppData },
      }),
  })
  const page = await browser.newPage()
  const browserErrors = collectBrowserErrors(page)
  await page.route('https://reader-document.test/', (route) =>
    route.fulfill({ contentType: 'text/html', body: '<main id="host"></main>' }),
  )
  await page.goto('https://reader-document.test/')
  await page.addScriptTag({ content: bundle.outputFiles[0].text })
  const result = await page.evaluate(async () => {
    /** @type {any} */
    const globalWindow = window
    const api = globalWindow.readerDocumentSmoke
    const host = document.querySelector('#host')
    if (!(host instanceof HTMLElement)) throw new Error('Missing smoke host')
    const shadow = host.attachShadow({ mode: 'open' })
    const style = document.createElement('style')
    const body = document.createElement('div')
    body.dataset.zoteroDocumentBody = ''
    shadow.append(style, body)
    const attachment = await api.buildAttachmentHtml(
      '<style>p { color: rgb(12, 34, 56) }</style><h1>Snapshot heading</h1><p>Needle in HTML text</p><img src="https://example.test/image.png" onerror="alert(1)"><script>alert(1)</script>',
      'Image',
      new AbortController().signal,
    )
    style.textContent = api.snapshotDocumentCss(attachment.stylesheets)
    body.append(attachment.content)
    if (body.querySelector('img, script')) throw new Error('HTML snapshot retained active content')
    const paragraph = body.querySelector('p')
    if (!paragraph || getComputedStyle(paragraph).color !== 'rgb(12, 34, 56)')
      throw new Error('HTML snapshot stylesheet did not apply in its shadow root')
    const signal = new AbortController().signal
    const markdown = await api
      .prepareTextDocument(
        new TextEncoder().encode(
          '# Markdown heading\n\nNeedle in **Markdown** text\n\n![remote figure &amp; caption](https://example.test/figure.png)',
        ),
        true,
        signal,
        'Image',
      )
      .catch(
        /** @param {Error} error */
        (error) => {
          throw new Error(error.message || String(error))
        },
      )
    const markdownHost = document.createElement('div')
    host.after(markdownHost)
    api.renderMarkdown(markdownHost, markdown.text)
    if (
      markdownHost.querySelector('h1')?.textContent !== 'Markdown heading' ||
      markdownHost.querySelector('strong')?.textContent !== 'Markdown' ||
      markdownHost.querySelector('img') ||
      !markdownHost.textContent?.includes('remote figure & caption')
    )
      throw new Error('Host Markdown renderer lost its formatting or mounted a remote image')
    const scroller = document.createElement('div')
    scroller.style.cssText = 'height:200px;overflow:auto'
    const plainText = document.createElement('pre')
    const plain = await api.prepareTextDocument(
      new TextEncoder().encode(
        `${'Needle in a TXT line\n'.repeat(20_000)}At the end · 𝒳 **literal**`,
      ),
      true,
      signal,
    )
    plainText.textContent = plain.text
    scroller.append(plainText)
    markdownHost.after(scroller)
    for (const root of [body, markdownHost, plainText]) {
      const text = api.indexTextNodes(root)
      const search = api.createTextSearch(text.text)
      let matches
      try {
        matches = await search.search('Needle', signal)
        if ((await search.search('unlikely to match', signal)).count !== 0)
          throw new Error('The second query retained the first query results')
      } finally {
        search.dispose()
      }
      const offset = api.textMatchWindow(matches, matches.count - 1, 1).next().value
      const range = api.textMatchRange(text, offset, 'Needle'.length)
      if (!range || range.toString() !== 'Needle')
        throw new Error('Rendered document text search range failed')
      if (root === plainText) {
        if (matches.count !== 20_000 || !plainText.textContent?.endsWith('𝒳 **literal**'))
          throw new Error('Long TXT lost matches or literal UTF-8 text')
        api.scrollToRenderedRange(range, scroller)
        const target = range.getBoundingClientRect()
        const viewport = scroller.getBoundingClientRect()
        if (target.top < viewport.top || target.bottom > viewport.bottom)
          throw new Error('Navigating to the last TXT match did not scroll it into view')
      }
      if (globalThis.CSS?.highlights && typeof Highlight === 'function') {
        const highlight = new Highlight(range)
        CSS.highlights.set('reader-document-smoke', highlight)
        if (CSS.highlights.get('reader-document-smoke') !== highlight)
          throw new Error('Shadow-root custom highlight registration failed')
        CSS.highlights.delete('reader-document-smoke')
      }
    }
    return {
      htmlText: body.textContent,
      markdownText: markdownHost.textContent,
      composedSelection: typeof document.getSelection()?.getComposedRanges === 'function',
      customHighlights: Boolean(globalThis.CSS?.highlights && typeof Highlight === 'function'),
    }
  })
  assert.match(result.htmlText ?? '', /Needle in HTML text/)
  assert.match(result.markdownText ?? '', /Needle in Markdown text/)
  const paragraph = page.getByText('Needle in HTML text', { exact: true })
  await paragraph.scrollIntoViewIfNeeded()
  const selectionBounds = await paragraph.evaluate((node) => {
    const range = document.createRange()
    range.selectNodeContents(node)
    const { x, y, width, height } = range.getBoundingClientRect()
    return { x, y, width, height }
  })
  const center = selectionBounds.y + selectionBounds.height / 2
  await page.mouse.move(selectionBounds.x, center)
  await page.mouse.down()
  await page.mouse.move(selectionBounds.x + selectionBounds.width, center, { steps: 8 })
  await page.mouse.up()
  const selection = await paragraph.evaluate((node) => {
    /** @type {any} */
    const globalWindow = window
    const root = node.getRootNode()
    if (!(root instanceof ShadowRoot)) throw new Error('Missing snapshot shadow root')
    const documentBody = root.querySelector('[data-zotero-document-body]')
    return globalWindow.readerDocumentSmoke.documentSelectionRange(documentBody, root)?.toString()
  })
  assert.equal(selection, 'Needle in HTML text')
  assert.deepEqual(browserErrors, [])
  console.log(`Reader HTML, Markdown and long TXT browser smoke passed (${engineName})`, {
    ...result,
    selection,
  })
} finally {
  try {
    await browser?.close()
  } finally {
    if (firefoxDataRoot) await rm(firefoxDataRoot, { recursive: true, force: true })
  }
}
