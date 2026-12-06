import type * as LibraryPanel from './ZoteroLibraryPanel.tsx'

declare const require:
  | { readonly async?: (path: './client.library-panel.js') => Promise<typeof LibraryPanel> }
  | undefined

export function loadLibraryPanel() {
  return typeof require === 'undefined' ? undefined : require.async?.('./client.library-panel.js')
}
