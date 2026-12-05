/**
 * Names attachments for the Library panel and Reader. The served content type
 * sets the badge and the kinds the Reader opens; the filename supplies the
 * host `FileTypeIcon` kind and a short label for other formats. A Zotero title
 * such as "markdown" or "Full Text PDF" often carries no usable extension.
 * @module dsh-zotero/client/components/inspector/attachment-kind
 */

import {
  classifyFileType,
  fileExtension,
  type FileTypeKind,
} from '@deepseek-ai/dsh-client-ui-primitives/client'
import { PDF_CONTENT_TYPE } from '../../../media-types.ts'
import { attachmentTextFormat } from '../../attachment-format.ts'

/** Content types with format-name badges. */
const BADGES: Readonly<Record<string, string>> = {
  'application/msword': 'DOC',
  'application/vnd.ms-excel': 'XLS',
  'application/vnd.ms-powerpoint': 'PPT',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': 'DOCX',
  'application/vnd.ms-word.document.macroenabled.12': 'DOCM',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': 'XLSX',
  'application/vnd.ms-excel.sheet.macroenabled.12': 'XLSM',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation': 'PPTX',
  'application/vnd.ms-powerpoint.presentation.macroenabled.12': 'PPTM',
  'application/vnd.oasis.opendocument.text': 'ODT',
  'application/vnd.oasis.opendocument.spreadsheet': 'ODS',
  'application/vnd.oasis.opendocument.presentation': 'ODP',
  'application/epub+zip': 'EPUB',
}

/** Normalizes the media type by removing parameters and lowercasing. */
function mediaTypeOf(contentType: string): string {
  return contentType.split(';', 1)[0]!.trim().toLowerCase()
}

/** Returns the format badge. The filename supplies a short label for unknown media types. */
export function attachmentKindOf(contentType: string, filename: string): string {
  const type = mediaTypeOf(contentType)
  if (type === PDF_CONTENT_TYPE) return 'PDF'
  const format = attachmentTextFormat(type, filename)
  if (format) return format === 'markdown' ? 'MD' : format === 'text' ? 'TXT' : 'HTML'
  if (Object.hasOwn(BADGES, type)) return BADGES[type]!
  const subtype = type.split('/')[1]
  if (subtype && /^[a-z\d]{1,6}$/u.test(subtype)) return subtype.toUpperCase()
  const extension = fileExtension(filename)
  if (/^[a-z\d]{1,6}$/iu.test(extension)) return extension.toUpperCase()
  return (subtype ?? type).toUpperCase()
}

/** Returns the host `FileTypeKind` for an attachment's content type and filename. */
export function fileTypeKindFor(contentType: string, filename: string): FileTypeKind {
  const type = mediaTypeOf(contentType)
  if (type === PDF_CONTENT_TYPE) return 'pdf'
  const format = attachmentTextFormat(type, filename)
  if (format === 'html' || format === 'markdown') return format
  return classifyFileType(filename)
}
