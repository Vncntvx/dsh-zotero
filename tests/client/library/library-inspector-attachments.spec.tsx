// @vitest-environment jsdom
import { LibraryPreferencesContext } from '../../../src/client/library-preferences.tsx'
import { LIBRARY_DEFAULTS, LIBRARY_SECTIONS } from '../../../src/library-preferences.ts'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { RemoteError } from '@deepseek-ai/dsh-typert-protocol'
import { LibraryInspector } from '../../../src/client/components/library/LibraryInspector.tsx'
import type { ZoteroAttachmentLocationView, ZoteroItemDetailView } from '../../../src/contract.ts'
import { ITEM_DETAIL } from '../helpers/library-panel-fixtures.ts'
import { mockT } from '../helpers/mock-translate.ts'

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

function withAttachment(contentType: string, title: string): ZoteroItemDetailView {
  return {
    ...ITEM_DETAIL,
    attachments: {
      ...ITEM_DETAIL.attachments!,
      items: [{ ref: ITEM_DETAIL.attachments!.items[0]!.ref, title, contentType }],
    },
  }
}

function mountInspector(
  detail: ZoteroItemDetailView,
  overrides: Partial<Parameters<typeof LibraryInspector>[0]> = {},
) {
  return render(
    <LibraryPreferencesContext.Provider
      value={{ preferences: { ...LIBRARY_DEFAULTS, detailExpandedSections: LIBRARY_SECTIONS } }}
    >
      <LibraryInspector
        t={mockT}
        locale={{ getSnapshot: () => ({ active: 'en' }) }}
        inspector={{ phase: 'ready', detail }}
        retry={vi.fn()}
        pageChild={vi.fn()}
        childStates={{}}
        retryChild={vi.fn()}
        inputActions={undefined}
        openFile={undefined}
        resolveAttachment={undefined}
        {...overrides}
      />
    </LibraryPreferencesContext.Provider>,
  )
}

const fileLocation = (path: string): ZoteroAttachmentLocationView => ({
  ref: ITEM_DETAIL.attachments!.items[0]!.ref,
  kind: 'file',
  title: 'paper.pdf',
  contentType: 'application/pdf',
  path,
})

it('opens a resolved attachment through the sidebar file seat', async () => {
  const openAttachment = vi.fn(async () => {})
  mountInspector(withAttachment('application/pdf', 'paper.pdf'), {
    openAttachment,
    resolveAttachment: async () => ({ ok: true, value: fileLocation('/tmp/paper.pdf') }),
  })
  fireEvent.click(await screen.findByRole('button', { name: 'paper.pdf' }))
  await vi.waitFor(() =>
    expect(openAttachment).toHaveBeenCalledExactlyOnceWith(fileLocation('/tmp/paper.pdf')),
  )
})

it('reads a PDF in the sidebar without resolving a file path first', async () => {
  const readPdf = vi.fn(async () => {})
  const resolveAttachment = vi.fn()
  mountInspector(withAttachment('application/pdf', 'paper.pdf'), { readPdf, resolveAttachment })
  fireEvent.click(await screen.findByRole('button', { name: 'paper.pdf' }))
  await vi.waitFor(() =>
    expect(readPdf).toHaveBeenCalledExactlyOnceWith(ITEM_DETAIL.attachments!.items[0]!.ref),
  )
  expect(resolveAttachment).not.toHaveBeenCalled()
})

it('falls back to opening a resolved local path in the host', async () => {
  const openFile = vi.fn()
  mountInspector(withAttachment('text/plain', 'notes.txt'), {
    openFile,
    resolveAttachment: async () => ({ ok: true, value: fileLocation('/tmp/notes.txt') }),
  })
  fireEvent.click(await screen.findByRole('button', { name: 'notes.txt' }))
  await vi.waitFor(() => expect(openFile).toHaveBeenCalledExactlyOnceWith('/tmp/notes.txt'))
})

it('opens an allowed attachment URL in a new tab', async () => {
  const open = vi.spyOn(window, 'open').mockImplementation(() => null)
  mountInspector(withAttachment('text/html', 'page.html'), {
    resolveAttachment: async () => ({
      ok: true,
      value: {
        ref: ITEM_DETAIL.attachments!.items[0]!.ref,
        kind: 'url',
        title: 'page.html',
        contentType: 'text/html',
        url: 'https://example.com/page.html',
      },
    }),
  })
  fireEvent.click(await screen.findByRole('button', { name: 'page.html' }))
  await vi.waitFor(() =>
    expect(open).toHaveBeenCalledExactlyOnceWith(
      'https://example.com/page.html',
      '_blank',
      'noopener,noreferrer',
    ),
  )
})

it('reports a blocked attachment URL instead of opening it', async () => {
  const open = vi.spyOn(window, 'open').mockImplementation(() => null)
  mountInspector(withAttachment('text/html', 'page.html'), {
    resolveAttachment: async () => ({
      ok: true,
      value: {
        ref: ITEM_DETAIL.attachments!.items[0]!.ref,
        kind: 'url',
        title: 'page.html',
        contentType: 'text/html',
        url: 'javascript:alert(1)',
      },
    }),
  })
  fireEvent.click(await screen.findByRole('button', { name: 'page.html' }))
  expect((await screen.findByRole('status')).textContent).toBe(mockT('readErrorUrlBlocked'))
  expect(open).not.toHaveBeenCalled()
})

it('shows the resolution failure in the attachment row', async () => {
  mountInspector(withAttachment('application/pdf', 'paper.pdf'), {
    resolveAttachment: async () => ({
      ok: false,
      error: new RemoteError('zotero/unexpected', 'The attachment is unavailable.', {
        code: 'ZOTERO_NOT_FOUND',
      }),
    }),
  })
  fireEvent.click(await screen.findByRole('button', { name: 'paper.pdf' }))
  expect((await screen.findByRole('status')).textContent).toBe('The attachment is unavailable.')
})

it('leaves unsupported attachments as plain rows', async () => {
  mountInspector(withAttachment('application/zip', 'archive.zip'))
  expect(await screen.findByText('archive.zip')).toBeTruthy()
  expect(screen.queryByRole('button', { name: 'archive.zip' })).toBeNull()
})

it('leaves a supported attachment inert when the session has no resolution seat', async () => {
  mountInspector(withAttachment('application/pdf', 'paper.pdf'))
  expect(await screen.findByText('paper.pdf')).toBeTruthy()
  expect(screen.queryByRole('button', { name: 'paper.pdf' })).toBeNull()
})

it('resolves a local file without opening anything when no seat is available', async () => {
  const resolveAttachment = vi.fn(async () => ({
    ok: true as const,
    value: fileLocation('/tmp/paper.pdf'),
  }))
  mountInspector(withAttachment('application/pdf', 'paper.pdf'), { resolveAttachment })
  fireEvent.click(await screen.findByRole('button', { name: 'paper.pdf' }))
  await vi.waitFor(() => expect(resolveAttachment).toHaveBeenCalledOnce())
  expect(screen.queryByRole('status')).toBeNull()
})
