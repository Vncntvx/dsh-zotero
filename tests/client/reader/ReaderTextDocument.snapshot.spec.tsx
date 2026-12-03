// @vitest-environment jsdom
import { cleanup, render, waitFor } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { readerEn } from '../../../src/client/reader/locales.ts'
import { ReaderTextDocument } from '../../../src/client/reader/ReaderTextDocument.tsx'
import { makeTranslate } from '../helpers/mock-translate.ts'

const t = makeTranslate(readerEn)

afterEach(cleanup)

it('renders a snapshot with its own stylesheet scoped to the reading surface', async () => {
  const html = '<style>.chip{color:red}.chip:after{content:"x"}</style><p class="chip">Body</p>'
  const { container } = render(
    <ReaderTextDocument
      t={t}
      refString="zotero://user/0/item/ITEM/attachment/ATT"
      title="Snapshot"
      sessionId={'session-snapshot' as never}
      tabSignal={new AbortController().signal}
      read={vi.fn().mockResolvedValue({
        data: new TextEncoder().encode(html),
        eof: true,
        path: '/tmp/snapshot.html',
        parentRef: 'zotero://user/0/item/ITEM',
        format: 'html',
      })}
    />,
  )
  const host = () => Array.from(container.querySelectorAll('div')).find((node) => node.shadowRoot)
  await waitFor(() => {
    expect(host()?.shadowRoot?.querySelector('[data-zotero-document] p.chip')?.textContent).toBe(
      'Body',
    )
  })
  expect(container.querySelector('p.chip')).toBeNull()
  const css = host()?.shadowRoot?.querySelector('style[data-snapshot-styles]')?.textContent ?? ''
  expect(css).toContain('.chip{color:red}')
  expect(css).not.toContain('<style')
})

it('shows nested snapshot text beyond the note depth limit', async () => {
  const html = `<p>Visible</p>${'<div>'.repeat(40)}<h2>Deep content</h2>${'</div>'.repeat(40)}`
  const { container } = render(
    <ReaderTextDocument
      t={t}
      refString="zotero://user/0/item/ITEM/attachment/ATT"
      title="Snapshot"
      sessionId={'session-snapshot' as never}
      tabSignal={new AbortController().signal}
      read={vi.fn().mockResolvedValue({
        data: new TextEncoder().encode(html),
        eof: true,
        path: '/tmp/snapshot.html',
        parentRef: 'zotero://user/0/item/ITEM',
        format: 'html',
      })}
    />,
  )
  const host = () => Array.from(container.querySelectorAll('div')).find((node) => node.shadowRoot)
  await waitFor(() => {
    expect(host()?.shadowRoot?.querySelector('[data-zotero-document] h2')?.textContent).toBe(
      'Deep content',
    )
  })
  expect(host()?.shadowRoot?.textContent).toContain('Visible')
  expect(container.textContent).not.toContain(readerEn.documentPartial)
})
