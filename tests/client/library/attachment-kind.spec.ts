import { expect, it } from 'vitest'
import { fileTypeKindFor } from '../../../src/client/components/inspector/attachment-kind.ts'

it.each([
  ['application/pdf', 'paper.pdf', 'pdf'],
  ['text/markdown', 'notes.md', 'markdown'],
  ['text/html', 'page.html', 'html'],
  ['application/vnd.openxmlformats-officedocument.wordprocessingml.document', 'paper.docx', 'word'],
  ['application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'data.xlsx', 'excel'],
  [
    'application/vnd.openxmlformats-officedocument.presentationml.presentation',
    'slides.pptx',
    'ppt',
  ],
  ['', 'unknown.filetype', 'other'],
] as const)('classifies %s %s as %s', (contentType, filename, expected) => {
  expect(fileTypeKindFor(contentType, filename)).toBe(expected)
})

it('classifies Office files by filename when Zotero omits the content type', () => {
  expect(fileTypeKindFor('', 'paper.docx')).toBe('word')
  expect(fileTypeKindFor('', 'data.xlsx')).toBe('excel')
  expect(fileTypeKindFor('', 'slides.pptx')).toBe('ppt')
})
