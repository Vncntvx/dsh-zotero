/** Attachment text format detection shared by the Library panel and Reader. */
import { describe, expect, it } from 'vitest'
import { attachmentTextFormat } from '../../src/client/attachment-format.ts'

describe('attachmentTextFormat', () => {
  it('maps served text media types before filename extensions', () => {
    expect(attachmentTextFormat('text/html; charset=utf-8')).toBe('html')
    expect(attachmentTextFormat('application/xhtml+xml')).toBe('html')
    expect(attachmentTextFormat('text/markdown')).toBe('markdown')
    expect(attachmentTextFormat('text/x-markdown')).toBe('markdown')
  })

  it('uses the filename for plain and unknown media types', () => {
    expect(attachmentTextFormat('text/plain', '/notes/readme.md')).toBe('markdown')
    expect(attachmentTextFormat('application/octet-stream', 'page.xhtml')).toBe('html')
    expect(attachmentTextFormat(undefined, 'C:\\papers\\index.htm')).toBe('html')
    expect(attachmentTextFormat('text/plain', 'notes.txt')).toBe('text')
  })

  it('does not let an extension override a served binary type', () => {
    expect(attachmentTextFormat('application/pdf', 'paper.html')).toBeUndefined()
  })

  it('returns text for plain text and undefined for unsupported input', () => {
    expect(attachmentTextFormat('text/plain')).toBe('text')
    expect(attachmentTextFormat(undefined, 'archive.bin')).toBeUndefined()
    expect(attachmentTextFormat('image/png')).toBeUndefined()
  })
})
