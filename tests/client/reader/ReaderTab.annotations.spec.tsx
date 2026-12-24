// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { RemoteError } from '@deepseek-ai/dsh-typert-protocol'
import { brandString } from '@deepseek-ai/dsh-brand'
import type { TabId } from '@deepseek-ai/dsh-client-ui-sidebar-right/client'
import { ZOTERO_WRITE_APPROVAL_UNAVAILABLE } from '../../../src/error-codes.ts'
import { ReaderTab, type ReaderTabFace } from '../../../src/client/reader/ReaderTab.tsx'
import { sessionOf } from '../helpers/sources-tab-harness.tsx'
import { deferred } from '../../helpers/sync.ts'
import { pdfRuntime, propsOf, REF, SESSION, t } from './support/reader-tab.ts'

afterEach(cleanup)

it.each([
  { action: 'annotationEdit', state: 'visible' },
  { action: 'annotationDelete', state: 'visible' },
  { action: 'annotationDelete', state: 'hidden' },
  { action: 'annotationDelete', state: 'closed' },
] as const)(
  'restores focus after canceling $action only if the owning Reader is visible ($state)',
  async ({ action, state }) => {
    const annotations = vi.fn<ReaderTabFace['annotations']>().mockResolvedValue({
      total: 1,
      returned: 1,
      offset: 0,
      limit: 50,
      userWriteEnabled: true,
      items: [
        {
          ref: 'zotero://user/0/annotation/ANNO0001',
          version: 10,
          type: 'highlight',
          text: 'Shared annotation',
        },
      ],
    })
    const props = propsOf({ annotations })
    const info = props.useTabInfo()
    const owner = render(<ReaderTab {...props} />)
    const other = render(
      <ReaderTab
        {...props}
        useTabInfo={() => ({ ...info, tab: { ...info.tab, id: brandString<TabId>('tab-2') } })}
      />,
    )
    const first = within(owner.container)
    const second = within(other.container)
    for (const reader of [first, second]) {
      fireEvent.click(await reader.findByRole('button', { name: t('annotations') }))
      await reader.findByRole('button', { name: t(action) })
    }
    fireEvent.click(first.getByRole('button', { name: t(action) }))
    fireEvent.click(first.getByRole('button', { name: t('cancel') }))

    if (state === 'hidden') {
      owner.rerender(
        <ReaderTab
          {...props}
          useTabInfo={() => ({ ...info, tab: { ...info.tab, visible: false } })}
        />,
      )
    } else if (state === 'closed') {
      owner.unmount()
    }
    const outside = second.getByRole('button', { name: t('annotations') })
    if (state !== 'visible') outside.focus()
    // Run the focus callback already queued by the cancel action.
    await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()))
    expect(document.activeElement).toBe(
      state === 'visible' ? first.getByRole('button', { name: t(action) }) : outside,
    )
  },
)

it('retries the failed annotation page in place and reconciles overlapping rows', async () => {
  const first = { ref: 'zotero://user/0/annotation/ANNO0001', type: 'highlight', text: 'First' }
  const second = { ref: 'zotero://user/0/annotation/ANNO0002', type: 'underline', text: 'Second' }
  const updated = { ...first, text: 'First updated' }
  const page = { total: 2, returned: 1, offset: 0, limit: 50, userWriteEnabled: false }
  const annotations = vi
    .fn<ReaderTabFace['annotations']>()
    .mockResolvedValueOnce({ ...page, items: [first], nextOffset: 1 })
    .mockRejectedValueOnce(new Error('Interrupted'))
    .mockResolvedValueOnce({ ...page, items: [updated, second], returned: 2, offset: 1 })
  const runtime = pdfRuntime()
  render(<ReaderTab {...propsOf({ annotations, load: async () => runtime })} />)
  fireEvent.click(await screen.findByRole('button', { name: t('annotations') }))
  const panel = within(screen.getByRole('complementary', { name: t('annotations') }))
  expect(await panel.findByText('First')).toBeTruthy()
  fireEvent.click(panel.getByRole('button', { name: t('more') }))

  expect((await panel.findByRole('alert')).textContent).toBe(t('annotationFailed'))
  expect(panel.getByText('First')).toBeTruthy()
  fireEvent.click(panel.getByRole('button', { name: t('retry') }))

  expect(await panel.findByText('Second')).toBeTruthy()
  expect(panel.queryByText('First', { exact: true })).toBeNull()
  expect(panel.getAllByText('First updated')).toHaveLength(1)
  expect(panel.queryByRole('alert')).toBeNull()
  expect(annotations.mock.calls.map(([request]) => request)).toEqual([
    expect.objectContaining({ sessionId: SESSION, ref: REF, offset: 0 }),
    expect.objectContaining({ sessionId: SESSION, ref: REF, offset: 1 }),
    expect.objectContaining({ sessionId: SESSION, ref: REF, offset: 1 }),
  ])
  await vi.waitFor(() =>
    expect(runtime.controls.setAnnotations).toHaveBeenLastCalledWith([updated, second]),
  )

  const types = within(panel.getByRole('group', { name: t('filter') }))
  fireEvent.click(types.getByRole('button', { name: t('underline') }))
  expect(types.getByRole('button', { name: t('underline'), pressed: true })).toBeTruthy()
  expect(panel.queryByText('First updated')).toBeNull()
  expect(runtime.controls.setAnnotations).toHaveBeenLastCalledWith([second])

  fireEvent.click(types.getByRole('button', { name: t('allTypes') }))
  expect(panel.getByText('First updated')).toBeTruthy()
  expect(runtime.controls.setAnnotations).toHaveBeenLastCalledWith([updated, second])
})

it('drops an in-flight annotation page on permission loss and reads a fresh page when access returns', async () => {
  const firstRead = deferred<AbortSignal>()
  const stale = deferred<Awaited<ReturnType<ReaderTabFace['annotations']>>>()
  const row = {
    ref: 'zotero://user/0/annotation/ANNO0001',
    type: 'highlight',
    text: 'Current annotation',
  }
  const page = { total: 1, returned: 1, offset: 0, limit: 50, userWriteEnabled: false }
  const annotations = vi
    .fn<ReaderTabFace['annotations']>()
    .mockImplementationOnce((_request, signal) => {
      firstRead.resolve(signal)
      return stale.promise
    })
    .mockResolvedValueOnce({ ...page, items: [row] })
  const runtime = pdfRuntime()
  const props = propsOf({ annotations, load: async () => runtime })
  const view = render(<ReaderTab {...props} />)
  const signal = await firstRead.promise
  fireEvent.click(screen.getByRole('button', { name: t('annotations') }))

  view.rerender(
    <ReaderTab {...props} useRemoteAccess={(method) => method !== 'zotero/readerAnnotations'} />,
  )
  expect(signal.aborted).toBe(true)
  expect(screen.queryByRole('complementary', { name: t('annotations') })).toBeNull()
  expect(runtime.controls.setAnnotations).toHaveBeenLastCalledWith([])

  view.rerender(<ReaderTab {...props} />)
  expect(await screen.findByText(row.text)).toBeTruthy()
  await act(async () => stale.resolve({ ...page, items: [{ ...row, text: 'Revoked annotation' }] }))
  expect(screen.queryByText('Revoked annotation')).toBeNull()
  expect(runtime.controls.setAnnotations).toHaveBeenLastCalledWith([row])
  expect(annotations).toHaveBeenCalledTimes(2)
})

it('aborts a pending annotation edit on close and ignores its late receipt', async () => {
  const ref = 'zotero://user/0/annotation/ANNO0001'
  const annotations = vi.fn<ReaderTabFace['annotations']>().mockResolvedValue({
    total: 1,
    returned: 1,
    offset: 0,
    limit: 50,
    userWriteEnabled: true,
    items: [{ ref, version: 10, type: 'highlight', text: 'Excerpt' }],
  })
  const receipt = deferred<Awaited<ReturnType<ReaderTabFace['updateAnnotation']>>>()
  const updateAnnotation = vi
    .fn<ReaderTabFace['updateAnnotation']>()
    .mockReturnValue(receipt.promise)
  const props = propsOf({ annotations, updateAnnotation })
  const view = render(<ReaderTab {...props} />)
  fireEvent.click(await screen.findByRole('button', { name: t('annotations') }))
  fireEvent.click(await screen.findByRole('button', { name: t('annotationEdit') }))
  fireEvent.change(screen.getByRole('textbox', { name: t('annotationComment') }), {
    target: { value: 'Pending edit' },
  })
  fireEvent.click(screen.getByRole('button', { name: t('annotationSave') }))
  const signal = updateAnnotation.mock.calls[0]![1]
  expect(signal.aborted).toBe(false)

  view.unmount()
  expect(signal.aborted).toBe(true)
  await act(async () => receipt.resolve({ kind: 'applied', message: 'Late receipt' }))
  expect(annotations).toHaveBeenCalledOnce()
  expect(updateAnnotation).toHaveBeenCalledOnce()
})

it('keeps the failed annotation notice while a retry read is pending', async () => {
  const pending = deferred<Awaited<ReturnType<ReaderTabFace['annotations']>>>()
  const annotations = vi
    .fn<ReaderTabFace['annotations']>()
    .mockRejectedValueOnce(new Error('annotation read interrupted'))
    .mockReturnValueOnce(pending.promise)
  render(<ReaderTab {...propsOf({ annotations, load: async () => pdfRuntime() })} />)
  fireEvent.click(await screen.findByRole('button', { name: t('annotations') }))
  const panel = within(screen.getByRole('complementary', { name: t('annotations') }))
  expect((await panel.findByRole('alert')).textContent).toBe(t('annotationFailed'))
  fireEvent.click(panel.getByRole('button', { name: t('retry') }))
  await vi.waitFor(() => expect(annotations).toHaveBeenCalledTimes(2))
  expect(panel.getAllByRole('alert')).toHaveLength(1)
  const busy = panel.getByRole('button', { name: t('retry') }) as HTMLButtonElement
  expect(busy.disabled).toBe(true)
  expect(busy.getAttribute('aria-busy')).toBe('true')
  expect(panel.queryByText(t('annotationEmpty'))).toBeNull()

  await act(async () => {
    pending.resolve({
      total: 1,
      returned: 1,
      offset: 0,
      limit: 50,
      userWriteEnabled: false,
      items: [
        {
          ref: 'zotero://user/0/annotation/ANNO0001',
          type: 'highlight',
          text: 'Recovered annotation',
        },
      ],
    })
  })
  expect(await panel.findByText('Recovered annotation')).toBeTruthy()
  expect(panel.queryByRole('alert')).toBeNull()
})

it('keeps owner annotation editing available without an active conversation', async () => {
  const ref = 'zotero://user/0/annotation/ANNO0001'
  const annotations = vi.fn<ReaderTabFace['annotations']>().mockResolvedValue({
    total: 1,
    returned: 1,
    offset: 0,
    limit: 50,
    userWriteEnabled: true,
    items: [{ ref, version: 10, type: 'highlight', text: 'Excerpt', comment: 'Original comment' }],
  })
  const refusal = new RemoteError(
    'zotero/write',
    'Approval requires an active conversation turn.',
    { code: ZOTERO_WRITE_APPROVAL_UNAVAILABLE },
  )
  const updateAnnotation = vi.fn<ReaderTabFace['updateAnnotation']>().mockRejectedValueOnce(refusal)
  const props = propsOf({ annotations, updateAnnotation })
  props.useSession = (select) => select(sessionOf({ blank: true }))
  render(<ReaderTab {...props} />)
  fireEvent.click(await screen.findByRole('button', { name: t('annotations') }))
  fireEvent.click(await screen.findByRole('button', { name: t('annotationEdit') }))
  const comment = screen.getByRole<HTMLTextAreaElement>('textbox', { name: t('annotationComment') })
  fireEvent.change(comment, { target: { value: 'Keep this editable comment' } })
  const save = screen.getByRole<HTMLButtonElement>('button', { name: t('annotationSave') })
  fireEvent.click(save)
  await vi.waitFor(() =>
    expect(props.notify).toHaveBeenLastCalledWith(t('writeApprovalUnavailable')),
  )
  expect(comment.value).toBe('Keep this editable comment')
  expect(save.matches(':disabled')).toBe(false)
  expect(annotations).toHaveBeenCalledOnce()
  expect(updateAnnotation).toHaveBeenCalledExactlyOnceWith(
    {
      sessionId: SESSION,
      ref,
      expectedVersion: 10,
      set: { annotationComment: 'Keep this editable comment' },
    },
    expect.any(AbortSignal),
  )
})

it('reconciles an unverified deletion by refreshing the annotation list without submitting twice', async () => {
  const ref = 'zotero://user/0/annotation/ANNO0001'
  const row = { ref, version: 10, type: 'underline', text: 'Pending removal' }
  const page = { offset: 0, limit: 50, userWriteEnabled: true }
  const annotations = vi
    .fn<ReaderTabFace['annotations']>()
    .mockResolvedValueOnce({ ...page, total: 1, returned: 1, items: [row] })
    .mockResolvedValueOnce({ ...page, total: 0, returned: 0, items: [] })
  const message = 'Zotero accepted deletion, but the immediate readback failed.'
  const deleteAnnotation = vi.fn<ReaderTabFace['deleteAnnotation']>().mockResolvedValue({
    kind: 'committed-unverified',
    message,
  })
  const props = propsOf({ annotations, deleteAnnotation })
  render(<ReaderTab {...props} />)
  fireEvent.click(await screen.findByRole('button', { name: t('annotations') }))
  fireEvent.click(await screen.findByRole('button', { name: t('annotationDelete') }))
  fireEvent.click(screen.getByRole('button', { name: t('annotationDeleteConfirm') }))

  await vi.waitFor(() => expect(props.notify).toHaveBeenLastCalledWith(message, undefined))
  await waitFor(() => expect(screen.queryByText(row.text)).toBeNull())
  expect(screen.queryByRole('button', { name: t('annotationDeleteConfirm') })).toBeNull()
  expect(deleteAnnotation).toHaveBeenCalledExactlyOnceWith(
    { sessionId: SESSION, ref, expectedVersion: row.version },
    expect.any(AbortSignal),
  )
  expect(annotations).toHaveBeenCalledTimes(2)
})

it('asks which overlapping native mark to select and keeps selection in sync with the PDF overlay', async () => {
  const first = {
    ref: 'zotero://user/0/annotation/ANNO0001',
    type: 'highlight',
    text: 'First mark',
    color: '#ffd400',
    pageLabel: 'iv',
    position: { pageIndex: 1, rects: [{ x: 10, y: 20, width: 30, height: 8 }] },
  }
  const second = {
    ...first,
    ref: 'zotero://user/0/annotation/ANNO0002',
    type: 'underline',
    text: '',
  }
  const annotations = vi.fn<ReaderTabFace['annotations']>().mockResolvedValue({
    total: 2,
    returned: 2,
    offset: 0,
    limit: 50,
    userWriteEnabled: false,
    items: [first, second],
  })
  const runtime = pdfRuntime(undefined, { count: 2 })
  render(<ReaderTab {...propsOf({ annotations, load: async () => runtime })} />)
  await screen.findByRole('textbox', { name: t('page') })
  await vi.waitFor(() =>
    expect(runtime.controls.setAnnotations).toHaveBeenLastCalledWith([first, second]),
  )
  const pick = runtime.mountPdf.mock.lastCall?.[5]?.onAnnotationPick
  act(() => pick?.([first.ref, second.ref]))
  const choices = within(screen.getByRole('group', { name: t('annotationOverlap') }))
  expect(choices.getByRole('button', { name: first.text })).toBeTruthy()
  fireEvent.click(choices.getByRole('button', { name: t('underline') }))
  expect(runtime.controls.setSelectedAnnotation).toHaveBeenLastCalledWith(second.ref)

  const panel = within(screen.getByRole('complementary', { name: t('annotations') }))
  const pageName = t('annotationPage', { label: 'iv', page: 2 })
  expect(panel.getByRole('button', { name: pageName, pressed: true })).toBeTruthy()
  expect(runtime.controls.revealAnnotation).not.toHaveBeenCalled()
  fireEvent.click(panel.getByText(first.text))
  expect(runtime.controls.revealAnnotation).toHaveBeenLastCalledWith(first.ref)
  expect(runtime.controls.setSelectedAnnotation).toHaveBeenLastCalledWith(first.ref)
  fireEvent.click(panel.getByRole('button', { name: pageName, pressed: false }))
  expect(runtime.controls.revealAnnotation).toHaveBeenLastCalledWith(second.ref)
  expect(runtime.controls.setSelectedAnnotation).toHaveBeenLastCalledWith(second.ref)
})
