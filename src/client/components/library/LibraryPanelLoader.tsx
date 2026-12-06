import { useEffect, useState } from 'react'
import type { ZoteroLibraryPanelProps } from './ZoteroLibraryPanel.tsx'
import { loadLibraryPanel } from './load-library-panel.ts'

export function LibraryPanelLoader(props: ZoteroLibraryPanelProps) {
  const [panel, setPanel] = useState<Awaited<ReturnType<typeof loadLibraryPanel>>>()
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    let active = true
    void Promise.resolve()
      .then(loadLibraryPanel)
      .then(
        (loaded) => {
          if (!active) return
          if (typeof loaded?.ZoteroLibraryPanel === 'function') setPanel(loaded)
          else setFailed(true)
        },
        () => {
          if (active) setFailed(true)
        },
      )
    return () => {
      active = false
    }
  }, [])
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
