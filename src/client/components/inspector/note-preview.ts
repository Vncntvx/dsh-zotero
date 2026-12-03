import type { ZoteroNoteRowView } from '../../../contract.ts'

export function isLongNotePreview({ text, truncated }: ZoteroNoteRowView) {
  return truncated || text.length > 180 || text.split(/\r\n?|\n/u).length > 4
}
