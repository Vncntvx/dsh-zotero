// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { RemoteError } from '@deepseek-ai/dsh-typert-protocol'
import { ZOTERO_WRITE_APPROVAL_UNAVAILABLE } from '../../../src/error-codes.ts'
import { ReaderNoteMutation } from '../../../src/client/reader/ReaderNote.tsx'
import { readerEn } from '../../../src/client/reader/locales.ts'
import { createNoteDraftRepository, noteDraftKey } from '../../../src/client/reader/note-draft.ts'
import { deferred } from '../../helpers/sync.ts'
import { makeTranslate } from '../helpers/mock-translate.ts'

const ref = 'zotero://user/0/item/NOTE0001?server=instance-a'

beforeEach(() => sessionStorage.clear())
afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

function props(overrides: Partial<Parameters<typeof ReaderNoteMutation>[0]> = {}) {
  return {
    t: makeTranslate(readerEn),
    drafts: createNoteDraftRepository(),
    action: { operation: 'edit', sessionId: 'reader-session', ref, expectedVersion: 4 },
    initialRuns: [{ offset: 3, text: 'Zotero text' }],
    signal: new AbortController().signal,
    write: vi.fn().mockResolvedValue({ kind: 'applied', message: 'Saved' }),
    onApplied: vi.fn(),
    onCancel: vi.fn(),
    ...overrides,
  } satisfies Parameters<typeof ReaderNoteMutation>[0]
}

function editDraft() {
  fireEvent.change(screen.getByRole('textbox', { name: 'Edit text' }), {
    target: { value: 'Recovered draft' },
  })
}

it('recovers same-version text after closing and clears the draft after a verified save', async () => {
  const editor = props()
  const first = render(<ReaderNoteMutation {...editor} />)
  editDraft()
  await waitFor(() => expect(screen.getByRole('status').textContent).toBe(readerEn.noteDraftKept))
  first.unmount()
  expect(editor.write).not.toHaveBeenCalled()

  const reopened = render(<ReaderNoteMutation {...editor} />)
  expect(screen.getByRole<HTMLTextAreaElement>('textbox', { name: 'Edit text' }).value).toBe(
    'Recovered draft',
  )
  fireEvent.click(screen.getByRole('button', { name: readerEn.noteSave }))
  await act(async () => {})
  expect(editor.onApplied).toHaveBeenCalledExactlyOnceWith('Saved')
  expect(editor.write).toHaveBeenCalledExactlyOnceWith(
    {
      operation: 'edit',
      sessionId: 'reader-session',
      ref,
      expectedVersion: 4,
      edits: [{ offset: 3, text: 'Recovered draft' }],
    },
    expect.any(AbortSignal),
  )
  reopened.unmount()

  render(<ReaderNoteMutation {...editor} />)
  expect(screen.getByRole<HTMLTextAreaElement>('textbox', { name: 'Edit text' }).value).toBe(
    'Zotero text',
  )
})

it('keeps a stale draft copyable and requires discarding it before editing the new version', () => {
  const first = render(<ReaderNoteMutation {...props()} />)
  editDraft()
  first.unmount()

  const current = props({
    action: { operation: 'edit', sessionId: 'reader-session', ref, expectedVersion: 5 },
    initialRuns: [{ offset: 3, text: 'Concurrent change' }],
  })
  render(<ReaderNoteMutation {...current} />)
  const text = screen.getByRole<HTMLTextAreaElement>('textbox', { name: 'Edit text' })
  expect(text.value).toBe('Recovered draft')
  expect(text.readOnly).toBe(true)
  expect(screen.getByRole('alert').textContent).toBe(readerEn.noteDraftStale)
  fireEvent.submit(screen.getByRole('form', { name: readerEn.noteEdit }))
  expect(current.write).not.toHaveBeenCalled()

  fireEvent.click(screen.getByRole('button', { name: readerEn.noteDiscardDraft }))
  expect(screen.getByRole<HTMLTextAreaElement>('textbox', { name: 'Edit text' }).value).toBe(
    'Concurrent change',
  )
})

it('keeps an ambiguous create draft read-only when the editor reopens', async () => {
  const editor = props({
    action: { operation: 'create', sessionId: 'reader-session', ref },
    initialMarkdown: undefined,
    write: vi.fn().mockResolvedValue({ kind: 'committed-unverified', message: 'Check Zotero' }),
  })
  const first = render(<ReaderNoteMutation {...editor} />)
  fireEvent.change(screen.getByRole('textbox', { name: 'Markdown' }), {
    target: { value: 'A new note' },
  })
  fireEvent.click(screen.getByRole('button', { name: readerEn.noteSave }))
  await act(async () => {})
  first.unmount()

  render(<ReaderNoteMutation {...editor} />)
  expect(screen.getByRole('alert').textContent).toBe(readerEn.noteDraftUnverified)
  expect(screen.getByRole<HTMLTextAreaElement>('textbox', { name: 'Markdown' }).value).toBe(
    'A new note',
  )
  fireEvent.submit(screen.getByRole('form', { name: readerEn.noteCreate }))
  expect(editor.write).toHaveBeenCalledTimes(1)
})

it('recovers the latest edit and clears it after storage quota returns', async () => {
  const editor = props()
  const first = render(<ReaderNoteMutation {...editor} />)
  editDraft()
  const quota = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
    throw new DOMException('Quota reached', 'QuotaExceededError')
  })
  try {
    fireEvent.change(screen.getByRole('textbox', { name: 'Edit text' }), {
      target: { value: 'Latest edit kept in memory' },
    })
    await waitFor(() =>
      expect(screen.getByRole('status').textContent).toBe(readerEn.noteDraftMemory),
    )
    first.unmount()

    const reopened = render(<ReaderNoteMutation {...editor} />)
    expect(screen.getByRole<HTMLTextAreaElement>('textbox', { name: 'Edit text' }).value).toBe(
      'Latest edit kept in memory',
    )
    expect(screen.getByRole('status').textContent).toBe(readerEn.noteDraftMemory)
    quota.mockRestore()
    await act(async () => fireEvent.click(screen.getByRole('button', { name: readerEn.noteSave })))
    expect(editor.write).toHaveBeenCalledExactlyOnceWith(
      {
        operation: 'edit',
        sessionId: 'reader-session',
        ref,
        expectedVersion: 4,
        edits: [{ offset: 3, text: 'Latest edit kept in memory' }],
      },
      expect.any(AbortSignal),
    )
    reopened.unmount()

    render(<ReaderNoteMutation {...editor} />)
    expect(screen.getByRole<HTMLTextAreaElement>('textbox', { name: 'Edit text' }).value).toBe(
      'Zotero text',
    )
  } finally {
    quota.mockRestore()
  }
})

it('keeps a newer draft from another editor after the pending version is saved', async () => {
  const pending = deferred<{ kind: 'applied'; message: string }>()
  const editor = props({ write: vi.fn().mockReturnValue(pending.promise) })
  const first = render(<ReaderNoteMutation {...editor} />)
  const second = render(<ReaderNoteMutation {...editor} />)
  const firstEditor = within(first.container)
  const secondEditor = within(second.container)
  fireEvent.change(firstEditor.getByRole('textbox', { name: 'Edit text' }), {
    target: { value: 'Submitted text' },
  })
  fireEvent.click(firstEditor.getByRole('button', { name: readerEn.noteSave }))
  expect(editor.write).toHaveBeenCalledOnce()
  fireEvent.change(secondEditor.getByRole('textbox', { name: 'Edit text' }), {
    target: { value: 'Continue from another tab' },
  })
  await act(async () => pending.resolve({ kind: 'applied', message: 'Saved' }))
  expect(editor.onApplied).toHaveBeenCalledExactlyOnceWith('Saved')
  first.unmount()
  second.unmount()

  render(
    <ReaderNoteMutation
      {...editor}
      action={{ operation: 'edit', sessionId: 'reader-session', ref, expectedVersion: 5 }}
    />,
  )
  expect(screen.getByRole('alert').textContent).toBe(readerEn.noteDraftStale)
  const textarea = screen.getByRole<HTMLTextAreaElement>('textbox', { name: 'Edit text' })
  expect(textarea.value).toBe('Continue from another tab')
  expect(textarea.readOnly).toBe(true)
})

it('keeps an approval-unavailable draft editable without treating it as a submitted write', async () => {
  const refusal = new RemoteError(
    'zotero/write',
    'Approval requires an active conversation turn.',
    {
      code: ZOTERO_WRITE_APPROVAL_UNAVAILABLE,
    },
  )
  const editor = props({
    write: vi
      .fn()
      .mockRejectedValueOnce(refusal)
      .mockResolvedValueOnce({ kind: 'applied', message: 'Saved' }),
  })
  const first = render(<ReaderNoteMutation {...editor} />)
  editDraft()
  fireEvent.click(screen.getByRole('button', { name: readerEn.noteSave }))
  await screen.findByRole('alert')
  expect(screen.getByRole('alert').textContent).toBe(readerEn.writeApprovalUnavailable)
  first.unmount()

  render(<ReaderNoteMutation {...editor} />)
  const textarea = screen.getByRole<HTMLTextAreaElement>('textbox', { name: 'Edit text' })
  expect(textarea.value).toBe('Recovered draft')
  expect(textarea.readOnly).toBe(false)
  expect(screen.queryByText(readerEn.noteDraftUnverified)).toBeNull()
  await act(async () => fireEvent.click(screen.getByRole('button', { name: readerEn.noteSave })))
  expect(editor.onApplied).toHaveBeenCalledExactlyOnceWith('Saved')
})

it('keeps a corrupt stored draft untouched and clears it only when the user discards it', async () => {
  const key = noteDraftKey('reader-session', ref, 'edit')
  sessionStorage.setItem(key!, '{')
  const editor = props()
  render(<ReaderNoteMutation {...editor} />)

  expect(screen.getByRole<HTMLTextAreaElement>('textbox', { name: 'Edit text' }).value).toBe(
    'Zotero text',
  )
  expect(screen.getByRole('status').textContent).toBe(readerEn.noteDraftUnavailable)
  await act(async () => {})
  expect(sessionStorage.getItem(key!)).toBe('{')
  expect(editor.write).not.toHaveBeenCalled()

  fireEvent.click(screen.getByRole('button', { name: readerEn.noteDiscardDraft }))
  expect(sessionStorage.getItem(key!)).toBeNull()
  expect(screen.queryByRole('status')).toBeNull()
})

it('does not overwrite a corrupt create draft with the prefilled text', async () => {
  const key = noteDraftKey('reader-session', ref, 'create')
  sessionStorage.setItem(key!, 'not json')
  const editor = props({
    action: { operation: 'create', sessionId: 'reader-session', ref },
    initialRuns: [],
    initialMarkdown: 'Prefilled note',
  })
  render(<ReaderNoteMutation {...editor} />)

  expect(screen.getByRole<HTMLTextAreaElement>('textbox', { name: 'Markdown' }).value).toBe(
    'Prefilled note',
  )
  expect(screen.getByRole('status').textContent).toBe(readerEn.noteDraftUnavailable)
  await act(async () => {})
  expect(sessionStorage.getItem(key!)).toBe('not json')

  fireEvent.click(screen.getByRole('button', { name: readerEn.noteSave }))
  await act(async () => {})
  expect(editor.write).toHaveBeenCalledExactlyOnceWith(
    { operation: 'create', sessionId: 'reader-session', ref, markdown: 'Prefilled note' },
    expect.any(AbortSignal),
  )
})

it('reports unavailable storage without writing a replacement draft', async () => {
  vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
    throw new DOMException('Storage denied', 'SecurityError')
  })
  const setItem = vi.spyOn(Storage.prototype, 'setItem')
  const editor = props({
    action: { operation: 'create', sessionId: 'reader-session', ref },
    initialRuns: [],
    initialMarkdown: 'Prefilled note',
  })
  render(<ReaderNoteMutation {...editor} />)

  expect(screen.getByRole('status').textContent).toBe(readerEn.noteDraftUnavailable)
  expect(screen.getByRole<HTMLTextAreaElement>('textbox', { name: 'Markdown' }).value).toBe(
    'Prefilled note',
  )
  await act(async () => {})
  expect(setItem).not.toHaveBeenCalled()
})

it('stores the prefilled create draft on mount and submits a later edit', async () => {
  const key = noteDraftKey('reader-session', ref, 'create')!
  const editor = props({
    action: { operation: 'create', sessionId: 'reader-session', ref },
    initialRuns: [],
    initialMarkdown: 'Model response',
  })
  render(<ReaderNoteMutation {...editor} />)

  expect(screen.getByRole<HTMLTextAreaElement>('textbox', { name: 'Markdown' }).value).toBe(
    'Model response',
  )
  expect(sessionStorage.getItem(key)).toContain('Model response')
  fireEvent.change(screen.getByRole('textbox', { name: 'Markdown' }), {
    target: { value: 'Reviewed result' },
  })
  fireEvent.click(screen.getByRole('button', { name: readerEn.noteSave }))
  await act(async () => {})
  expect(editor.write).toHaveBeenCalledExactlyOnceWith(
    {
      operation: 'create',
      sessionId: 'reader-session',
      ref,
      markdown: 'Reviewed result',
    },
    expect.any(AbortSignal),
  )
})

it('cancels an unchanged edit and ignores an empty create', async () => {
  const edit = props({ onCancel: vi.fn() })
  render(<ReaderNoteMutation {...edit} />)
  fireEvent.click(screen.getByRole('button', { name: readerEn.noteSave }))
  await act(async () => {})
  expect(edit.onCancel).toHaveBeenCalledOnce()
  expect(edit.write).not.toHaveBeenCalled()

  cleanup()
  const create = props({
    action: { operation: 'create', sessionId: 'reader-session', ref },
    initialMarkdown: undefined,
    onCancel: vi.fn(),
  })
  render(<ReaderNoteMutation {...create} />)
  fireEvent.click(screen.getByRole('button', { name: readerEn.noteSave }))
  await act(async () => {})
  expect(create.write).not.toHaveBeenCalled()
})
