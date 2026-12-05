export const DEFAULT_ANNOTATION_COLOR = '#ffd400'

/**
 * Zotero's default annotation palette, in Zotero's own order. Labels are
 * locale keys, so the picker follows the UI language. The settings form
 * imports these presets; `ZOTERO_READER_ANNOTATION_COLOR_DEFAULT` in
 * `src/constants.ts` is the configuration default for the first preset. This
 * module stays dependency-free to load inside the self-contained Reader PDF
 * chunk.
 */
export const ANNOTATION_PRESET_COLORS = [
  { value: '#ffd400', label: 'annotationColorYellow' },
  { value: '#ff6666', label: 'annotationColorRed' },
  { value: '#5fb236', label: 'annotationColorGreen' },
  { value: '#2ea8e5', label: 'annotationColorBlue' },
  { value: '#a28ae5', label: 'annotationColorPurple' },
  { value: '#e56eee', label: 'annotationColorMagenta' },
  { value: '#f19837', label: 'annotationColorOrange' },
  { value: '#aaaaaa', label: 'annotationColorGray' },
] as const

export function annotationColorOf(color?: string): string {
  return color && /^#[\da-f]{6}$/i.test(color) ? color.toLowerCase() : DEFAULT_ANNOTATION_COLOR
}
