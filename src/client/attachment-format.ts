/**
 * Detects attachment text formats for the Library panel and Reader.
 * The served content type wins; a filename extension refines plain or unknown
 * media types.
 * @module dsh-zotero/client/attachment-format
 */

import { HTML_CONTENT_TYPE } from '../media-types.ts'

export function attachmentTextFormat(contentType: string | undefined, filename?: string) {
  const mediaType = contentType?.split(';', 1)[0]?.trim().toLowerCase()
  switch (mediaType) {
    case HTML_CONTENT_TYPE:
    case 'application/xhtml+xml':
      return 'html'
    case 'text/markdown':
    case 'text/x-markdown':
      return 'markdown'
  }
  if (mediaType && mediaType !== 'text/plain' && mediaType !== 'application/octet-stream') return
  const extension = filename
    ?.split(/[\\/]/u)
    .at(-1)
    ?.match(/\.([^.]+)$/u)?.[1]
    ?.toLowerCase()
  switch (extension) {
    case 'markdown':
    case 'md':
      return 'markdown'
    case 'html':
    case 'htm':
    case 'xhtml':
      return 'html'
    case 'txt':
    case 'text':
      return 'text'
  }
  if (mediaType === 'text/plain') return 'text'
}
