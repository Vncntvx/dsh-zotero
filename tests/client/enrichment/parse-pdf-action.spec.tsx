// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { RemoteError } from '@deepseek-ai/dsh-typert-protocol'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { ParsePdfAction } from '../../../src/client/enrichment/ParsePdfAction.tsx'
import { PdfActions } from '../../../src/client/components/library/PdfActions.tsx'
import type { ZoteroAttachmentRowView } from '../../../src/contract.ts'
import { attachmentRef } from '../../helpers/server/keys.ts'
import { mockT } from '../helpers/mock-translate.ts'
import type { ParsedArtifactRead } from '../../../src/client/parsed-documents.ts'
import { probeFace } from '../helpers/parse-ports.ts'

afterEach(cleanup)

const PDF: ZoteroAttachmentRowView = {
  ref: attachmentRef(),
  title: 'Selected PDF',
  contentType: 'application/pdf',
}
const OTHER: ZoteroAttachmentRowView = {
  ref: attachmentRef('OTHERAT1'),
  title: 'Supplement PDF',
  contentType: 'application/pdf',
}
const SESSION = 'parse-session'

type ParseCommand = (attachment: ZoteroAttachmentRowView) => void

function mount(
  read: ParsedArtifactRead | undefined,
  attachments: readonly ZoteroAttachmentRowView[] = [PDF],
) {
  const onParse = vi.fn<ParseCommand>()
  const onOpenParsed = vi.fn<ParseCommand>()
  render(
    <ParsePdfAction
      t={mockT}
      sessionId={SESSION}
      attachments={attachments}
      {...(read !== undefined ? { read } : {})}
      onParse={onParse}
      onOpenParsed={onOpenParsed}
    />,
  )
  return { onParse, onOpenParsed }
}

describe('the item parse action', () => {
  it('submits a parse while no artifact exists', async () => {
    const { onParse, onOpenParsed } = mount(probeFace().read)
    await act(async () => {})
    const button = screen.getByRole('button', {
      name: mockT('libraryParsePdfNamed', { title: 'Selected PDF' }),
    })
    expect(button.textContent).toContain(mockT('libraryParsePdf'))
    fireEvent.click(button)
    expect(onParse).toHaveBeenCalledWith(PDF)
    expect(onOpenParsed).not.toHaveBeenCalled()
  })

  it('becomes a read action once an artifact exists and opens its tab', async () => {
    const { read } = probeFace({ ready: new Set([PDF.ref]) })
    const { onParse, onOpenParsed } = mount(read)
    await act(async () => {})
    const button = screen.getByRole('button', {
      name: mockT('libraryParsedResultNamed', { title: 'Selected PDF' }),
    })
    expect(button.textContent).toContain(mockT('libraryParsedView'))
    fireEvent.click(button)
    expect(onOpenParsed).toHaveBeenCalledWith(PDF)
    expect(onParse).not.toHaveBeenCalled()
    expect(read.mock.calls.map(([request]) => request.op)).toEqual(['probe'])
  })

  it('falls back to the submit action without read access', async () => {
    const { onParse } = mount(undefined)
    await act(async () => {})
    fireEvent.click(
      screen.getByRole('button', {
        name: mockT('libraryParsePdfNamed', { title: 'Selected PDF' }),
      }),
    )
    expect(onParse).toHaveBeenCalledWith(PDF)
  })

  it('treats an unreadable probe as absence, not as an error banner', async () => {
    const read = vi.fn<ParsedArtifactRead>().mockResolvedValue({
      ok: false,
      error: new RemoteError('zotero/enrichment', 'Probe failed', {
        code: 'ZOTERO_ENRICHMENT_TASK_FAILED',
      }),
    })
    mount(read)
    await act(async () => {})
    expect(screen.queryByRole('alert')).toBeNull()
    expect(
      screen.getByRole('button', {
        name: mockT('libraryParsePdfNamed', { title: 'Selected PDF' }),
      }),
    ).toBeDefined()
  })

  it('falls back to the submit action when the probe rejects', async () => {
    const read = vi.fn(async () => {
      throw new Error('Probe unreachable')
    })
    const { onParse } = mount(read)
    await act(async () => {})
    expect(screen.queryByRole('alert')).toBeNull()
    fireEvent.click(
      screen.getByRole('button', {
        name: mockT('libraryParsePdfNamed', { title: 'Selected PDF' }),
      }),
    )
    expect(onParse).toHaveBeenCalledWith(PDF)
  })

  it('re-probes every PDF when the revision changes', async () => {
    const { read } = probeFace()
    const view = (revision?: number) => (
      <ParsePdfAction
        t={mockT}
        sessionId={SESSION}
        attachments={[PDF, OTHER]}
        read={read}
        {...(revision !== undefined ? { revision } : {})}
        onParse={vi.fn()}
      />
    )
    const { rerender } = render(view())
    await act(async () => {})
    rerender(view())
    expect(read).toHaveBeenCalledTimes(1)
    rerender(view(1))
    await act(async () => {})
    expect(read).toHaveBeenCalledTimes(2)
  })

  it('switches the inspector action back to parse when the provider reports a discard', async () => {
    const ready = new Set([PDF.ref])
    const { read, documents } = probeFace({ ready })
    const onParse = vi.fn()
    render(
      <PdfActions
        t={mockT}
        attachments={[PDF]}
        parse={{ sessionId: SESSION, read, documents, onParse, onOpenParsed: vi.fn() }}
      />,
    )
    await act(async () => {})
    expect(screen.getByText(mockT('libraryParsedView'))).toBeDefined()
    ready.clear()
    await act(async () => documents.discarded(SESSION, 'b'.repeat(64)))
    expect(read).toHaveBeenCalledTimes(2)
    fireEvent.click(screen.getByText(mockT('libraryParsePdf')))
    expect(onParse).toHaveBeenCalledWith(PDF)
  })

  it('asks which PDF to parse when the item carries several', async () => {
    const { read } = probeFace()
    const { onParse } = mount(read, [PDF, OTHER])
    await act(async () => {})
    expect(read).toHaveBeenCalledTimes(1)
    expect(read.mock.calls[0]![0]).toMatchObject({ op: 'probe', refs: [PDF.ref, OTHER.ref] })
    fireEvent.click(screen.getByRole('button', { name: mockT('libraryParsePdfAny') }))
    await act(async () => {})
    expect(screen.getByRole('heading', { name: mockT('libraryPickPdf') })).toBeDefined()
    fireEvent.click(
      screen.getByRole('button', { name: `${OTHER.title} ${mockT('libraryParsePdfAny')}` }),
    )
    expect(onParse).toHaveBeenCalledWith(OTHER)
  })

  it('marks the parsed PDF in the chooser and opens its tab', async () => {
    const { read } = probeFace({ ready: new Set([OTHER.ref]) })
    const { onParse, onOpenParsed } = mount(read, [PDF, OTHER])
    await act(async () => {})
    fireEvent.click(screen.getByRole('button', { name: mockT('libraryParsedView') }))
    await act(async () => {})
    expect(screen.getByRole('heading', { name: mockT('libraryPickPdf') })).toBeDefined()
    expect(
      screen.getByRole('button', { name: `${PDF.title} ${mockT('libraryParsePdfAny')}` }),
    ).toBeDefined()
    fireEvent.click(
      screen.getByRole('button', { name: `${OTHER.title} ${mockT('libraryParsedView')}` }),
    )
    expect(onOpenParsed).toHaveBeenCalledWith(OTHER)
    expect(onParse).not.toHaveBeenCalled()
  })

  it('renders nothing for an item without a PDF', async () => {
    const { container } = render(
      <ParsePdfAction
        t={mockT}
        sessionId={SESSION}
        attachments={[]}
        onParse={vi.fn<ParseCommand>()}
      />,
    )
    await act(async () => {})
    expect(container.innerHTML).toBe('')
  })

  it('submits the chosen PDF when no tab viewer is available', async () => {
    const { read } = probeFace({ ready: new Set([PDF.ref, OTHER.ref]) })
    const onParse = vi.fn()
    render(
      <ParsePdfAction
        t={mockT}
        sessionId={SESSION}
        attachments={[PDF, OTHER]}
        read={read}
        onParse={onParse}
      />,
    )
    await act(async () => {})
    fireEvent.click(screen.getByRole('button', { name: mockT('libraryParsedView') }))
    await act(async () => {})
    fireEvent.click(
      screen.getByRole('button', { name: `${PDF.title} ${mockT('libraryParsedView')}` }),
    )
    expect(onParse).toHaveBeenCalledWith(PDF)
  })
})
