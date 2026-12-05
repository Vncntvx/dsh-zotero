// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { ParsedDocumentExcerpt } from '../../../src/client/components/library/ParsedDocumentExcerpt.tsx'
import { readerEn, readerZh } from '../../../src/client/reader/locales.ts'

afterEach(cleanup)

const artifactId = 'a'.repeat(64)

function excerpt(overrides: Partial<Parameters<typeof ParsedDocumentExcerpt>[0]['excerpt']> = {}) {
  return {
    kind: 'translate' as const,
    signal: new AbortController().signal,
    artifactId,
    text: 'Selected passage',
    textRange: { start: 0, end: 'Selected passage'.length },
    truncated: false,
    ...overrides,
  }
}

function input(insertQuote: (text: string) => boolean) {
  return { insertQuote, persistDraft: vi.fn() } as never
}

it('quotes a truncated translation in the active language with its text lane', async () => {
  const translate = vi.fn().mockResolvedValue('选中的段落')
  const insertQuote = vi.fn().mockReturnValue(true)
  const actions = input(insertQuote)
  const notify = vi.fn()
  render(
    <ParsedDocumentExcerpt
      excerpt={excerpt({
        truncated: true,
        textLane: { kind: 'translation', target: 'zh', engine: 'model' },
      })}
      title="Parsed paper"
      sessionId={'session' as never}
      fingerprint="sha256:version"
      attachmentRef="zotero://user/0/attachment/PDF00001"
      language="zh-CN"
      inputActions={actions}
      translate={translate}
      notify={notify}
      onClose={vi.fn()}
    />,
  )
  fireEvent.change(screen.getByRole('combobox', { name: readerZh.translationTarget }), {
    target: { value: 'zh' },
  })
  fireEvent.click(screen.getByRole('button', { name: readerZh.translationModel }))
  await screen.findByText('选中的段落')
  fireEvent.click(screen.getByRole('button', { name: readerZh.translationQuote }))

  const draft = insertQuote.mock.calls[0]![0] as string
  expect(draft).toContain('Selected passage')
  expect(draft).toContain('选中的段落')
  expect(draft).toContain(readerZh.quoteBatchTruncated)
  expect(JSON.parse(draft.split('\n\n').at(-1)!)).toMatchObject({
    sourceType: 'translation',
    artifactId,
    documentType: 'parsed',
    textRange: { start: 0, end: 'Selected passage'.length },
    textLane: { kind: 'translation', target: 'zh', engine: 'model' },
    truncated: true,
    translation: { target: 'zh', engine: 'model' },
  })
  expect(
    (actions as { persistDraft: ReturnType<typeof vi.fn> }).persistDraft,
  ).toHaveBeenCalledOnce()
  expect(notify).toHaveBeenCalledExactlyOnceWith(readerZh.quoteBatchAdded, 'success')
})

it('reports a refused quote without persisting a draft', async () => {
  const actions = input(vi.fn().mockReturnValue(false))
  const notify = vi.fn()
  render(
    <ParsedDocumentExcerpt
      excerpt={excerpt()}
      title="Parsed paper"
      sessionId={'session' as never}
      fingerprint="sha256:version"
      language="en"
      inputActions={actions}
      notify={notify}
      translate={vi.fn().mockResolvedValue('Translated')}
      onClose={vi.fn()}
    />,
  )
  fireEvent.click(screen.getByRole('button', { name: readerEn.translationModel }))
  await screen.findByText('Translated')
  fireEvent.click(screen.getByRole('button', { name: readerEn.translationQuote }))
  expect(notify).toHaveBeenCalledExactlyOnceWith(readerEn.quoteFailed)
  expect(
    (actions as { persistDraft: ReturnType<typeof vi.fn> }).persistDraft,
  ).not.toHaveBeenCalled()
})

it('refuses a quote once the excerpt lifetime is aborted', async () => {
  const controller = new AbortController()
  const insertQuote = vi.fn()
  const notify = vi.fn()
  render(
    <ParsedDocumentExcerpt
      excerpt={excerpt({ signal: controller.signal })}
      title="Parsed paper"
      sessionId={'session' as never}
      fingerprint="sha256:version"
      language="en"
      inputActions={input(insertQuote)}
      notify={notify}
      translate={vi.fn().mockResolvedValue('Translated')}
      onClose={vi.fn()}
    />,
  )
  fireEvent.click(screen.getByRole('button', { name: readerEn.translationModel }))
  await screen.findByText('Translated')
  controller.abort()
  fireEvent.click(screen.getByRole('button', { name: readerEn.translationQuote }))
  expect(notify).toHaveBeenCalledExactlyOnceWith(readerEn.quoteFailed)
  expect(insertQuote).not.toHaveBeenCalled()
})

it('states that an excerpt without a citation range cannot be quoted', () => {
  render(
    <ParsedDocumentExcerpt
      excerpt={excerpt({ textRange: undefined })}
      title="Parsed paper"
      sessionId={'session' as never}
      fingerprint="sha256:version"
      language="en"
      inputActions={input(vi.fn())}
      translate={vi.fn()}
      onClose={vi.fn()}
    />,
  )
  expect(screen.getByRole('status').textContent).toBe(readerEn.documentCitationMissing)
})
