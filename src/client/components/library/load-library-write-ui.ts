import type * as LibraryWriteUi from './LibraryWriteUi.tsx'

declare const require:
  | { readonly async?: (path: './client.library-write.js') => Promise<typeof LibraryWriteUi> }
  | undefined

export function loadLibraryWriteUi() {
  return typeof require === 'undefined' ? undefined : require.async?.('./client.library-write.js')
}
