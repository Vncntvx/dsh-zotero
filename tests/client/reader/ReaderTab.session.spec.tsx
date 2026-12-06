// @vitest-environment jsdom
/**
 * The Reader's session identity comes from the slot prop. A TabRecord carries
 * no `sessionId`; resolution and byte reads use the slot's session.
 * @module tests/client/reader/ReaderTab.session
 */

import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { ReaderTab, type ReaderTabFace } from '../../../src/client/reader/ReaderTab.tsx'
import { readerAddress } from '../../../src/client/reader/address.ts'
import { readerZh } from '../../../src/client/reader/locales.ts'
import type { mountPdf as mountPdfRuntime } from '../../../src/client/reader/pdf-runtime.ts'

import {
  menuService,
  openSelectionMenu,
  pdfRuntime,
  propsOf,
  REF,
  runSelectionAction,
  selectionActions,
  SESSION,
  t,
} from './support/reader-tab.ts'

afterEach(() => {
  cleanup()
  vi.clearAllMocks()
})

describe('ReaderTab session identity', () => {
  it('opens the document when the address session matches the slot session prop', () => {
    // A real TabRecord has no sessionId. Rendering must not gate on that missing
    // field, otherwise every reader tab shows the permanent unavailable notice.
    render(<ReaderTab {...propsOf()} />)
    expect(screen.queryByText(readerZh.unavailable)).toBeNull()
  })

  it('refuses an address that belongs to a different session', () => {
    render(<ReaderTab {...propsOf({}, readerAddress('another-session', REF))} />)
    expect(screen.getByText(readerZh.unavailable)).toBeTruthy()
  })

  it('reads the attachment bytes with the slot session id', async () => {
    const read = vi.fn<ReaderTabFace['read']>(async () => new Uint8Array())
    render(<ReaderTab {...propsOf({ read })} />)
    await act(async () => {})
    expect(read).toHaveBeenCalled()
    expect(read.mock.calls[0]?.[0]).toBe(SESSION)
  })

  it('keeps the printed folio and the physical page count in the toolbar', async () => {
    // The top bar is steered by the physical page alone; a journal folio is
    // citation context and sits with the section instead of widening the bar.
    const runtime = pdfRuntime(undefined, {
      page: 4,
      count: 21,
      label: '190',
      sectionTitle: 'Introduction',
    })
    render(<ReaderTab {...propsOf({ load: async () => runtime })} />)
    await act(async () => {})

    expect(
      screen.getByRole('form', { name: t('pagePosition', { page: 4, count: 21 }) }),
    ).toBeTruthy()
    expect(screen.getByText(t('pageCount', { count: 21 }))).toBeTruthy()
    const printed = screen.getByText('p.190')
    expect(printed.closest('[role="toolbar"]')).toBeTruthy()
    expect(printed.getAttribute('title')).toContain(t('currentSection', { title: 'Introduction' }))
  })

  it('filters annotation rows by their normalized Zotero color', async () => {
    const annotations = vi.fn<ReaderTabFace['annotations']>(async () => ({
      total: 2,
      returned: 2,
      offset: 0,
      limit: 50,
      userWriteEnabled: false,
      items: [
        { ref: 'yellow', type: 'highlight', color: '#FFD400', text: 'yellow passage' },
        { ref: 'red', type: 'highlight', color: '#ff0000', text: 'red passage' },
      ],
    })) as unknown as ReaderTabFace['annotations']
    render(<ReaderTab {...propsOf({ annotations })} />)
    await act(async () => {})
    fireEvent.click(screen.getByRole('button', { name: readerZh.annotations }))

    fireEvent.click(
      screen.getByRole('button', {
        name: readerZh.filterColorValue.replace('{color}', '#ff0000'),
      }),
    )

    expect(screen.getByText('red passage')).toBeTruthy()
    expect(screen.queryByText('yellow passage')).toBeNull()
  })

  it('submits a Reader edit once with the displayed version and refreshes after a conflict', async () => {
    const ref = 'zotero://user/0/annotation/ANNO0001'
    const annotations = vi
      .fn<ReaderTabFace['annotations']>()
      .mockResolvedValueOnce({
        total: 1,
        returned: 1,
        offset: 0,
        limit: 50,
        userWriteEnabled: true,
        items: [
          {
            ref,
            version: 10,
            type: 'highlight',
            text: 'quoted passage',
            comment: 'old comment',
            tags: ['Previous'],
          },
        ],
      })
      .mockResolvedValue({
        total: 1,
        returned: 1,
        offset: 0,
        limit: 50,
        userWriteEnabled: true,
        items: [
          {
            ref,
            version: 11,
            type: 'highlight',
            text: 'quoted passage',
            comment: 'current comment',
          },
        ],
      })
    const updateAnnotation = vi.fn<ReaderTabFace['updateAnnotation']>().mockResolvedValue({
      kind: 'failed',
      code: 'ZOTERO_WRITE_CONFLICT',
      message: 'Conflict',
    })
    const props = propsOf({ annotations, updateAnnotation })
    render(<ReaderTab {...props} />)
    await act(async () => {})
    fireEvent.click(screen.getByRole('button', { name: readerZh.annotations }))
    fireEvent.click(screen.getByRole('button', { name: readerZh.annotationEdit }))
    fireEvent.change(screen.getByLabelText(readerZh.annotationComment), { target: { value: '' } })
    fireEvent.change(screen.getByLabelText(readerZh.annotationAddTag), {
      target: { value: 'Review' },
    })
    fireEvent.click(screen.getByRole('checkbox', { name: 'Previous' }))
    fireEvent.click(screen.getByRole('button', { name: readerZh.annotationSave }))
    await act(async () => {})

    expect(updateAnnotation).toHaveBeenCalledExactlyOnceWith(
      {
        sessionId: SESSION,
        ref,
        expectedVersion: 10,
        set: { annotationComment: '' },
        tagChanges: { add: ['Review'], remove: ['Previous'] },
      },
      expect.any(AbortSignal),
    )
    expect(annotations).toHaveBeenCalledTimes(2)
    expect(props.notify).toHaveBeenLastCalledWith(readerZh.annotationConflict, undefined)
    expect(screen.getByText('current comment')).toBeTruthy()
  })

  it('submits a cross-page selection once and shows each page receipt', async () => {
    const pages = [0, 1, 2].map((pageIndex) => ({
      pageIndex,
      text: `Passage ${pageIndex + 1}`,
      pageLabel: String(pageIndex + 1),
      textOffset: 0,
      top: 25,
      rects: [{ x: 10, y: 20, width: 30, height: 12 }],
    }))
    const runtime = pdfRuntime(
      { text: pages.map(({ text }) => text).join('\n'), pages, canAnnotate: true },
      { count: pages.length },
    )
    const annotations = vi.fn<ReaderTabFace['annotations']>().mockResolvedValue({
      items: [],
      total: 0,
      returned: 0,
      limit: 50,
      offset: 0,
      userWriteEnabled: true,
    })
    const createAnnotations = vi.fn<ReaderTabFace['createAnnotations']>().mockResolvedValue({
      kind: 'settled',
      operation: 'createAnnotations',
      attachmentRef: `${REF}?server=fixture`,
      serverId: 'fixture',
      pages: [
        { pageIndex: 0, status: 'applied', ref: 'zotero://user/0/annotation/ANNO0001' },
        { pageIndex: 1, status: 'failed', message: 'Page refused' },
        { pageIndex: 2, status: 'committed-unverified' },
      ],
    })
    const menu = menuService()
    const props = propsOf({
      load: async () => runtime,
      annotations,
      createAnnotations,
      contextMenus: menu.contextMenus,
    })
    render(<ReaderTab {...props} />)

    await act(async () => {})
    await act(async () => {
      runSelectionAction(menu, runtime, 'underline')
    })
    fireEvent.change(screen.getByLabelText(readerZh.annotationComment), {
      target: { value: 'Compare with the results' },
    })
    const form = screen.getByRole('form', { name: readerZh.addUnderline })
    fireEvent.submit(form)
    fireEvent.submit(form)
    await act(async () => {})

    expect(createAnnotations).toHaveBeenCalledExactlyOnceWith(
      {
        sessionId: SESSION,
        ref: REF,
        file: {
          path: 'papers/paper.pdf',
          absolutePath: '/library/papers/paper.pdf',
          version: 'v1',
          length: 128,
          fingerprint: 'fingerprint',
        },
        type: 'underline',
        pages,
        color: '#ffd400',
        comment: 'Compare with the results',
      },
      expect.any(AbortSignal),
    )
    expect(props.notify).toHaveBeenCalledWith(t('annotationCreated', { page: 1 }), 'success')
    expect(
      screen.getByText(t('annotationCreateFailed', { page: 2, message: 'Page refused' })),
    ).toBeTruthy()
    const statusText = screen.getByRole('status').textContent ?? ''
    expect(statusText).toContain(t('annotationCreateUnverified', { page: 3 }))
    expect(statusText).toContain(`${REF}?server=fixture`)
    expect(statusText).toContain('fixture')
    expect(annotations).toHaveBeenCalledTimes(2)
  })

  it('keeps the selection out of the page layout and opens it on right-click', async () => {
    const menu = menuService()
    const runtime = pdfRuntime({
      text: 'Passage',
      pages: [
        {
          pageIndex: 0,
          text: 'Passage',
          pageLabel: '1',
          textOffset: 0,
          top: 25,
          rects: [{ x: 10, y: 20, width: 30, height: 12 }],
        },
      ],
      canAnnotate: false,
      nearBottom: true,
    })
    render(
      <ReaderTab {...propsOf({ load: async () => runtime, contextMenus: menu.contextMenus })} />,
    )
    await act(async () => {})

    expect(screen.queryByRole('button', { name: readerZh.copy })).toBeNull()
    openSelectionMenu(runtime)
    expect(selectionActions(menu).find(({ id }) => id === 'copy')).toBeTruthy()
    expect(screen.queryByRole('button', { name: readerZh.zoomOut })).toBeNull()
  })

  it('asks for deletion confirmation and removes the annotation after the result', async () => {
    const ref = 'zotero://user/0/annotation/ANNO0001'
    const page = { items: [], total: 0, returned: 0, offset: 0, limit: 50, userWriteEnabled: true }
    const annotations = vi
      .fn<ReaderTabFace['annotations']>()
      .mockResolvedValueOnce({
        ...page,
        total: 1,
        returned: 1,
        items: [{ ref, version: 10, type: 'underline', text: 'Extra mark' }],
      })
      .mockResolvedValue(page)
    const deleteAnnotation = vi.fn<ReaderTabFace['deleteAnnotation']>().mockResolvedValue({
      kind: 'applied',
      message: 'Deleted',
    })
    const props = propsOf({ annotations, deleteAnnotation })
    render(<ReaderTab {...props} />)
    await act(async () => {})
    fireEvent.click(screen.getByRole('button', { name: readerZh.annotations }))
    fireEvent.click(screen.getByRole('button', { name: readerZh.annotationDelete }))

    expect(screen.getByText(readerZh.annotationDeletePrompt)).toBeTruthy()
    expect(deleteAnnotation).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: readerZh.annotationDeleteConfirm }))
    await act(async () => {})

    expect(deleteAnnotation).toHaveBeenCalledExactlyOnceWith(
      { sessionId: SESSION, ref, expectedVersion: 10 },
      expect.any(AbortSignal),
    )
    expect(screen.queryByText('Extra mark')).toBeNull()
    expect(props.notify).toHaveBeenLastCalledWith('Deleted', 'success')
  })

  it('cancels an annotation edit on Escape and keeps the row on a native dropdown', async () => {
    const ref = 'zotero://user/0/annotation/ANNO0001'
    const annotations = vi.fn<ReaderTabFace['annotations']>().mockResolvedValue({
      items: [{ ref, version: 10, type: 'highlight', text: 'quoted passage' }],
      total: 1,
      returned: 1,
      offset: 0,
      limit: 50,
      userWriteEnabled: true,
    })
    render(<ReaderTab {...propsOf({ annotations })} />)
    await act(async () => {})
    fireEvent.click(screen.getByRole('button', { name: readerZh.annotations }))
    fireEvent.click(screen.getByRole('button', { name: readerZh.annotationEdit }))
    const form = screen.getByRole('form', { name: readerZh.annotationEdit })

    // An open native dropdown consumes Escape; the form stays mounted.
    fireEvent.keyDown(screen.getByLabelText(readerZh.annotationType), { key: 'Escape' })
    expect(screen.getByRole('form', { name: readerZh.annotationEdit })).toBeTruthy()

    fireEvent.keyDown(form, { key: 'Escape' })
    expect(screen.queryByRole('form', { name: readerZh.annotationEdit })).toBeNull()
  })

  it('marks the loading state as busy for assistive technology', () => {
    const runtime = {
      mountPdf: vi.fn<typeof mountPdfRuntime>(() => new Promise<never>(() => undefined)),
    }
    render(<ReaderTab {...propsOf({ load: async () => runtime })} />)

    expect(screen.getByRole('status').getAttribute('aria-busy')).toBe('true')
  })

  it.each([
    { count: 1, precision: 'region' },
    { count: 49, precision: 'page' },
  ])(
    'adds bounded $precision provenance to the draft without sending',
    async ({ count, precision }) => {
      const text = 'Selected passage only'
      const rects = Array.from({ length: count }, () => ({ x: 1, y: 2, width: 3, height: 4 }))
      const runtime = pdfRuntime(
        {
          text,
          pages: [{ pageIndex: 2, pageLabel: 'iii', rects, text, top: 4, textOffset: 2 }],
          canAnnotate: true,
        },
        { count: 3 },
      )
      const inputActions = {
        insertQuote: vi.fn<(text: string, quote: { body: string }) => boolean>(() => true),
        persistDraft: vi.fn(),
        submit: vi.fn(),
      }
      const menu = menuService()
      const props = propsOf({ load: async () => runtime, contextMenus: menu.contextMenus })
      render(<ReaderTab {...({ ...props, inputActions } as typeof props)} />)
      await screen.findByRole('textbox', { name: readerZh.page })
      await act(async () => {
        runSelectionAction(menu, runtime, 'quote')
      })
      const [draft, quote] = inputActions.insertQuote.mock.calls[0]!
      expect(draft).toContain(`${REF} · 物理页 3`)
      expect(quote.body).toBe(text)
      const provenance = JSON.parse(draft.split('\n\n').at(-1)!)
      expect(provenance).toMatchObject({
        attachmentRef: REF,
        fingerprint: 'fingerprint',
        sourceType: 'selection',
        precision,
        pages: [{ pageIndex: 2, pageLabel: 'iii' }],
      })
      expect(provenance.pages[0].rects).toEqual(precision === 'region' ? rects : undefined)
      expect(inputActions.persistDraft).toHaveBeenCalledOnce()
      expect(inputActions.submit).not.toHaveBeenCalled()
    },
  )
})
