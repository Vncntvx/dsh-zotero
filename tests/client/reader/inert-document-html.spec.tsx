// @vitest-environment jsdom
import { render } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import {
  buildAttachmentHtml,
  inertDocumentHtml,
} from '../../../src/client/reader/inert-document-html.tsx'

function nodeCount(node: Node): number {
  let count = 1
  for (const child of node.childNodes) count += nodeCount(child)
  return count
}

it('reconstructs table columns and word break opportunities as void elements', () => {
  const { nodes } = inertDocumentHtml(
    '<table><colgroup><col></colgroup><tbody><tr><td>First<wbr>second</td></tr></tbody></table>',
    'image',
  )
  const { container } = render(<>{nodes}</>)
  expect(container.querySelector('colgroup > col')).toBeTruthy()
  expect(container.querySelector('td > wbr')).toBeTruthy()
  expect(container.querySelector('td')?.textContent).toBe('Firstsecond')
})

it('keeps inert attributes and drops handlers, ids, and active URLs', () => {
  const { nodes } = inertDocumentHtml(
    '<div class="chip" id="choice" onclick="alert(1)" style="color:red;background:url(https://example.org/x.png)">' +
      '<a href="https://example.org/" class="link">Link</a>' +
      '<img src="https://example.org/figure.png" alt="Figure"></div>',
    'image',
  )
  const { container } = render(<>{nodes}</>)
  const div = container.firstElementChild as HTMLElement
  expect(div.className).toBe('chip')
  expect(div.hasAttribute('id')).toBe(false)
  expect(div.hasAttribute('onclick')).toBe(false)
  expect(div.style.color).toBe('red')
  expect(div.style.background).toContain('about:invalid')
  expect(container.querySelector('a')?.hasAttribute('href')).toBe(false)
  expect(container.querySelector('img')).toBeNull()
  expect(container.textContent).toContain('Figure · image')
})

it('keeps styles available for HTML attachments while omitting them from notes', async () => {
  const html =
    '<html><head><style>p{color:red}</style></head>' +
    '<body><p>Text</p><script>alert(1)</script></body></html>'
  const { nodes } = inertDocumentHtml(html, 'image')
  const { container } = render(<>{nodes}</>)
  expect(container.textContent).toBe('Text')
  const { content, stylesheets } = await buildAttachmentHtml(
    html,
    'image',
    new AbortController().signal,
  )
  expect(stylesheets).toEqual(['p{color:red}'])
  expect(content.textContent).toBe('Text')
})

it('keeps structural elements so the snapshot stylesheet can lay them out', () => {
  const { nodes } = inertDocumentHtml(
    '<header class="page"><nav><a class="tab">Tab</a></nav></header>' +
      '<figure><figcaption>Caption</figcaption></figure>',
    'image',
  )
  const { container } = render(<>{nodes}</>)
  expect(container.querySelector('header.page nav a.tab')?.textContent).toBe('Tab')
  expect(container.querySelector('figure > figcaption')?.textContent).toBe('Caption')
})

it('preserves the final block of a snapshot with over 50,000 nodes', async () => {
  const html = `${'<br>'.repeat(50_000)}<h2>Last heading</h2>`
  const { content } = await buildAttachmentHtml(html, 'image', new AbortController().signal)
  expect(nodeCount(content) - 1).toBe(50_002)
  expect(content.querySelector('h2')?.textContent).toBe('Last heading')
}, 30_000)

it('rebuilds attachment snapshots beyond the note depth budget', async () => {
  const html = `${'<div>'.repeat(40)}<p>Deep content</p>${'</div>'.repeat(40)}`
  const { content } = await buildAttachmentHtml(html, 'image', new AbortController().signal)
  expect(content.querySelectorAll('div')).toHaveLength(40)
  expect(content.querySelector('p')?.textContent).toBe('Deep content')
})

it('can cancel snapshot reconstruction when a batch yields to the browser', async () => {
  const clock = vi.spyOn(performance, 'now').mockReturnValueOnce(0).mockReturnValue(9)
  try {
    const controller = new AbortController()
    const snapshot = buildAttachmentHtml('<br>'.repeat(256), 'image', controller.signal)
    controller.abort()
    await expect(snapshot).rejects.toMatchObject({ name: 'AbortError' })
  } finally {
    clock.mockRestore()
  }
})
