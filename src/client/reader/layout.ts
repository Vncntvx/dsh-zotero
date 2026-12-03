/** Reader container breakpoints, mirrored in reader.module.css. */
export const DRAWER_BELOW_PX = 896
export const TOOLBAR_COMPACT_MAX_PX = 480
export const READER_PANEL_MIN_WIDTH = 160
export const READER_PANEL_MAX_WIDTH = 560
export const READER_PANEL_DEFAULT_WIDTH = 288

export function usesPanelDrawers(node: { readonly clientWidth: number } | null) {
  const width = node?.clientWidth
  return Boolean(width && width < DRAWER_BELOW_PX)
}
