import type { ZoteroLibraryPanelProps } from './ZoteroLibraryPanel.tsx'
import { loadLibraryPanel } from './load-library-panel.ts'
import { useLazyModule } from '../useLazyModule.ts'

export function LibraryPanelLoader(props: ZoteroLibraryPanelProps) {
  const { module: panel, failed } = useLazyModule(loadLibraryPanel, 'ZoteroLibraryPanel')
  if (panel) return <panel.ZoteroLibraryPanel {...props} />
  return failed ? (
    <div role="alert">
      {props.t('libraryErrorDetail', { message: 'panel module failed to load' })}
    </div>
  ) : (
    <div role="status" aria-busy="true">
      {props.t('libraryLoading')}
    </div>
  )
}
